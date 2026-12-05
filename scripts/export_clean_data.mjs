import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { resolveWikiRoot, DATA_DIR } from './paths.mjs';

const WIKI_ROOT = resolveWikiRoot();
const OUT_DIR = DATA_DIR;

fs.mkdirSync(OUT_DIR, { recursive: true });

function readGzJson(relPath) {
  const full = path.join(WIKI_ROOT, relPath);
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(full)).toString('utf8'));
}

function writeJson(filename, data, pretty = true) {
  const outPath = path.join(OUT_DIR, filename);
  const str = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  fs.writeFileSync(outPath, str, 'utf8');
  return { outPath, bytes: Buffer.byteLength(str, 'utf8') };
}

function extractJsonParseAfter(jsText, marker) {
  const idx = jsText.indexOf(marker);
  if (idx < 0) return null;
  const startMarker = "JSON.parse('";
  const pStart = jsText.indexOf(startMarker, idx) + startMarker.length;
  let pEnd = pStart;
  while (pEnd < jsText.length) {
    if (jsText[pEnd] === '\\') {
      pEnd += 2;
      continue;
    }
    if (jsText[pEnd] === "'") break;
    pEnd++;
  }
  const rawLiteral = jsText.slice(pStart, pEnd);
  return JSON.parse(eval("'" + rawLiteral + "'"));
}

const js8963 = fs.readFileSync(path.join(WIKI_ROOT, '_next/static/chunks/8963-b3b14ce870be0607.js'), 'utf8');
const hiddenMap = extractJsonParseAfter(js8963, '20789:')?.gd || {};
const hqData = extractJsonParseAfter(js8963, '95178:') || {};

const loadout = readGzJson('content/v2/hero-loadout.json.gz');
const heroCat = readGzJson('content/v2/catalogs/hero.json.gz');
const petCat = readGzJson('content/v2/catalogs/pet.json.gz');

const attributesMap = Object.fromEntries(
  loadout.attributes.map(a => [String(a.id), { id: String(a.id), name: a.name, ratio: a.ratio, baseId: a.baseId }])
);

// 1. Export Heroes
const heroesCleaned = {};
const heroesCompact = {};

for (const item of heroCat.items) {
  const id = String(item.id);
  const detail = readGzJson(`content/v2/details/hero/${id}.json.gz`);
  const lo = loadout.heroes[id];
  const hiddenSet = new Set(hiddenMap[id] || []);

  const favorabilityMax = {};
  for (const fav of lo.favorability || []) {
    for (const [k, v] of Object.entries(fav.attributes || {})) {
      favorabilityMax[k] = (favorabilityMax[k] || 0) + Number(v);
    }
  }

  const ranksMaxAttributes = {};
  const runeSkillLevelUps = {};
  for (const rank of detail.numeric?.ranks || []) {
    for (const [k, v] of Object.entries(rank.attributes || {})) {
      ranksMaxAttributes[k] = (ranksMaxAttributes[k] || 0) + Number(v);
    }
    for (const rune of rank.runes || []) {
      for (const [k, v] of Object.entries(rune.attributes || {})) {
        ranksMaxAttributes[k] = (ranksMaxAttributes[k] || 0) + Number(v);
      }
      for (const [skIdx, inc] of Object.entries(rune.skill || {})) {
        runeSkillLevelUps[skIdx] = (runeSkillLevelUps[skIdx] || 0) + Number(inc);
      }
    }
  }

  const cleanedSkills = [];
  const compactSkills = [];

  for (const s of detail.skills || []) {
    if (s.id && hiddenSet.has(String(s.id))) continue;
    if (s.title === '被动技能2' && !s.body) continue;

    const levels = s.levels || [];
    const maxLv = levels[levels.length - 1] || {};
    const bi = maxLv.breakInfo || {};
    const dd = bi.damageDetails || {};
    const segments = (dd.segments || []).map(seg => ({
      label: seg.label,
      description: seg.description,
      result: seg.result,
      status: seg.status,
    }));
    const damageGroups = (dd.groups || []).map(g => ({
      type: g.type,
      damageType: g.damageType,
      damageElementalType: g.damageElementalType,
      elementCalFactor: g.elementCalFactor,
      basis: g.basis,
      damagePercent: g.damagePercent,
      breakPercent: g.breakPercent,
      energy: g.energy || null,
      names: g.names || [],
      sourceIds: g.sourceIds || [],
      hits: (g.hits || []).map(h => ({
        confirmed: h.confirmed,
        count: h.count,
        trackGroup: h.trackGroup,
        formIndex: h.formIndex,
        startFrame: h.startFrame,
        frameCount: h.frameCount,
        playerSkillId: h.playerSkillId,
      })),
    }));

    const skillId = s.id ? String(s.id) : null;
    const hqPending = skillId && hqData.HQ?.[skillId] ? hqData.HQ[skillId] : [];

    cleanedSkills.push({
      id: skillId,
      title: s.title,
      kind: s.kind,
      maxLevel: maxLv.level || levels.length || 1,
      cooldownSeconds: maxLv.cooldownSeconds ?? null,
      energyCost: maxLv.energyCost ?? null,
      flavor: maxLv.flavor || null,
      description: maxLv.description || s.body || '',
      breakStatus: bi.status || null,
      annotations: (bi.annotations || []).map(a => ({
        text: a.text,
        status: a.status,
        percent: a.percent ?? null,
      })),
      segments,
      damageGroups,
      hqPendingClauses: hqPending,
    });

    // Ultra-compact skill view for Combo subagents (no redundant per-frame hit objects)
    const compactGroups = (dd.groups || []).map(g => {
      const confirmedHits = (g.hits || []).filter(h => h.confirmed).reduce((acc, h) => acc + (h.count || 0), 0);
      const totalHits = (g.hits || []).reduce((acc, h) => acc + (h.count || 0), 0);
      const frames = (g.hits || []).map(h => h.frameCount).filter(x => x != null);
      return {
        names: g.names || [],
        type: g.type,
        basis: g.basis,
        dmgPct: g.damagePercent,
        brkPct: g.breakPercent,
        elFactor: g.elementCalFactor,
        energy: g.energy ? { role: g.energy.role, pet: g.energy.pet } : null,
        hits: `${confirmedHits}/${totalHits}`,
        frames: frames.length ? frames : undefined,
      };
    });

    compactSkills.push({
      id: skillId,
      title: s.title,
      kind: s.kind,
      maxLv: maxLv.level || levels.length || 1,
      cd: maxLv.cooldownSeconds ?? null,
      energyCost: maxLv.energyCost ?? null,
      description: maxLv.description || s.body || '',
      breakStatus: bi.status || null,
      segments: segments.map(seg => `${seg.label}: ${seg.description} => ${seg.result} [${seg.status}]`),
      groups: compactGroups,
      hqPending: hqPending.map(c => `[${c.grade}弦] ${c.clause} (${c.status}: ${c.reason || 'modeled'})`),
    });
  }

  const baseHero = {
    id,
    name: detail.title,
    subtitle: detail.subtitle,
    profession: detail.category,
    tags: detail.tags,
    lv100Base: lo.base?.['99'] || {},
    favorabilityMax,
    ranksMaxAttributes,
    runeSkillLevelUps,
    grades: (lo.grades || []).map(g => ({
      grade: g.grade,
      name: g.name,
      description: g.description,
      attributes: g.attributes || {},
      effectIds: g.effectIds || [],
    })),
    recommendations: {
      formation: (detail.recommendations?.formation || []).map(f => ({
        slot: f.slot,
        label: f.label,
        petId: f.id,
        petName: f.name,
      })),
      soulsCore: (detail.recommendations?.souls?.core || []).map(x => ({
        id: x.id,
        name: x.name,
        subtitle: x.subtitle,
      })),
      soulsAlternatives: (detail.recommendations?.souls?.alternatives || []).map(x => ({
        id: x.id,
        name: x.name,
        subtitle: x.subtitle,
      })),
    },
  };

  heroesCleaned[id] = { ...baseHero, skills: cleanedSkills };
  heroesCompact[id] = {
    id,
    name: detail.title,
    subtitle: detail.subtitle,
    profession: detail.category,
    tags: detail.tags,
    lv100Atk: lo.base?.['99']?.['1'] ?? null,
    lv100Hp: lo.base?.['99']?.['5'] ?? null,
    lv100Def: lo.base?.['99']?.['3'] ?? null,
    grades: baseHero.grades.map(g => `${g.grade}弦[${g.name}]: ${g.description}`),
    recommendations: baseHero.recommendations,
    skills: compactSkills,
  };
}

const GROUPS = {
  cleaned_heroes_group1: ['101010', '103002', '109001', '107001', '108001'],
  cleaned_heroes_group2: ['101008', '109002', '107003', '111001', '112001', '199003'],
  cleaned_heroes_group3: ['107002', '108002', '108005', '112002', '101014', '101003'],
  cleaned_heroes_group4: ['101007', '102001', '108003', '199008', '199001', '199002'],
};

const stats = [];
stats.push({ name: 'cleaned_heroes.json', ...writeJson('cleaned_heroes.json', { count: Object.keys(heroesCleaned).length, heroes: heroesCleaned }) });

function renderGroupMarkdown(groupName, heroes) {
  const lines = [`# ${groupName} 角色满级技能与数值速查表\n`];
  for (const h of heroes) {
    lines.push(`## ${h.id} ${h.name}（${h.subtitle}）`);
    lines.push(`- **职业 / 标签**：${h.profession} | ${h.tags.join(' / ')}`);
    lines.push(`- **Lv.100 基础面板**：攻击 \`${h.lv100Atk}\` · 生命 \`${h.lv100Hp}\` · 防御 \`${h.lv100Def}\``);
    lines.push(`- **官方推荐搭档**：${h.recommendations.formation.map(f => `${f.label}:${f.petName}(${f.petId})`).join('；') || '无'}`);
    lines.push(`- **官方推荐灵子**：核心[${h.recommendations.soulsCore.map(s => s.name).join('、')}] | 备选[${h.recommendations.soulsAlternatives.map(s => s.name).join('、')}]`);
    lines.push(`- **定弦 1~6**：\n${h.grades.map(g => `  - ${g}`).join('\n')}`);
    lines.push(`\n### 技能详情（满级口径）\n`);
    for (const sk of h.skills) {
      lines.push(`#### [${sk.kind}] ${sk.title}（ID: \`${sk.id}\` | MaxLv.${sk.maxLv} | CD: \`${sk.cd ?? '-'}s\` | 能耗: \`${sk.energyCost ?? '-'}\` | 破韧状态: \`${sk.breakStatus}\`）`);
      lines.push(sk.description.split('\n').map(l => `> ${l}`).join('\n'));
      if (sk.segments.length) {
        lines.push(`\n**分段与破韧核验**：`);
        for (const seg of sk.segments) lines.push(`- ${seg}`);
      }
      if (sk.groups.length) {
        lines.push(`\n**动作伤害组（damageGroups）**：`);
        lines.push(`| 动作组名 | 类型 | 基准 | 单次倍率% | 破韧% | 命中(已核/总) | 帧数 | 回能(角色/奇波) |`);
        lines.push(`| :--- | :--- | :--- | ---: | ---: | :---: | :--- | :--- |`);
        for (const g of sk.groups) {
          const eng = g.energy ? `${g.energy.role}/${g.energy.pet}` : '-';
          const fr = g.frames ? g.frames.join(',') : '-';
          lines.push(`| ${g.names.join(' / ')} | ${g.type} | ${g.basis} | ${g.dmgPct}% | ${g.brkPct}% | ${g.hits} | ${fr} | ${eng} |`);
        }
      }
      if (sk.hqPending.length) {
        lines.push(`\n**8963 待核/定弦口径条目**：`);
        for (const p of sk.hqPending) lines.push(`- ${p}`);
      }
      lines.push('');
    }
    lines.push('---\n');
  }
  return lines.join('\n');
}

for (const [gName, ids] of Object.entries(GROUPS)) {
  const slice = ids.map(id => heroesCompact[id]).filter(Boolean);
  stats.push({ name: `${gName}.json`, count: slice.length, ...writeJson(`${gName}.json`, { count: slice.length, heroes: slice }) });
  const mdText = renderGroupMarkdown(gName, slice);
  const mdPath = path.join(OUT_DIR, `${gName}.md`);
  fs.writeFileSync(mdPath, mdText, 'utf8');
  stats.push({ name: `${gName}.md`, count: slice.length, outPath: mdPath, bytes: Buffer.byteLength(mdText, 'utf8') });
}

// 2. Equipment
const setsMap = {};
const equipmentCleaned = loadout.equipment.map(eq => {
  const setObj = eq.set ? { id: String(eq.set.id), name: eq.set.name, effects: eq.set.effects } : null;
  if (setObj) {
    if (!setsMap[setObj.id]) {
      setsMap[setObj.id] = {
        id: setObj.id,
        name: setObj.name,
        effects: setObj.effects.map(ef => ({
          pieces: ef.pieces,
          id: ef.id,
          name: ef.name,
          description: ef.description,
          attributes: ef.attributes,
          conditional: ef.conditional,
        })),
        fiveStarItems: [],
      };
    }
    if (eq.rarityLabel === '5星') {
      setsMap[setObj.id].fiveStarItems.push({ id: eq.id, name: eq.name, slot: eq.slot });
    }
  }
  return {
    id: String(eq.id),
    name: eq.name,
    rarity: eq.rarityLabel,
    professionName: eq.professionName,
    slot: eq.slot,
    maxLevel: eq.maxLevel,
    maxStar: eq.maxStar,
    quality: eq.quality,
    main: (eq.main || []).map(m => ({
      id: m.id,
      name: m.name,
      battleInfo: m.battleInfo,
      ratio: m.ratio,
      lv0Value: m.levels?.[0]?.value ?? null,
      lvMaxValue: m.levels?.[m.levels.length - 1]?.value ?? null,
    })),
    entries: eq.entries || [],
    setId: setObj?.id || null,
    setName: setObj?.name || null,
    attributeNames: eq.attributeNames || [],
  };
});

stats.push({
  name: 'cleaned_equipment.json',
  ...writeJson('cleaned_equipment.json', {
    attributesMap,
    entriesMap: loadout.entries,
    sets: Object.values(setsMap).sort((a, b) => Number(a.id) - Number(b.id)),
    equipmentCount: equipmentCleaned.length,
    equipment: equipmentCleaned,
  }),
});

// 3. Souls (77)
const soulsCleaned = loadout.souls.map(s => {
  const sd = readGzJson(`content/v2/details/soulessence/${s.id}.json.gz`);
  const skill = sd.skills?.[0] || null;
  return {
    id: String(s.id),
    name: s.name,
    rarity: s.rarityLabel,
    professionName: s.professionName,
    profession: s.profession,
    maxLevel: s.maxLevel,
    lv100Attributes: (s.attributes || []).map(a => ({
      id: String(a.id),
      name: a.name,
      isRatio: a.isRatio,
      lv100Value: a.values?.[a.values.length - 1] ?? null,
      bonuses: a.bonuses,
    })),
    ranks: s.ranks,
    grades: s.grades,
    skillTitle: skill?.title || null,
    skillLevels: (skill?.levels || []).map(lv => ({
      level: lv.level,
      grade: lv.grade,
      description: lv.description,
    })),
  };
});

stats.push({
  name: 'cleaned_souls.json',
  ...writeJson('cleaned_souls.json', { count: soulsCleaned.length, souls: soulsCleaned }),
});

// 4. Endgame Pets (97) - deduplicate petAttributeModel into separate file
const endgamePets = [];
const attrModelMap = new Map();

for (const item of petCat.items) {
  const stage = item.tags.find(t => t === '成熟期' || t === '超限体');
  if (!stage) continue;
  const pd = readGzJson(`content/v2/details/pet/${item.id}.json.gz`);
  const battleSkills = (pd.petSkills?.battle || []).map(sk => ({
    id: sk.id,
    slot: sk.slot,
    category: sk.category,
    title: sk.title,
    cooldownSeconds: sk.cooldownSeconds,
    variants: (sk.variants || []).map(v => {
      const lvs = v.levels || [];
      const maxLv = lvs[lvs.length - 1] || {};
      return {
        label: v.label,
        maxLevel: maxLv.level ?? lvs.length,
        power: maxLv.power ?? null,
        description: maxLv.description || '',
        breakStatus: maxLv.breakInfo?.status || null,
      };
    }),
  }));

  let attrModelKey = null;
  if (pd.petAttributeModel) {
    const raw = JSON.stringify(pd.petAttributeModel);
    if (!attrModelMap.has(raw)) {
      attrModelMap.set(raw, { key: `model_${attrModelMap.size + 1}`, model: pd.petAttributeModel });
    }
    attrModelKey = attrModelMap.get(raw).key;
  }

  endgamePets.push({
    id: String(item.id),
    name: pd.title,
    element: pd.category,
    stage,
    tags: pd.tags,
    traits: (pd.petTraits || []).map(t => ({
      id: t.id,
      title: t.title,
      body: t.body,
      level: t.level,
    })),
    innateFactors: (pd.petFactors?.innate || []).map(f => ({
      id: f.id,
      name: f.name,
      rarity: f.rarity,
      type: f.type,
      description: f.description,
    })),
    battleSkills,
    numericSummary: pd.numeric ? {
      maxLevel: pd.numeric.maxLevel,
      lvMaxAttributes: (pd.numeric.attributes || []).map(a => ({
        id: a.id,
        name: a.name,
        isRatio: a.isRatio,
        lvMax: a.values?.[a.values.length - 1] ?? null,
      })),
    } : null,
    attrModelKey,
  });
}

stats.push({
  name: 'cleaned_pets_endgame.json',
  count: endgamePets.length,
  uniqueAttrModels: attrModelMap.size,
  ...writeJson('cleaned_pets_endgame.json', { count: endgamePets.length, pets: endgamePets }),
});
stats.push({
  name: 'cleaned_pet_attribute_models.json',
  count: attrModelMap.size,
  ...writeJson('cleaned_pet_attribute_models.json', {
    models: Object.fromEntries([...attrModelMap.values()].map(x => [x.key, x.model])),
  }),
});

console.log(JSON.stringify(stats, null, 2));
