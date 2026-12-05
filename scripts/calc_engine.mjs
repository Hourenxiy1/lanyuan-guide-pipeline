import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { resolveWikiRoot } from './paths.mjs';
export const DEFAULT_WIKI_ROOT = resolveWikiRoot();

const ELEMENTS = ['火', '风', '地', '木', '冰', '水', '雷', '光', '暗'];
const ALL_ELEMENTS_WITH_NONE = ['无', ...ELEMENTS];
const ELEMENT_DMG_ATTR = {
  无: '51',
  火: '52',
  风: '53',
  地: '54',
  木: '55',
  冰: '56',
  水: '57',
  雷: '58',
  光: '59',
  暗: '60',
};
const CATEGORY_DMG_ATTR = {
  其他: '',
  普攻: '125',
  重击: '127',
  星鸣技: '129',
  跃击: '131',
  星决技: '133',
};
const PROMOTED_HIDDEN_ATTRS = new Map([
  ['29', 3.1],
  ['107', 3.2],
]);
const MARK_DESCRIPTIONS = {
  火: '每枚攻击力+0.5%',
  雷: '每枚暴击率+0.2%、暴击伤害+0.4%',
  冰: '每枚防御穿透+0.3%',
  暗: '每枚全属性增伤+0.4%',
  木: '每枚超限会心率+0.2%',
  水: '每枚通用增伤+0.4%',
  地: '每枚架势破坏效率+0.6%（不直接增伤）',
  风: '每枚能量回复增幅+0.4%（不直接增伤）',
  光: '周期附伤不自动计入；消耗时追加30%×消耗数量的真实伤害',
};
const MARK_PASSIVE_RULES = [
  ['火', 'statPercent', 0.5],
  ['雷', 'critRate', 0.2],
  ['雷', 'critDamage', 0.4],
  ['冰', 'penetration', 0.3],
  ['暗', 'element', 0.4],
  ['木', 'overloadCrit', 0.2],
  ['水', 'damage', 0.4],
];
const OVERLOAD_BURST_RULES = [
  ['雷', 'penetration', 0.3],
  ['暗', 'elementVulnerability', 0.4],
  ['木', 'overloadPercent', 0.6],
  ['水', 'defenseReduction', 0.5],
];

const XIAOYU_NORMAL_ID = '10101001';
const XIAOYU_BONDED_LEAF_MAP = new Map([
  ['ast_101010000.asset|0', { bonded: false, playerSkillId: '0' }],
  ['ast_101010124.asset|0', { bonded: true, playerSkillId: '1' }],
  ['ast_101010134.asset|0', { bonded: true, playerSkillId: '1' }],
]);

const wikiCache = new Map();

function readJsonOrGz(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    return JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
  }
  return JSON.parse(buf.toString('utf8'));
}

function extractJsonParseAfter(jsText, marker) {
  const idx = jsText.indexOf(marker);
  if (idx < 0) return null;
  const startMarker = "JSON.parse('";
  const pStart = jsText.indexOf(startMarker, idx);
  if (pStart < 0) return null;
  const litStart = pStart + startMarker.length;
  let pEnd = litStart;
  while (pEnd < jsText.length) {
    if (jsText[pEnd] === '\\') {
      pEnd += 2;
      continue;
    }
    if (jsText[pEnd] === "'") break;
    pEnd++;
  }
  const rawLiteral = `'${jsText.slice(litStart, pEnd)}'`;
  const jsonStr = vm.runInNewContext(rawLiteral);
  return JSON.parse(jsonStr);
}

function findChunkFile(wikiRoot, prefix) {
  const chunksDir = path.join(wikiRoot, '_next', 'static', 'chunks');
  const exact = prefix === '8963' ? '8963-b3b14ce870be0607.js' : null;
  if (exact && fs.existsSync(path.join(chunksDir, exact))) {
    return path.join(chunksDir, exact);
  }
  const files = fs.readdirSync(chunksDir);
  const found = files.find((f) => f.startsWith(`${prefix}-`) && f.endsWith('.js'));
  if (!found) throw new Error(`Missing chunk starting with ${prefix}- in ${chunksDir}`);
  return path.join(chunksDir, found);
}

/**
 * Load and cache WIKI loadout, hero catalog, hero details, and 8963 rule tables.
 */
export function loadWikiData(wikiRoot = DEFAULT_WIKI_ROOT) {
  const resolvedRoot = path.resolve(wikiRoot);
  if (wikiCache.has(resolvedRoot)) {
    return wikiCache.get(resolvedRoot);
  }

  const chunk8963Path = findChunkFile(resolvedRoot, '8963');
  const js8963 = fs.readFileSync(chunk8963Path, 'utf8');
  const hiddenMap = extractJsonParseAfter(js8963, '20789:')?.gd || {};
  const hqData = extractJsonParseAfter(js8963, '95178:') || { gb: '', HQ: {} };

  const loadout = readJsonOrGz(path.join(resolvedRoot, 'content', 'v2', 'hero-loadout.json.gz'));
  const heroCatalog = readJsonOrGz(path.join(resolvedRoot, 'content', 'v2', 'catalogs', 'hero.json.gz'));

  const heroDetails = {};
  for (const item of heroCatalog.items || []) {
    const id = String(item.id);
    const detail = readJsonOrGz(path.join(resolvedRoot, 'content', 'v2', 'details', 'hero', `${id}.json.gz`));
    const hiddenSet = new Set(hiddenMap[id] || []);
    const filteredSkills = (detail.skills || []).filter((sk) =>
      sk.id ? !hiddenSet.has(String(sk.id)) : !hiddenSet.size || sk.title !== '被动技能2'
    );
    heroDetails[id] = {
      ...detail,
      id,
      rawTitle: detail.title,
      title: detail.title.replace(/星临者[（(]\d+[）)]/g, '星临者'),
      skills: filteredSkills,
    };
  }

  const setsMap = new Map();
  for (const eq of loadout.equipment || []) {
    if (eq.set && !setsMap.has(String(eq.set.id))) {
      setsMap.set(String(eq.set.id), eq.set);
    }
  }

  const data = {
    wikiRoot: resolvedRoot,
    loadout,
    heroCatalog,
    heroDetails,
    hiddenMap,
    hqData,
    attributesById: new Map((loadout.attributes || []).map((a) => [String(a.id), a])),
    soulsById: new Map((loadout.souls || []).map((s) => [String(s.id), s])),
    equipmentById: new Map((loadout.equipment || []).map((e) => [String(e.id), e])),
    setsById: setsMap,
    setsList: [...setsMap.values()],
  };

  wikiCache.set(resolvedRoot, data);
  return data;
}

function clampNum(v, min, max) {
  return Math.min(max, Math.max(min, Number(v) || min));
}

function addAttrs(target, src) {
  for (const [k, v] of Object.entries(src || {})) {
    target[k] = (target[k] || 0) + Number(v);
  }
}

export function getSoulRank(soul, level) {
  return soul.ranks.find((r) => r.levelLimit >= level) || soul.ranks.at(-1);
}

export function getDefaultRankAndRunesForLevel(heroNumeric, level) {
  const rankObj = heroNumeric.ranks.filter((r) => r.levelLimit <= level).at(-1) || heroNumeric.ranks[0];
  return {
    rank: rankObj.rank,
    runeSlots: rankObj.runes.map((r) => r.slot),
  };
}

export function calcEquipmentMainStats(eq, picked, heroProfession) {
  const level = clampNum(picked.level, 0, eq.maxLevel);
  const qualityObj = eq.quality.find((q) => q.grade === picked.quality) || eq.quality[0];
  const matched = eq.professionMatch?.id === heroProfession;
  return (eq.main || []).map((m) => {
    const base = m.levels.findLast((lv) => lv.level <= level)?.value ?? 0;
    const qualityValue = Math.fround(Math.fround(base) * Math.fround(qualityObj.multiplier));
    const matchBonus = matched ? Math.fround(qualityValue * Math.fround(eq.professionMatch.bonus)) : 0;
    return {
      id: m.battleInfo,
      name: m.name,
      ratio: m.ratio,
      base,
      qualityValue,
      matchBonus,
      total: Math.fround(qualityValue + matchBonus),
      matched,
    };
  });
}

function stripRedundantGradeDescription(description, attributes, allAttributes) {
  const sentences = new Set(
    allAttributes.flatMap((attr) => {
      const val = attributes[attr.id];
      if (!val) return [];
      const unit = attr.ratio ? '%' : '点';
      const num = attr.ratio ? val / 100 : val;
      return [`${attr.name}提高${num}${unit}`];
    })
  );
  return description
    .split(/[。\n]/)
    .filter((s) => !sentences.has(s.trim()))
    .join('。');
}

function emptyEquipmentSlots() {
  return Array.from({ length: 5 }, () => ({ id: '', level: 0, star: 1, quality: 1 }));
}

function resolveEquipmentSelection(data, equipmentConfig = []) {
  const slots = emptyEquipmentSlots();
  if (!Array.isArray(equipmentConfig)) return slots;

  for (const item of equipmentConfig) {
    if (!item?.id) continue;
    const eq = data.equipmentById.get(String(item.id));
    if (!eq) continue;
    const idx = eq.slot - 1;
    if (idx < 0 || idx >= 5) continue;
    const maxQuality = eq.quality?.at(-1)?.grade || 1;
    slots[idx] = {
      id: String(eq.id),
      level: item.level ?? eq.maxLevel,
      star: item.star ?? eq.maxStar,
      quality: item.quality ?? maxQuality,
    };
  }
  return slots;
}

/**
 * Exact replica of webpack module 4874.nh
 */
export function calculateBaseStats4874(heroNumeric, loadout, selection) {
  const heroLoadout = loadout.heroes[heroNumeric.id];
  if (!heroLoadout) throw new Error(`角色装配配置缺失: ${heroNumeric.id}`);

  const level = Math.floor(clampNum(selection.level, 1, heroNumeric.maxLevel));
  const rank = Math.floor(clampNum(selection.rank, 1, heroNumeric.ranks.length));
  const modules = [];
  const skills = [];
  const equipmentStats = [];
  const setMap = new Map();
  const entryLevels = new Map();

  const pushModule = (name, attributes, white) => {
    if (Object.values(attributes).some((v) => v !== 0)) {
      modules.push({ name, attributes, white });
    }
  };

  pushModule('角色等级', heroLoadout.base[level - 1], true);

  const rankAttrs = {};
  for (const r of heroNumeric.ranks) {
    if (r.rank > rank) continue;
    if (r.rank < rank) addAttrs(rankAttrs, r.attributes);
    for (const rune of r.runes) {
      if (r.rank < rank || selection.runeSlots.includes(rune.slot)) {
        addAttrs(rankAttrs, rune.attributes);
      }
    }
  }
  pushModule('临阶与星赐', rankAttrs, true);

  const favAttrs = {};
  for (const fav of heroLoadout.favorability || []) {
    if (fav.level <= selection.favorability) {
      addAttrs(favAttrs, fav.attributes);
    }
  }
  pushModule('好感度', favAttrs, true);

  for (const g of heroLoadout.grades || []) {
    if (g.grade <= selection.grade) {
      pushModule(`定弦${g.grade} · ${g.name}`, g.attributes, true);
      skills.push({
        ...g,
        id: `grade-${g.grade}`,
        level: g.grade,
        source: '定弦',
        conditional: !!stripRedundantGradeDescription(g.description, g.attributes, loadout.attributes).trim(),
      });
    }
  }

  const soul = loadout.souls.find((s) => s.id === String(selection.soul?.id || ''));
  if (soul) {
    const sRank = soul.ranks.find((r) => r.rank === selection.soul.rank) || soul.ranks[0];
    const sLevel = clampNum(selection.soul.level, 1, sRank.levelLimit);
    const sAttrs = {};
    for (const attr of soul.attributes) {
      sAttrs[attr.id] = Math.floor((attr.values[sLevel - 1] || 0) + (sRank.bonus[attr.id] || 0));
    }
    pushModule(`灵子 · ${soul.name}`, sAttrs, true);

    const active = soul.profession === '0' || soul.profession === heroLoadout.profession;
    const latestGrades = new Map();
    for (const g of soul.grades
      .filter((g) => g.grade <= selection.soul.grade)
      .sort((a, b) => a.grade - b.grade)) {
      latestGrades.set(g.slot, g);
    }
    for (const g of latestGrades.values()) {
      const entry = loadout.entries[g.id]?.find((e) => e.level === g.level);
      if (entry) {
        skills.push({ ...entry, source: '灵子技能', active, profession: soul.profession });
        if (active) {
          pushModule(`灵子技能 · ${entry.name}`, entry.attributes, true);
        }
      }
    }
  }

  for (let i = 0; i < 5; i++) {
    const picked = selection.equipment[i];
    if (!picked?.id) continue;
    const eq = loadout.equipment.find((e) => e.id === String(picked.id) && e.slot === i + 1);
    if (!eq) continue;

    const star = clampNum(picked.star, 1, eq.maxStar);
    const mainStats = calcEquipmentMainStats(eq, picked, heroLoadout.profession);
    const eqMainAttrs = {};
    for (const ms of mainStats) addAttrs(eqMainAttrs, { [ms.id]: ms.total });

    equipmentStats.push({ id: eq.id, name: eq.name, slot: eq.slot, image: eq.image, main: mainStats });
    pushModule(`装备 · ${eq.name}`, eqMainAttrs, false);

    const eqEntries = new Map();
    for (const en of (eq.entries || []).filter((e) => e.star <= star)) {
      eqEntries.set(en.id, en);
    }
    for (const en of eqEntries.values()) {
      entryLevels.set(en.id, (entryLevels.get(en.id) || 0) + en.level);
    }

    if (eq.set) {
      setMap.set(eq.set.id, { ...eq.set, count: (setMap.get(eq.set.id)?.count || 0) + 1 });
    }
  }

  for (const [entryId, combinedLevel] of entryLevels) {
    const candidates = loadout.entries[entryId];
    if (!candidates?.length) continue;
    const entry = candidates.findLast((e) => e.level <= combinedLevel) || candidates[0];
    skills.push({ ...entry, source: '普通装备技能', active: true, combinedLevel });
    pushModule(`装备技能 · ${entry.name}`, entry.attributes, false);
  }

  const sets = [...setMap.values()].map((s) => ({
    ...s,
    effects: s.effects.map((ef) => ({ ...ef, active: s.count >= ef.pieces })),
  }));
  for (const s of sets) {
    for (const ef of s.effects) {
      if (ef.active) {
        skills.push({ ...ef, source: `套装 · ${s.name}`, level: 1, active: true });
        pushModule(`套装 · ${s.name} ${ef.pieces}件`, ef.attributes, false);
      }
    }
  }

  const raw = {};
  const whiteRaw = {};
  for (const mod of modules) {
    addAttrs(raw, mod.attributes);
    if (mod.white) addAttrs(whiteRaw, mod.attributes);
  }

  const attrById = new Map(loadout.attributes.map((a) => [a.id, a]));
  const evalAttr = (attrMap, attr) => {
    if (attr.groupType === 1) {
      const children = loadout.attributes.filter((a) => a.baseId === attr.id);
      const pctAttr = children.find((a) => a.groupType === 2);
      const flatAttr = children.find((a) => a.groupType === 3);
      return Math.fround(
        Math.fround((attrMap[attr.id] || 0) * Math.fround(1 + (attrMap[pctAttr?.id] || 0) / 1e4)) +
          (attrMap[flatAttr?.id] || 0)
      );
    }
    return attrMap[attr.id] || 0;
  };

  const rows = loadout.attributes
    .filter((a) => a.section > 0 || PROMOTED_HIDDEN_ATTRS.has(a.id))
    .map((a) =>
      PROMOTED_HIDDEN_ATTRS.has(a.id)
        ? { ...a, section: 2, order: PROMOTED_HIDDEN_ATTRS.get(a.id), gameHidden: a.section === 0 }
        : a
    )
    .sort((a, b) => a.section - b.section || a.order - b.order)
    .map((a) => {
      const total = evalAttr(raw, a);
      const split = loadout.display.splitIds.includes(a.id);
      const black = split ? evalAttr(whiteRaw, a) : total;
      const green = split ? Math.fround(total - black) : 0;
      const parts = modules
        .map((m) => ({ name: m.name, white: m.white, value: evalAttr(m.attributes, a) }))
        .filter((p) => p.value);
      return { ...a, total, black, green, parts };
    });

  const hidden = Object.entries(raw).filter(
    ([id, val]) =>
      val &&
      attrById.get(id)?.section === 0 &&
      !PROMOTED_HIDDEN_ATTRS.has(id) &&
      ![2, 3].includes(attrById.get(id)?.groupType)
  );

  return {
    rows,
    skills,
    sets,
    modules,
    hidden,
    raw,
    soul,
    level,
    rank,
    equipmentStats,
  };
}

function stripEquipmentAndSetNativeFromRaw(statResult) {
  const combatRaw = { ...statResult.raw };
  for (const sk of statResult.skills) {
    if (sk.active !== false && (sk.source === '普通装备技能' || sk.source?.startsWith('套装 · '))) {
      for (const [k, v] of Object.entries(sk.attributes || {})) {
        combatRaw[k] = (combatRaw[k] || 0) - v;
      }
    }
  }
  return combatRaw;
}

// ---------- 95178 Skill Presets & Pending Track Rules ----------

function getHqPendingClauses(hqData, skillId, sourceVersion) {
  return sourceVersion === hqData.gb && skillId ? hqData.HQ[skillId] ?? [] : [];
}

function applyGradeMultipliersToPreset(preset, skillId, grade, category, hqData) {
  const allClauses = getHqPendingClauses(hqData, skillId, preset.sourceVersion).filter((c) => c.kind === category);
  if (!allClauses.length) return preset;
  const activeClauses = allClauses.filter((c) => grade >= c.grade);
  const appliedCounts = new Map();
  const isNativeSeg = preset.sourceKind === 'native-segment';

  const newComponents = preset.components.map((comp) => {
    const matches = activeClauses.filter(
      (c) =>
        comp.source === 'verified-hits' &&
        !!comp.sourceKey &&
        (c.status === 'modeled' || (isNativeSeg && c.status === 'segment-only')) &&
        c.leafKeys?.includes(comp.sourceKey)
    );
    if (!matches.length) return comp;
    const sumPct = matches.reduce((acc, c) => acc + c.percent, 0);
    for (const c of matches) appliedCounts.set(c, (appliedCounts.get(c) ?? 0) + 1);
    return { ...comp, ratio: (comp.ratio * (100 + sumPct)) / 100 };
  });

  const notes = activeClauses.map((c) => {
    const cnt = appliedCounts.get(c);
    if (cnt === newComponents.length && cnt > 0) {
      return `已计入定弦 ${c.grade} 的${c.scope}倍率加成（+${c.percent}%）。`;
    }
    if (cnt) {
      return `定弦 ${c.grade} 的${c.scope}倍率加成（+${c.percent}%）已计入已核伤害段，其余伤害段待核。`;
    }
    return `定弦 ${c.grade} 的${c.scope}倍率加成待核，未计入。${c.reason ?? ''}`;
  });

  return {
    ...preset,
    components: newComponents,
    multiplierGrade: grade,
    gradeMultiplierNotes: notes,
  };
}

function getGroupElement(group) {
  return Number.isInteger(group.damageElementalType) ? ALL_ELEMENTS_WITH_NONE[group.damageElementalType] : undefined;
}

function extractElementsFromText(text) {
  return [...new Set([...text.matchAll(/([火风地木冰水雷光暗])(?:属性|与|和)/g)].map((m) => m[1]))];
}

function parseDamageFromText(text, category, allowBranch = false) {
  const out = [];
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)%(攻击力|防御力|防御|生命值上限|生命上限)(?:的)?([^。；\n]*?伤害)/g)) {
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const prefix = text.slice(lineStart, m.index);
    if (
      /每(?:隔)?[0-9一二三四五六七八九十]*秒|^\s*木棺(?:初始|第二|第三)型[：:]|^\s*(?:啃咬|撕裂|冰锥)[：:]/.test(prefix) ||
      (!allowBranch && /可派生|可在[0-9]+秒内施放第二段|再次按攻击键|此时长按|此时.*攻击键/.test(prefix))
    ) {
      continue;
    }
    const ctxWin = text.slice(Math.max(0, m.index - 55), m.index);
    const hitsMatch =
      /造成(?:至多|最多)?([1-9]\d*)次\s*$/.exec(ctxWin) ||
      /([1-9]\d*)击伤害[^。\n]*每击[^。\n]*$/.exec(ctxWin);
    const els = extractElementsFromText(m[3]);
    const basis = m[2].startsWith('防御') ? 'DEF' : m[2].startsWith('生命') ? 'MAXHP' : 'ATK';
    const isTrue = /真实伤害/.test(m[3]);
    out.push({
      name: `第${out.length + 1}组伤害`,
      basis,
      ratio: Number(m[1]),
      hits: hitsMatch ? Number(hitsMatch[1]) : 1,
      type: isTrue ? 'true' : 'normal',
      element: els.length ? els.join('／') : '无',
      category,
      canCrit: !isTrue,
      source: 'text-total',
    });
  }
  return out;
}

function extractMarkGainsFromText(text) {
  const cleaned = text
    .split('\n')
    .filter((line) => !/^\s*木棺(?:初始|第二|第三)型[：:]|每次|每隔|每秒|若|已获得|拥有/.test(line))
    .join('\n');
  const gains = {};
  for (const m of cleaned.matchAll(/获得[^。；\n]*?印记(?:与[火风地木冰水雷光暗]印记)?/g)) {
    const seg = m[0];
    if (/随机|上次|额外|至多|最多/.test(seg)) continue;
    const cntMatch = /获得(?:各)?([1-5])枚/.exec(seg);
    if (!cntMatch) continue;
    for (const el of [...seg.matchAll(/([火风地木冰水雷光暗])(?:印记|(?=[与或、]))/g)].map((x) => x[1])) {
      gains[el] = Math.min(5, (gains[el] || 0) + Number(cntMatch[1]));
    }
  }
  return gains;
}

function parseConsumeOptions(description, heroId, skillId, grade, normalStageCount) {
  const map = new Map();
  for (const m of (description || '').matchAll(/消耗[^。；\n]+/g)) {
    if (normalStageCount !== undefined) {
      const sentenceStart = Math.max(
        description.lastIndexOf('\n', m.index) + 1,
        description.lastIndexOf('。', m.index) + 1
      );
      const before = description.slice(sentenceStart, m.index);
      const stMatch = /第([一二三四五六七八九十1-9])段/.exec(before)?.[1];
      const stNum = stMatch ? '一二三四五六七八九十'.indexOf(stMatch) + 1 || Number(stMatch) : 0;
      if (/追击|派生/.test(before) || normalStageCount < stNum) continue;
    }
    const seg = m[0];
    const cntMatch = /消耗(?:至多|最多)?(?:各)?([1-5])枚/.exec(seg);
    if (!cntMatch || !seg.includes('超限伤害')) continue;
    const els = [...seg.matchAll(/([火风地木冰水雷光暗])(?:印记|(?=[与或、]))/g)].map((x) => x[1]);
    const choice = seg.includes('或') ? els.join('或') : undefined;
    for (const el of els) {
      let max = Number(cntMatch[1]);
      if (heroId === '101010' && skillId === '10101001' && grade >= 6 && el === '风') {
        max = 2;
      }
      const prev = map.get(el);
      if (!prev || prev.max < max) {
        map.set(el, { element: el, max, choice });
      }
    }
  }
  return [...map.values()];
}

function getNormalStageOfGroup(group) {
  const hitStage = group.hits.find((h) => h.normalStage !== undefined)?.normalStage;
  if (hitStage !== undefined) return hitStage;
  const labelMatch = /^普攻第(\d+)段$/.exec(group.actionLabel || '');
  if (labelMatch) return Number(labelMatch[1]);
  if (!group.nativeEvidence || group.actionLabel === '普攻') {
    for (const n of group.names || []) {
      const nm = /^(?:A(\d+)(?: |$)|普攻(\d+))/.exec(n);
      if (nm) return Number(nm[1] || nm[2]);
    }
    if (group.actionLabel === '普攻') return 1;
  }
  return undefined;
}

export function buildSkillPresets95178(input, hqData, heroId = '') {
  const grade = Math.max(0, Math.min(6, Math.floor(input.grade || 0)));
  const hitVisible = (h) => grade >= (h.gradeMin ?? 0) && grade <= (h.gradeMax ?? 6);
  const leveledGroups = (input.groups || []).map((g) => {
    const paramLv = g.levelSourceSkillId
      ? input.skillLevels?.[g.levelSourceSkillId] ?? g.parameterLevel ?? 1
      : g.parameterLevel ?? 1;
    const byLv = g.damagePercentByLevel?.find((x) => x.level === paramLv);
    return {
      ...g,
      ...(byLv ? { damagePercent: byLv.percent, parameterLevel: paramLv } : {}),
      hits: (g.hits || []).filter(hitVisible),
    };
  });

  const castGroups = leveledGroups.map((g) => ({
    ...g,
    hits: g.hits.filter((h) => h.method !== 'native-direct-window'),
  }));
  const sourceVersion =
    input.sourceVersion || leveledGroups.find((g) => g.nativeEvidence)?.nativeEvidence?.sourceVersion;

  const headers = [...(input.description || '').matchAll(/【([^】]+)】/g)];
  const allowedKinds = ['普攻', '重击', '闪击', '跃击', '星鸣技', '星决技', '星携技'];
  let sections = headers
    .filter((m) => allowedKinds.includes(m[1]))
    .map((m) => {
      const next = headers.find((h) => h.index > m.index);
      return {
        kind: m[1],
        text: input.description.slice(m.index, next?.index ?? input.description.length),
      };
    });
  if (!sections.length) {
    sections.push({ kind: input.kind, text: input.description || '' });
  }

  sections = sections.flatMap((sec) => {
    const secondStage = /可在[0-9]+秒内施放第二段攻击/.exec(sec.text);
    if (secondStage) {
      const splitIdx = sec.text.lastIndexOf('\n', secondStage.index) + 1;
      return [
        { ...sec, text: sec.text.slice(0, splitIdx), label: `${sec.kind}·第一段` },
        { ...sec, text: sec.text.slice(splitIdx), label: `${sec.kind}·第二段`, allowBranch: true },
      ];
    }
    if (/箭矢命中敌方/.test(sec.text) && /箭矢命中地面/.test(sec.text)) {
      const hitEnemy = /箭矢命中敌方[^；。\n]+/.exec(sec.text)?.[0] || '';
      const hitGround = /箭矢命中地面[^；。\n]+/.exec(sec.text)?.[0] || '';
      const gainLines = sec.text
        .split('\n')
        .filter((l) => /施放后获得/.test(l))
        .join('\n');
      return [
        { ...sec, label: `${sec.kind}·命中敌方`, text: `${hitEnemy}。\n${gainLines}` },
        { ...sec, label: `${sec.kind}·命中地面`, text: `${hitGround}。\n${gainLines}` },
      ];
    }
    return [sec];
  });

  if (input.id === XIAOYU_NORMAL_ID) {
    sections = sections.flatMap((sec) => {
      const isBondedLine = (l) => l.includes('已获得') || l.includes('拥有「与君结缘」');
      if (sec.kind === '普攻') {
        return [
          {
            ...sec,
            text: sec.text
              .split('\n')
              .filter((l) => (input.bonded ? isBondedLine(l) : !isBondedLine(l)))
              .join('\n'),
          },
        ];
      }
      if (sec.kind !== '重击') return [sec];
      const lines = sec.text.split(/\n+/);
      const firstLine = lines[0];
      const enhHeavy = lines.find((l) => l.startsWith('施放强化重击时')) || '';
      const finisher =
        lines.find((l) => (input.bonded ? l.startsWith('若已获得') || l.startsWith('若拥有') : l.startsWith('在普攻最后一段'))) ||
        '';
      return [
        {
          ...sec,
          label: input.bonded ? '结缘·强化重击' : '重击',
          text: input.bonded ? `${enhHeavy}\n${/获得[1-5]枚风印记/.exec(firstLine)?.[0] || ''}` : firstLine,
        },
        {
          ...sec,
          label: input.bonded ? '结缘·强化派生重击' : '派生重击',
          text: finisher,
          allowBranch: true,
        },
      ];
    });
  }

  const isValidNativeGroup = (g) =>
    Number.isFinite(g.damagePercent) &&
    ['ATK', 'DEF', 'MAXHP'].includes(g.basis || '') &&
    getGroupElement(g) !== undefined;
  const hasConfirmedHit = (g) => g.hits.some((h) => h.confirmed && h.count > 0);

  const mainPresets = sections.map((sec, idx) => {
    const category = sec.kind === '闪击' ? '其他' : sec.kind;
    const textComps = parseDamageFromText(sec.text, category, sec.allowBranch);
    const matchingGroups = castGroups.filter(
      (g) =>
        (g.actionLabel === sec.kind ||
          g.hits.some((h) => h.castKind === sec.kind) ||
          (sec.kind === '普攻' && /^普攻第\d+段$/.test(g.actionLabel || ''))) &&
        Number.isFinite(g.damagePercent) &&
        ['ATK', 'DEF', 'MAXHP'].includes(g.basis || '') &&
        [1, 2, 3, 4, 6, 7].includes(g.damageType)
    );

    const stageMatch = sec.kind === '普攻' ? /(?:至多|最多|变为)([一二三四五六七八九十1-9])段/.exec(sec.text)?.[1] : undefined;
    const totalStages = stageMatch ? '一二三四五六七八九十'.indexOf(stageMatch) + 1 || Number(stageMatch) : 0;
    const normalChain = totalStages
      ? { count: totalStages, total: totalStages, ...(input.id === XIAOYU_NORMAL_ID ? { bonded: !!input.bonded } : {}) }
      : undefined;

    const stageGroupsList = normalChain
      ? Array.from({ length: totalStages }, (_, stIdx) => {
          const stNum = stIdx + 1;
          const stGroups = castGroups.filter(
            (g) =>
              getNormalStageOfGroup(g) === stNum &&
              [1, 2, 3, 4, 6, 7].includes(g.damageType) &&
              g.nativeEvidence?.state !== 'removed'
          );
          return stGroups.filter((g) => {
            const fws = g.nativeEvidence?.formWindows;
            if (!g.actionSkillId || !fws?.length || g.hits.some((h) => h.confirmed)) return true;
            const chainFws = stGroups
              .filter(
                (other) =>
                  other.actionSkillId === g.actionSkillId &&
                  other.hits.some((h) => h.confirmed && h.method === 'native-chain-composition')
              )
              .flatMap((other) => other.nativeEvidence?.formWindows || []);
            return !chainFws.length || fws.some((fw) => chainFws.some((cfw) => cfw.playerSkillId === fw.playerSkillId));
          });
        })
      : undefined;

    const normalStages = stageGroupsList?.map((stGroups, stIdx) =>
      (input.bonded && input.id === XIAOYU_NORMAL_ID) || !stGroups.length || stGroups.some((g) => !hasConfirmedHit(g) || !isValidNativeGroup(g))
        ? null
        : stGroups.map((g) => ({
            name: `普攻第${stIdx + 1}段 · ${g.names.join('／')}`,
            basis: g.basis,
            ratio: g.damagePercent,
            hits: g.hits.find((h) => h.confirmed && h.count > 0).count,
            type: 'normal',
            element: getGroupElement(g),
            sourceKey: g.sourceKey,
            elementCalFactor: g.elementCalFactor,
            breakPercent: g.breakPercent ?? null,
            category: '普攻',
            canCrit: true,
            source: 'verified-hits',
          }))
    );

    const anyStageIncomplete = !!normalStages?.some((st) => st === null);
    const confirmedGroups = (stageGroupsList?.flat() ?? matchingGroups).filter(
      (g) => hasConfirmedHit(g) && isValidNativeGroup(g)
    );
    const textTotalRatio = textComps.reduce((acc, c) => acc + c.ratio * c.hits, 0);
    const nativeTotalRatio = confirmedGroups.reduce(
      (acc, g) => acc + g.damagePercent * g.hits.find((h) => h.confirmed && h.count > 0).count,
      0
    );
    const matchesText =
      confirmedGroups.length > 0 &&
      textComps.length > 0 &&
      Math.abs(nativeTotalRatio - textTotalRatio) <=
        Math.max(1, 0.51 * textComps.reduce((acc, c) => acc + c.hits, 0)) &&
      new Set(textComps.map((c) => c.basis)).size === 1 &&
      !anyStageIncomplete;

    const fullNativeChain =
      !!stageGroupsList &&
      !anyStageIncomplete &&
      stageGroupsList.every((stGroups, stIdx) =>
        stGroups.every((g) =>
          g.hits.some((h) => h.confirmed && h.method === 'native-chain-composition' && h.normalStage === stIdx + 1)
        )
      );
    const fullNativeCast =
      !stageGroupsList &&
      matchingGroups.length > 0 &&
      matchingGroups.every(
        (g) =>
          isValidNativeGroup(g) &&
          g.hits.some((h) => h.confirmed && h.method === 'native-cast-composition' && h.castKind === sec.kind)
      );

    const useNative = !(normalChain && input.id === XIAOYU_NORMAL_ID) && (matchesText || fullNativeChain || fullNativeCast);
    let components = useNative
      ? confirmedGroups.map((g, gIdx) => ({
          name: g.names.join('／') || `伤害段${gIdx + 1}`,
          basis: g.basis,
          ratio: g.damagePercent,
          hits: g.hits.find((h) => h.confirmed && h.count > 0).count,
          type: g.damageType === 6 ? 'true' : 'normal',
          element: getGroupElement(g),
          sourceKey: g.sourceKey,
          elementCalFactor: g.elementCalFactor,
          breakPercent: g.breakPercent ?? null,
          category,
          canCrit: g.damageType !== 6 && g.damageType !== 7,
          source: 'verified-hits',
        }))
      : textComps;

    const notes = [];
    const castHit = useNative
      ? confirmedGroups.flatMap((g) => g.hits).find((h) => h.castLabel && h.castKind === sec.kind)
      : undefined;
    if (castHit?.castNotice) notes.push(castHit.castNotice);

    let gradeRange;
    const gradedHits = (input.groups || [])
      .flatMap((g) => g.hits || [])
      .filter((h) => h.castKind === sec.kind && (h.gradeMin !== undefined || h.gradeMax !== undefined));
    if (gradedHits.length) {
      let minG = 0;
      let maxG = 6;
      for (const h of gradedHits) {
        const gMin = h.gradeMin ?? 0;
        const gMax = h.gradeMax ?? 6;
        if (hitVisible(h)) {
          minG = Math.max(minG, gMin);
          maxG = Math.min(maxG, gMax);
        } else if (grade < gMin) {
          maxG = Math.min(maxG, gMin - 1);
        } else {
          minG = Math.max(minG, gMax + 1);
        }
      }
      gradeRange = [minG, maxG];
      notes.push(
        `原生轨道按当前定弦${grade}选择；此组合适用定弦${minG === maxG ? minG : `${minG}–${maxG}`}，跨分支调整定弦后需重新添加。`
      );
    }

    if (/每(?:隔)?[0-9一二三四五六七八九十]*秒|木棺(?:初始|第二|第三)型|啃咬[：:]/.test(sec.text)) {
      notes.push('未自动叠加召唤物不同形态、独立攻击招式和周期伤害。');
    }
    if (components.length && !useNative) {
      notes.push('按正文总倍率合并；总倍率的1次表示整次施放，不代表实际只有1次命中。');
    }
    if ((fullNativeChain || fullNativeCast) && !matchesText) {
      notes.push(
        `原生组合与当前等级参数合计${nativeTotalRatio.toLocaleString('zh-CN', {
          maximumFractionDigits: 4,
        })}%，与正文${textTotalRatio}%不同；按原生叶计算，不按正文缩放。`
      );
    }
    const inheritedGrp = matchingGroups.find((g) => g.damagePercentByLevel?.length && g.levelSourceSkillId);
    if (inheritedGrp) {
      notes.push(`后续攻击按普攻有效Lv${inheritedGrp.parameterLevel || 1}取参数，不直接沿用星鸣技等级。`);
    }

    const hasDamageText = /造成(?!的)[^。；\n]*伤害/.test(sec.text);
    const incomplete =
      components.some((c) => c.element.includes('／')) ||
      (!components.length && (hasDamageText || anyStageIncomplete || matchingGroups.some((g) => !isValidNativeGroup(g))));
    if (sourceVersion === '3217420' && !useNative && components.length && (anyStageIncomplete || matchingGroups.some((g) => g.nativeEvidence?.change === 'changed'))) {
      notes.push('原生整招合计待核，此预设采用公测技能正文。');
    }
    const incompleteReason = incomplete ? '整招伤害待核。缩放基准、命中组合或元素归属尚未核实，暂不能加入计算。' : undefined;
    if (incompleteReason) notes.push(incompleteReason);

    if (matchingGroups.some((g) => !g.hits.some((h) => h.confirmed)) && matchesText) {
      notes.push('条件强化或派生招式未计入基础施放，请按实际招式核对。');
    }
    if (components.length > 1 && /若|拥有|已获得|强化|第二型|第三型/.test(sec.text) && !matchesText && sec.kind === '重击') {
      components = components.slice(0, 1);
      notes.push('默认采用普通重击；强化/派生分支请按实际招式编辑各段，未自动与普通重击相加。');
    }

    const trigger = sec.kind === '星携技' ? (/离场时触发/.test(sec.text) ? 'exit' : 'enter') : undefined;
    if (normalChain && input.id === XIAOYU_NORMAL_ID) {
      if (input.bonded) {
        components = parseDamageFromText(sec.text, '普攻');
      }
      notes.push(input.bonded ? '结缘普攻共3段；不与普通5段普攻相加。' : '普通普攻共5段；仅第5段命中后获得1枚风印记。');
    }

    const markGains = extractMarkGainsFromText(sec.text);
    const sourceKind = useNative && components.some((c) => c.source === 'verified-hits') ? 'native-cast' : 'text-total';
    const presetObj = applyGradeMultipliersToPreset(
      {
        incomplete,
        incompleteReason,
        gradeRange,
        normalChain,
        normalStages,
        requiresXiaoyuFinisher: input.id === XIAOYU_NORMAL_ID && !!sec.label?.includes('派生'),
        xiaoyuBonded: input.id.startsWith('101010') ? !!input.bonded : undefined,
        id: `${input.id}:${idx}`,
        skillId: input.id,
        label: castHit?.castLabel || sec.label || sec.kind,
        description: sec.text,
        components: incomplete ? [] : components,
        notes,
        trigger,
        markGains,
        consumeOptions: parseConsumeOptions(
          sec.text,
          heroId || input.id.slice(0, 6),
          input.id,
          grade,
          normalChain?.count
        ),
        sourceVersion,
        sourceKind,
      },
      input.id,
      grade,
      sec.kind,
      hqData
    );

    return presetObj;
  });

  // Native single segments
  const nativeSegments = [];
  if (input.kind !== '星携技') {
    for (const g of leveledGroups) {
      const ev = g.nativeEvidence;
      const el = getGroupElement(g);
      const ratio = g.damagePercent;
      const basis = g.basis;
      if (ev?.state !== 'confirmed' || !ev.formula?.parameters || el === undefined || ratio === undefined || !Number.isFinite(ratio) || !basis || ![1, 2, 3, 4].includes(g.damageType)) {
        continue;
      }
      const actionLabel = g.actionLabel || '';
      const cat = actionLabel === '闪击' ? '其他' : ['重击', '跃击'].includes(actionLabel) ? actionLabel : actionLabel.startsWith('普攻') ? '普攻' : input.kind;
      const { ids, parameters } = ev.formula;
      if (
        ids[0] !== 1 ||
        ![2, 23, 101, 104].includes(ids[1]) ||
        (ids[2] !== 0 && ids[2] !== 201) ||
        (ids[1] === 2 &&
          [16, 17, 18, 20].some(
            (pIdx) =>
              parameters[pIdx] !== 0 &&
              !getHqPendingClauses(hqData, input.id, sourceVersion ?? ev.sourceVersion).some(
                (cl) =>
                  cl.kind === cat &&
                  cl.parameter?.charCodeAt(0) === 65 + pIdx &&
                  100 * cl.percent === parameters[pIdx] &&
                  g.sourceKey &&
                  cl.leafKeys?.includes(g.sourceKey)
              )
          ))
      ) {
        continue;
      }

      const byFormTrack = new Map();
      for (const fw of ev.formWindows || []) {
        if (fw.hitCount !== 1 || fw.startFrame === null || fw.condition !== '活动轨道且单目标接触命中') continue;
        if (input.id === XIAOYU_NORMAL_ID) {
          const leafInfo = XIAOYU_BONDED_LEAF_MAP.get(g.sourceKey?.toLowerCase().split('/').at(-1) || '');
          if (g.actionSkillId !== XIAOYU_NORMAL_ID || leafInfo?.bonded !== !!input.bonded || fw.playerSkillId !== leafInfo?.playerSkillId) {
            continue;
          }
        }
        const key = `${fw.formIndex}:${fw.trackGroup}`;
        const list = byFormTrack.get(key) || [];
        list.push(fw);
        byFormTrack.set(key, list);
      }

      for (const [key, wins] of byFormTrack) {
        const segName = g.names.join('／') || g.actionLabel || '伤害配置';
        const frameDesc = wins
          .map((w) => (w.hitFrame === null ? `${w.startFrame}起（${w.frameCount ?? '时长待核'}帧窗口）` : String(w.hitFrame)))
          .join('、');
        const formLabel = input.id === XIAOYU_NORMAL_ID ? (input.bonded ? '结缘普攻' : '普通普攻') : `形态 ${wins[0].formIndex}`;
        const segPreset = applyGradeMultipliersToPreset(
          {
            id: `${input.id}:segment:${g.index}:${key}`,
            skillId: input.id,
            label: `原生单段 · ${formLabel} · ${segName}`,
            description: '',
            sourceVersion: ev.sourceVersion,
            sourceKind: 'native-segment',
            markGains: {},
            notes: [
              `原生窗口 ${frameDesc}，活动轨道且单目标接触时计 ${wins.length} 次。整招合计另按正文或已核组合查看。`,
              `Lv${g.parameterLevel ?? ev.level?.value ?? 1} · ${ev.level?.inheritedFrom ? '继承技能等级' : '动作等级'}。`,
            ],
            components: [
              {
                name: segName,
                basis,
                ratio,
                hits: wins.length,
                type: 'normal',
                element: el,
                category: cat,
                sourceKey: g.sourceKey,
                elementCalFactor: g.elementCalFactor,
                breakPercent: g.breakPercent ?? null,
                canCrit: true,
                source: 'verified-hits',
              },
            ],
          },
          input.id,
          grade,
          cat,
          hqData
        );
        nativeSegments.push(segPreset);
      }
    }
  }

  return [...mainPresets, ...nativeSegments];
}

export function selectNormalStages95178(preset, count, ratioOverrides = {}) {
  if (!preset.normalChain) return { ...preset, pendingStages: [] };
  const total = preset.normalChain.total;
  const n = Math.max(1, Math.min(total, Math.floor(count) || total));
  const pendingStages = [];
  const chosen = Array.from({ length: n }, (_, idx) => {
    const manual = ratioOverrides[String(idx + 1)];
    const firstComp = preset.components[0];
    const uniqueEls = [...new Set(preset.components.map((c) => c.element))];
    if (Number.isFinite(manual) && manual >= 0 && firstComp && uniqueEls.length === 1) {
      return [{ ...firstComp, name: `普攻第${idx + 1}段`, ratio: manual, hits: 1, source: 'text-total' }];
    }
    const stageComps = preset.normalStages?.[idx];
    if (!stageComps) {
      pendingStages.push(idx + 1);
      return [];
    }
    return stageComps;
  });
  const isFullUnedited = n === total && Object.keys(ratioOverrides).length === 0;
  return {
    ...preset,
    incomplete: !!isFullUnedited && preset.incomplete,
    label: `${preset.xiaoyuBonded ? '结缘·' : ''}普攻前${n}段`,
    normalChain: { ...preset.normalChain, count: n },
    components: isFullUnedited ? preset.components : chosen.flat(),
    pendingStages: isFullUnedited ? [] : pendingStages,
    markGains: n === total ? preset.markGains : {},
    sourceKind: isFullUnedited ? preset.sourceKind : Object.keys(ratioOverrides).length ? 'manual-stages' : 'native-cast',
    notes: [...preset.notes, ...(isFullUnedited ? [] : ['按实际选择的普攻段分别结算；未确认的段倍率需要填写后才能添加。'])],
  };
}

export function getHeroSkillPresets(data, heroId, grade = 0, options = {}) {
  const hid = String(heroId);
  const detail = data.heroDetails[hid];
  if (!detail) throw new Error(`未知角色 ID: ${hid}`);
  const bonded = Boolean(options.bonded);
  const includeNativeSegments = options.includeNativeSegments ?? true;

  const skillLevels = {};
  for (const sk of detail.skills) {
    const maxLv = sk.levels.at(-1)?.level || 1;
    skillLevels[sk.id] = options.skillLevels?.[sk.id] ?? maxLv;
  }

  const allPresets = [];
  for (const sk of detail.skills) {
    const effLv = skillLevels[sk.id] || 1;
    const lvObj = sk.levels.find((l) => l.level === effLv) || sk.levels[0];
    if (!lvObj) continue;
    const presets = buildSkillPresets95178(
      {
        id: sk.id,
        kind: sk.kind,
        description: lvObj.description,
        groups: lvObj.breakInfo?.damageDetails?.groups || [],
        bonded,
        grade,
        skillLevels,
      },
      data.hqData,
      hid
    );
    for (const p of presets) {
      if (!includeNativeSegments && p.sourceKind === 'native-segment') continue;
      // Compute preset breakPercent summary from confirmed components or annotations
      const compBreakSum = p.components.reduce(
        (acc, c) => (c.breakPercent != null ? acc + c.breakPercent * c.hits : acc),
        0
      );
      const hasCompBreak = p.components.length > 0 && p.components.every((c) => c.breakPercent != null);
      allPresets.push({
        ...p,
        skillTitle: sk.title,
        skillKind: sk.kind,
        skillLevel: effLv,
        totalRatioPct: p.components.reduce((acc, c) => acc + c.ratio * c.hits, 0),
        breakPercent: hasCompBreak ? compBreakSum : null,
      });
    }
  }
  return allPresets;
}

// ---------- Page.js Buff Rule Tables (Wiki Exact + 3217420 Patch) ----------

const ruleDef = (id, kind, value, extra = {}) => ({ id, kind, value, ...extra });

const SKILL_BUFF_RULES_WIKI = {
  0x9a2145: [
    ruleDef('攻击提高', 'statPercent', /自身攻击力提高([\d.]+)%/, { scope: 'self', maxStacks: 4 }),
    ruleDef('与君结缘', 'overloadPercent', /自身超限强度提高([\d.]+)%/, { scope: 'self' }),
  ],
  0x9a1e4d: [ruleDef('灼灼', 'overloadPercent', /全队超限强度提高([\d.]+)%/, { maxStacks: 2, group: '寒悠悠:灼灼' })],
  0x9a1e58: [ruleDef('灼灼', 'overloadPercent', 8, { minGrade: 4, maxStacks: 2, group: '寒悠悠:灼灼' })],
  0x9a1e59: [
    ruleDef('继承超限强度', 'overloadPercent', /(?:自身|全队)超限强度提高([\d.]+)%/),
    ruleDef('灼灼', 'overloadPercent', 8, { defaultStacks: 2, maxStacks: 2, group: '寒悠悠:灼灼' }),
  ],
  0x9a1e62: [ruleDef('灼灼', 'overloadPercent', /全队超限强度提高([\d.]+)%/, { maxStacks: 2, group: '寒悠悠:灼灼' })],
  0x9a1e89: [ruleDef('继承火增伤', 'element', /火属性伤害提高([\d.]+)%/, { elements: ['火'] })],
  0x9a1fe9: [ruleDef('火地增伤', 'element', /火属性(?:伤害)?与地属性伤害提高([\d.]+)%/, { elements: ['火', '地'] })],
  0x9a2019: [ruleDef('重击增伤', 'damage', /重击伤害提高([\d.]+)%/, { categories: ['重击'], maxStacks: 3 })],
  0x9a22a5: [ruleDef('全队增伤', 'damage', /全队(?:造成的)?伤害提高([\d.]+)%/ )],
  0x9a22d5: [
    ruleDef('全队攻击', 'statPercent', /全队攻击力提高([\d.]+)%/, { maxStacks: 3, optional: true }),
    ruleDef('全队全属性增伤', 'element', /全队全属性伤害提高([\d.]+)%/, { maxStacks: 3, optional: true }),
  ],
  0x9ba43a: [ruleDef('反击全队攻击', 'statPercent', /自身攻击力提高([\d.]+)%/, { minGrade: 4, optional: true })],
  0xa345a9: [ruleDef('荆棘', 'defenseReduction', /防御力降低([\d.]+)%/, { group: '米砂:荆棘' })],
  0xa345b5: [
    ruleDef('印记对应增伤', 'element', /(?:对应属性伤害增加|风属性伤害和木属性伤害提高)([\d.]+)%/, {
      elements: ['木', '风'],
      review: '木/风按消耗印记分别选择，不同时默认生效。',
    }),
  ],
  0xa345be: [ruleDef('荆棘', 'defenseReduction', /防御力降低([\d.]+)%/, { group: '米砂:荆棘', optional: true })],
  0xa345e5: [
    ruleDef('种子对应增伤', 'element', /风属性伤害提高([\d.]+)%/, {
      elements: ['木', '风'],
      maxStacks: 4,
      review: '两类种子对应的木/风增益分别勾选。',
    }),
  ],
  0xa34619: [
    ruleDef('减防', 'defenseReduction', /防御力降低([\d.]+)%/, { optional: true }),
    ruleDef('敌方易伤', 'vulnerability', /使敌方受到的伤害提高([\d.]+)%/, { optional: true }),
  ],
  0xa4cc49: [ruleDef('减防', 'defenseReduction', /(?:防御力降低|降低敌方防御力)([\d.]+)%/ )],
  0xa4cc54: [ruleDef('全队暴击', 'critRate', /全队[暴爆]击率提高([\d.]+)%/ )],
  0xa4cc55: [ruleDef('全队暴击', 'critRate', /全队[暴爆]击率提高([\d.]+)%/ )],
  0xa4cc85: [ruleDef('治疗暴伤', 'critDamage', /[暴爆]击伤害提高([\d.]+)%/ )],
  0xa4ccb9: [ruleDef('继承雷增伤', 'element', /雷属性伤害提高([\d.]+)%/, { elements: ['雷'] })],
  0xa4cce9: [ruleDef('继承攻击', 'statPercent', /自身攻击力提高([\d.]+)%/ )],
  0xa4cd80: [
    ruleDef('防御转攻击', 'statFlat', /自身防御力([\d.]+)%的攻击力/, {
      conversion: { attribute: '3', ratio: 1 },
      review: '用户已确认：0弦用总防御，6弦用黑字防御换算。',
      optional: true,
    }),
    ruleDef('敌方易伤', 'vulnerability', /使敌方受到的伤害提高([\d.]+)%/, { optional: true }),
  ],
  0xa4cd8a: [
    ruleDef('敌方易伤', 'vulnerability', /受到的伤害提高([\d.]+)%/, { optional: true }),
    ruleDef('防御转攻击', 'statFlat', /防御力([\\d.]+)%的攻击力/.source ? /防御力([\d.]+)%的攻击力/ : /防御力([\d.]+)%的攻击力/, {
      conversion: { attribute: '3', ratio: 1 },
      optional: true,
    }),
  ],
  0xa95fd0: [ruleDef('烙印易伤', 'vulnerability', /受到的伤害(?:增加|提高)([\d.]+)%/, { requiresBroken: true })],
  0xa96001: [ruleDef('追击暴伤', 'critDamage', /[暴爆]击伤害提高([\d.]+)%/, { maxStacks: 6 })],
  0xaae671: [
    ruleDef('破架势后暴伤', 'critDamage', /[暴爆]击伤害提高([\d.]+)%/, { optional: true }),
    ruleDef('破架势后全队攻击', 'statPercent', /全队攻击力提高([\d.]+)%/, { optional: true }),
  ],
  0xaae6d4: [ruleDef('全队攻击', 'statPercent', /全队攻击力提高([\d.]+)%/ )],
  0xaae6d5: [ruleDef('重击增伤', 'damage', /重击伤害提高([\d.]+)%/, { categories: ['重击'] })],
  0xaae6de: [ruleDef('主控攻击', 'statPercent', /主控角色攻击力提高([\d.]+)%/ )],
  0x12fa6c5: [ruleDef('穿透', 'penetration', /(?:全队)?防御穿透提高([\d.]+)%/, { group: '星临者:穿透' })],
  0x12fa6d0: [ruleDef('穿透', 'penetration', /(?:全队)?防御穿透提高([\d.]+)%/, { group: '星临者:穿透' })],
  0x12fa6da: [
    ruleDef('全队攻击', 'statPercent', /攻击力提高([\d.]+)%/ ),
    ruleDef('穿透', 'penetration', /(?:全队)?防御穿透提高([\d.]+)%/, { group: '星临者:穿透' }),
  ],
  0x12fa701: [ruleDef('全属性易伤', 'elementVulnerability', /全属性伤害(?:提升|提高)([\d.]+)%/ )],
  0x12fa7c9: [ruleDef('全队攻击', 'statPercent', /全队攻击力提高([\d.]+)%/ )],
  0x12fa98c: [
    ruleDef('全队攻击', 'statPercent', /全队攻击力(?:增加|提高)([\d.]+)%/ ),
    ruleDef('第二段增伤', 'damage', /全队(?:造成的)?伤害提高([\d.]+)%/ ),
  ],
  0x12fa98d: [
    ruleDef('法阵超限强度', 'overload', /超限强度增加([\d.]+)点/, { optional: true }),
    ruleDef('法阵超限强度', 'overloadPercent', /超限强度提高([\d.]+)%/, { optional: true }),
  ],
  0x12fa9bd: [ruleDef('光木增伤', 'element', /木属性伤害提高([\d.]+)%/, { elements: ['光', '木'], maxStacks: 3, sharedStacks: true })],
};
for (const suf of ['01', '12', '22', '61']) {
  SKILL_BUFF_RULES_WIKI['199002' + suf] = SKILL_BUFF_RULES_WIKI['199001' + suf];
}

const SKILL_BUFF_RULES_3217420 = {
  ...SKILL_BUFF_RULES_WIKI,
  0x9a1fe8: [ruleDef('强化星鸣火地增伤', 'element', /火属性伤害和地属性伤害提高([\d.]+)%/, { elements: ['火', '地'] })],
  0x9ba430: [ruleDef('风增伤', 'element', /风属性伤害提高([\d.]+)%/, { elements: ['风'] })],
  0xa34619: [
    ruleDef('减防', 'defenseReduction', /防御力降低([\d.]+)%/, { optional: true }),
    ruleDef('敌方易伤', 'vulnerability', /使敌方受到的?伤害提高([\d.]+)%/, { optional: true }),
  ],
  0xa4ccad: [ruleDef('追猎', 'elementVulnerability', /受到的雷属性伤害提高([\d.]+)%/, { elements: ['雷'], maxStacks: 3 })],
};

const GRADE_BUFF_RULES_WIKI = {
  101010: {
    1: [ruleDef('与君结缘增伤', 'damage', 20, { scope: 'self' })],
    6: [ruleDef('超限会心', 'overloadCrit', 15, { scope: 'self' }), ruleDef('与君结缘超限增伤', 'overloadDamage', 30, { scope: 'self' })],
  },
  101003: {
    1: [ruleDef('火易伤', 'elementVulnerability', 12, { elements: ['火'] })],
    6: [ruleDef('全队火增伤', 'element', 16, { elements: ['火'] })],
  },
  101007: {
    2: [ruleDef('火地增伤', 'element', 8, { elements: ['火', '地'] })],
    4: [ruleDef('火地易伤', 'elementVulnerability', 2, { elements: ['火', '地'], maxStacks: 8 })],
    6: [ruleDef('全队攻击', 'statPercent', 15)],
  },
  101008: {
    1: [ruleDef('减防', 'defenseReduction', 20)],
  },
  101014: {
    2: [ruleDef('超限会心', 'overloadCrit', 10)],
    6: [ruleDef('魂影减防', 'defenseReduction', 4, { maxStacks: 3 })],
  },
  102001: {
    1: [ruleDef('风易伤', 'elementVulnerability', 8, { elements: ['风'] })],
    2: [ruleDef('风增伤', 'element', 15, { elements: ['风'] })],
  },
  107002: {
    2: [ruleDef('木风易伤', 'elementVulnerability', 15, { elements: ['木', '风'] })],
    6: [ruleDef('治疗木风增伤', 'element', 4, { elements: ['木', '风'], maxStacks: 6 })],
  },
  107003: {
    6: [ruleDef('重击增伤', 'damage', 18, { categories: ['重击'] })],
  },
  108002: {
    1: [ruleDef('智慧之灵暴伤', 'critDamage', 20)],
    6: [ruleDef('勇气之灵减防', 'defenseReduction', 20)],
  },
  108003: {
    2: [ruleDef('雷易伤', 'elementVulnerability', 8, { elements: ['雷'] })],
    4: [ruleDef('全队超限强度', 'overload', 80)],
  },
  108005: {
    2: [ruleDef('护盾主控增伤', 'damage', 10)],
  },
  111001: {
    4: [ruleDef('星决易伤', 'vulnerability', 15)],
    6: [ruleDef('对应属性易伤', 'elementVulnerability', 4, { elements: ['风', '雷'], maxStacks: 5 })],
  },
  112001: {
    6: [ruleDef('全队暴击', 'critRate', 8), ruleDef('全队暴伤', 'critDamage', 16)],
  },
  112002: {
    2: [ruleDef('光易伤', 'elementVulnerability', 8, { elements: ['光'] })],
    4: [ruleDef('重击增伤', 'damage', 10, { categories: ['重击'] })],
  },
  199001: {
    1: [ruleDef('星决增伤', 'damage', 10, { scope: 'self', categories: ['星决技'] })],
    6: [ruleDef('星临时刻', 'element', 15)],
  },
  199003: {
    6: [ruleDef('全队攻击', 'statPercent', 5, { maxStacks: 3 })],
  },
  199008: {
    2: [ruleDef('攻击转攻击', 'statFlat', 10, { conversion: { attribute: '1', ratio: 1 } })],
    4: [ruleDef('光易伤', 'elementVulnerability', 12, { elements: ['光'] })],
    6: [ruleDef('全队超限强度', 'overload', 100, { maxStacks: 2 })],
  },
};
GRADE_BUFF_RULES_WIKI['199002'] = GRADE_BUFF_RULES_WIKI['199001'];

const GRADE_BUFF_RULES_3217420 = {
  ...GRADE_BUFF_RULES_WIKI,
  101007: {
    ...GRADE_BUFF_RULES_WIKI[101007],
    6: [ruleDef('自身攻击', 'statPercent', 15, { scope: 'self' })],
  },
  101008: {
    1: [ruleDef('减防', 'defenseReduction', 20), ruleDef('自身攻击', 'statPercent', 20, { scope: 'self' })],
  },
  101014: {
    ...GRADE_BUFF_RULES_WIKI[101014],
    2: [ruleDef('超限会心', 'overloadCrit', 15)],
  },
  102001: {
    ...GRADE_BUFF_RULES_WIKI[102001],
    1: [ruleDef('风易伤', 'elementVulnerability', 15, { elements: ['风'] })],
    4: [ruleDef('意志主控攻击', 'statPercent', 10, { scope: 'active' })],
    6: [ruleDef('意志主控攻击强化', 'statPercent', 5, { scope: 'active' })],
  },
  108003: {
    2: [ruleDef('雷易伤', 'elementVulnerability', 15, { elements: ['雷'] })],
    4: [ruleDef('全队超限强度', 'overloadPercent', 15)],
  },
  199001: {
    ...GRADE_BUFF_RULES_WIKI[199001],
    2: [ruleDef('星临时刻·自身', 'element', 15, { scope: 'self' })],
  },
  199008: {
    2: [ruleDef('攻击转攻击', 'statFlat', 8, { conversion: { attribute: '1', ratio: 1 } })],
    4: [ruleDef('光易伤', 'elementVulnerability', 8, { elements: ['光'] })],
    6: [ruleDef('全队超限强度', 'overloadPercent', 6, { maxStacks: 2 })],
  },
};
GRADE_BUFF_RULES_3217420['199002'] = GRADE_BUFF_RULES_3217420['199001'];

function parseHeroSkillOrGradeBuffs(heroId, key, description, grade, ruleMode = 'wiki') {
  const isGrade = String(key).startsWith('grade:');
  const gNum = Number(String(key).split(':')[1]);
  const gradeTable = ruleMode === '3217420' ? GRADE_BUFF_RULES_3217420 : GRADE_BUFF_RULES_WIKI;
  const skillTable = ruleMode === '3217420' ? SKILL_BUFF_RULES_3217420 : SKILL_BUFF_RULES_WIKI;
  const rules = isGrade ? (gNum <= grade && gradeTable[heroId]?.[gNum]) || [] : skillTable[key] || [];

  return rules
    .filter((r) => grade >= (r.minGrade || 0))
    .flatMap((r) => {
      const m = r.value instanceof RegExp ? r.value.exec(description) : undefined;
      if (r.value instanceof RegExp && !m) {
        if (r.optional) return [];
        throw new Error(`辅助模型数值缺失 ${heroId}/${key}/${r.id}`);
      }
      const out = {
        ...r,
        value: typeof r.value === 'number' ? r.value : Number(m[1]),
        effectName: r.group?.split(':').at(-1),
        scope:
          r.scope ||
          (['vulnerability', 'elementVulnerability', 'defenseReduction'].includes(r.kind)
            ? 'enemy'
            : r.conversion || r.id.startsWith('继承') || r.id.includes('主控') || r.id === '追击暴伤' || r.id === '法阵超限强度'
            ? 'active'
            : 'team'),
        maxStacks: r.maxStacks || 1,
        group: r.group || `${heroId}:${key}:${r.id}`,
      };

      if (ruleMode === 'wiki') {
        if (heroId === '101007' && key === '10100761' && grade >= 1) {
          out.review = '用户review修正：每次叠1层，不翻倍，最多3层。';
        }
        if (heroId === '101014' && key === '10101461' && grade >= 6) out.value = 15;
        if (heroId === '102001' && key === '10200122' && grade >= 6) out.value = 8;
        if (heroId === '107002' && out.id === '荆棘' && grade >= 1) out.maxStacks = 2;
        if (heroId === '107002' && key === '10700213' && grade >= 4) out.value = 30;
        if (heroId === '108002' && key === '10800261' && grade >= 6) out.value = 30;
        if (heroId === '108005' && key === '10800512' && grade >= 6) {
          out.value = 50;
          out.conversion = { attribute: '3', ratio: 1, black: true };
        }
        if (heroId === '108005' && key === '10800522' && grade >= 6) out.value = 30;
        if (heroId === '112002' && key === '11200212' && grade >= 1) out.value = 30;
        if (heroId === '112002' && key === '11200213' && grade >= 6) out.value = 30;
        if (['199001', '199002'].includes(heroId) && grade >= 4) {
          if (out.kind === 'penetration') out.value = 15;
          if (String(key).endsWith('61')) out.value = 30;
        }
      } else {
        // 3217420 text-aligned rules
        if (heroId === '101014' && key === '10101461' && grade >= 6) out.value = 15;
        if (heroId === '107002' && out.id === '荆棘' && grade >= 1) out.maxStacks = 2;
        if (heroId === '107002' && key === '10700213' && grade >= 4) out.value = 32;
        if (heroId === '108002' && key === '10800261' && grade >= 6) out.value = 45;
        if (heroId === '108005' && key === '10800512' && grade >= 6) out.value = 20;
        if (heroId === '108005' && key === '10800522' && grade >= 6) {
          out.value = 40;
          out.conversion = { attribute: '3', ratio: 1, black: true };
        }
        if (heroId === '112002' && key === '11200212' && grade >= 1) out.value = 16;
        if (heroId === '112002' && key === '11200213' && grade >= 6) out.value = 30;
        if (['199001', '199002'].includes(heroId) && grade >= 4) {
          if (out.kind === 'penetration') out.value = 15;
          if (String(key).endsWith('61')) out.value = 20;
        }
        if (heroId === '101014' && key === '10101461' && out.id === '全队全属性增伤') {
          out.statScaling = { attribute: '229', step: 240, perStep: 1, cap: grade >= 6 ? 20 : 10 };
        }
        if (heroId === '107002' && key === '10700213' && out.id === '印记对应增伤') {
          out.statScaling = { attribute: '5', step: 1000, perStep: 1, cap: grade >= 4 ? 48 : 32 };
        }
        if (heroId === '107002' && key === '10700261' && out.id === '种子对应增伤') {
          out.statScaling = { attribute: '5', step: 4000, perStep: 1, cap: 8 };
        }
        if (heroId === '108002' && key === '10800212' && out.id === '全队暴击') {
          out.statScaling = { attribute: '5', step: 1600, perStep: 1, cap: 20 };
        }
        if (heroId === '108002' && key === '10800261' && out.id === '治疗暴伤') {
          out.statScaling = { attribute: '5', step: 1000, perStep: 1, cap: grade >= 6 ? 60 : 30 };
        }
      }
      return [out];
    });
}

const sr = (kind, pattern, extra = {}) => ({ kind, pattern, ...extra });
const PAT_ATK_PCT = /攻击力(?:提高|增加)([\d.]+)%/;
const PAT_DMG_PCT = /(?:造成的)?伤害提高([\d.]+)%/;
const PAT_EL_PCT = /属性伤害(?:提高|增加)([\d.]+)%/;
const PAT_OV_PCT = /超限(?:伤害)?强度(?:提高|增加)([\d.]+)%/;
const PAT_OV_FLAT = /超限强度(?:提高|增加)([\d.]+)点/;
const PAT_CRIT = /[暴爆]击率提高([\d.]+)%/;
const PAT_CDMG = /[暴爆]击伤害提高([\d.]+)%/;

const SOUL_BUFF_RULES_WIKI = {
  10011: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' })],
  10014: [sr('damage', PAT_DMG_PCT, { alwaysOn: true })],
  10018: [sr('element', PAT_EL_PCT, { scope: 'team', element: '雷', maxStacks: 20 })],
  10021: [sr('element', PAT_EL_PCT, { element: '地' })],
  10032: [sr('statPercent', /(?:提高([\d.]+)%攻击力|攻击力提高([\d.]+)%)/, { scope: 'active' })],
  10034: [sr('element', PAT_EL_PCT, { element: '光', alwaysOn: true })],
  10037: [sr('overloadPercent', PAT_OV_PCT, { maxStacks: 3 })],
  10044: [sr('element', PAT_EL_PCT, { element: '火' })],
  10047: [sr('element', PAT_EL_PCT, { element: '火', alwaysOn: true })],
  10048: [sr('statPercent', PAT_ATK_PCT)],
  10050: [sr('element', PAT_EL_PCT, { element: '暗', alwaysOn: true })],
  10055: [sr('overload', PAT_OV_FLAT, { scope: 'team', optional: true }), sr('overloadPercent', PAT_OV_PCT, { scope: 'team', optional: true })],
  10056: [sr('element', PAT_EL_PCT, { element: '风', alwaysOn: true })],
  10057: [sr('element', PAT_EL_PCT, { element: '木', alwaysOn: true })],
  10058: [sr('element', PAT_EL_PCT, { element: '地', alwaysOn: true })],
  10059: [sr('element', PAT_EL_PCT, { element: '雷', alwaysOn: true })],
  10060: [sr('damage', PAT_DMG_PCT, { categories: ['普攻'] })],
  10061: [sr('element', PAT_EL_PCT, { element: '冰', alwaysOn: true })],
  10062: [sr('element', PAT_EL_PCT, { element: '水', alwaysOn: true })],
  10068: [sr('overloadPercent', PAT_OV_PCT, { alwaysOn: true })],
  10069: [sr('overloadCrit', /超限会心率提高([\d.]+)%/, { alwaysOn: true })],
  10070: [sr('critRate', PAT_CRIT, { alwaysOn: true })],
  10071: [
    sr('element', PAT_EL_PCT, { element: '光', categories: ['重击'], optional: true }),
    sr('critRate', /重击[暴爆]击率提高([\d.]+)%/, { categories: ['重击'], optional: true }),
    sr('damage', /重击伤害提高([\d.]+)%/, { categories: ['重击'], optional: true }),
  ],
  10074: [sr('critDamage', PAT_CDMG, { alwaysOn: true })],
  10078: [sr('damage', PAT_DMG_PCT, { categories: ['星鸣技', '星决技'] })],
  10083: [
    sr('overload', PAT_OV_FLAT, { scope: 'team', maxStacks: 5, optional: true }),
    sr('statPercent', PAT_ATK_PCT, { scope: 'team', maxStacks: 5, optional: true }),
  ],
  10084: [sr('overloadPercent', PAT_OV_PCT, { maxStacks: 4 })],
  10094: [sr('damage', PAT_DMG_PCT, { categories: ['重击'] })],
  10095: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' })],
  10107: [sr('critDamage', PAT_CDMG, { scope: 'team' })],
  10120: [sr('overload', PAT_OV_FLAT, { scope: 'team', optional: true }), sr('overloadPercent', PAT_OV_PCT, { scope: 'team', optional: true })],
  10121: [sr('element', PAT_EL_PCT, { element: '风', maxStacks: 4, label: '扇底风' })],
  10122: [
    sr('overloadPercent', PAT_OV_PCT),
    sr('overloadCrit', /超限会心率提高([\d.]+)%/, { maxStacks: 3, label: '花舞' }),
  ],
  10130: [sr('damage', PAT_DMG_PCT, { categories: ['重击'] })],
  10132: [sr('statPercent', PAT_ATK_PCT, { scope: 'active' })],
  10146: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' })],
  10149: [sr('overloadPercent', PAT_OV_PCT, { scope: 'team' })],
  10154: [sr('critRate', PAT_CRIT, { categories: ['普攻'] }), sr('critDamage', PAT_CDMG, { categories: ['普攻'], maxStacks: 5 })],
  10155: [sr('element', PAT_EL_PCT, { element: '火', maxStacks: 5 })],
  10170: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' })],
  10175: [sr('statPercent', PAT_ATK_PCT, { scope: 'active' })],
  10196: [sr('statPercent', PAT_ATK_PCT, { scope: 'team', maxStacks: 9, label: '不同属性印记' })],
  10198: [sr('element', PAT_EL_PCT, { element: '火' })],
  10200: [sr('statPercent', PAT_ATK_PCT, { scope: 'team', maxStacks: 2 })],
  10217: [sr('statPercent', /防御力提高([\d.]+)%/, { label: '防御提高' })],
  10218: [sr('statPercent', PAT_ATK_PCT, { maxStacks: 5, label: '积累' })],
  10219: [sr('overloadPercent', PAT_OV_PCT)],
  10220: [sr('statPercent', PAT_ATK_PCT)],
  10221: [sr('damage', PAT_DMG_PCT)],
  10222: [sr('statPercent', PAT_ATK_PCT)],
  10225: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' })],
  10237: [sr('damage', PAT_DMG_PCT, { maxStacks: 3 })],
  10238: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' })],
  10239: [sr('overloadPercent', PAT_OV_PCT)],
  10240: [sr('statPercent', PAT_ATK_PCT, { scope: 'team', optional: true }), sr('damage', PAT_DMG_PCT, { scope: 'team', optional: true })],
  10241: [sr('overloadCrit', /超限会心率提高([\d.]+)%/, { scope: 'team', maxStacks: 5, label: '直觉' })],
  10248: [sr('element', PAT_EL_PCT, { element: '地', maxStacks: 4 })],
  10252: [sr('statPercent', PAT_ATK_PCT, { scope: 'team' }), sr('damage', /全队伤害提高([\d.]+)%/, { scope: 'team' })],
  10255: [sr('critRate', PAT_CRIT, { scope: 'team' })],
};

const SOUL_BUFF_RULES_3217420 = {
  ...SOUL_BUFF_RULES_WIKI,
  10015: [sr('penetration', /防御穿透提高([\d.]+)%/, { alwaysOn: true })],
  10018: [sr('element', PAT_EL_PCT, { scope: 'team', element: '雷', maxStacks: 5 })],
  10021: [
    sr('element', /自身光属性伤害提高([\d.]+)%/, { element: '光' }),
    sr('damage', /重击伤害提高([\d.]+)%/, { categories: ['重击'] }),
  ],
  10076: [sr('statPercent', /全队攻击力提高([\d.]+)%/, { scope: 'team' })],
  10098: [sr('damage', /重击伤害提高([\d.]+)%/, { categories: ['重击'] })],
  10123: [sr('element', PAT_EL_PCT, { element: '风' })],
  10147: [sr('damage', /全队重击伤害提高([\d.]+)%/, { scope: 'team', categories: ['重击'] })],
};

function isSoulMatched(heroProfession, soul) {
  return soul.profession === '0' || soul.profession === heroProfession;
}

function makeNativeBuffsFromAttrs(loadout, skillObj, heroId, source, series) {
  return Object.entries(skillObj.attributes || {})
    .filter(([, val]) => val !== 0)
    .map(([attrId, val]) => {
      const attr = loadout.attributes.find((a) => a.id === attrId);
      return {
        id: `${series}:native:${attrId}`,
        name: skillObj.name,
        series,
        seriesName: skillObj.name,
        source,
        group: `${series}:native:${attrId}`,
        kind: 'native',
        basis: attrId,
        value: attr?.ratio ? val / 100 : val,
        stacks: 1,
        maxStacks: 1,
        scope: 'self',
        owner: heroId,
        description: skillObj.description,
        nativeAttributes: { [attrId]: val },
        effectLabel: attr?.name || attrId,
        effectUnit: attr?.ratio ? '%' : '',
      };
    });
}

function buffDedupKey(b) {
  return `${b.group || b.id}:${b.kind}:${b.basis}:${b.element || 'all'}:${b.scope || 'team'}:${(b.scope === 'self' && b.owner) || ''}`;
}

function mergeSharedBuffs(buffs) {
  const map = new Map();
  for (const b of buffs) {
    const key = buffDedupKey(b);
    const prev = map.get(key);
    const prevScore = prev ? prev.value * Math.min(prev.stacks, prev.maxStacks ?? prev.stacks) : -Infinity;
    const curScore = b.value * Math.min(b.stacks, b.maxStacks ?? b.stacks);
    const winner = prev && prevScore > curScore ? prev : b;
    const id = `effect:${key}`;
    map.set(key, {
      ...winner,
      id,
      sources: [...new Set([...(prev?.sources || []), ...(b.sources || [b.source])])],
      origins: [...new Set([...(prev?.origins || []), ...(b.origins || [b.name])])],
      aliases: [...new Set([...(prev?.aliases || []), ...(prev ? [prev.id] : []), b.id, ...(b.aliases || [])])].filter(
        (x) => x !== id
      ),
    });
  }
  return [...map.values()];
}

function resolveEffectiveSkillLevel(member, detail, skillId, isPrimary) {
  const sk = detail.skills.find((s) => s.id === skillId);
  const baseLv = member.skillLevels?.[skillId] || member.supportLevel || (isPrimary ? 1 : sk?.levels.at(-1)?.level) || 1;
  let bonus = 0;
  if (isPrimary) {
    const idx = detail.numeric.skills.findIndex((s) => s.id === skillId);
    for (const r of detail.numeric.ranks) {
      if (r.rank > member.selection.rank) continue;
      for (const rn of r.runes) {
        if (r.rank < member.selection.rank || member.selection.runeSlots.includes(rn.slot)) {
          bonus += Number(rn.skill?.[String(idx)] || 0);
        }
      }
    }
  }
  return Math.min(sk?.levels.at(-1)?.level || baseLv, baseLv + bonus);
}

function extractAutoBuffsFromDescription(sourceId, sourceName, description, allowNonTeam) {
  const out = [];
  const patterns = [
    ['攻击力', 'statPercent', 'ATK'],
    ['防御力', 'statPercent', 'DEF'],
    ['生命上限', 'statPercent', 'MAXHP'],
    ['暴击率', 'critRate', 'ATK'],
    ['暴击伤害', 'critDamage', 'ATK'],
    ['防御穿透', 'penetration', 'ATK'],
    ['超限强度', 'overloadPercent', 'ATK'],
    ['超限会心率', 'overloadCrit', 'ATK'],
    ['伤害增幅', 'damage', 'ATK'],
    ['造成的伤害', 'damage', 'ATK'],
  ];

  for (const line of description.split(/[。\n]/).filter(Boolean)) {
    if (!allowNonTeam && !/全队|队伍|所有角色|敌方|敌人|目标|友方/.test(line)) continue;
    const catMatches = [
      ...line.matchAll(
        /((?:(?:普攻|重击|星鸣技|星决技|星携技|跃击)(?:、|与|和|及|／|\/)?)+)(?:所?造成的?|的)?(?:([火风地木冰水雷光暗])属性)?伤害(?:增幅)?(?:提高|提升|增加)([0-9]+(?:\.[0-9]+)?)%/g
      ),
    ];
    for (const cm of catMatches) {
      out.push({
        source: sourceId,
        name: `${sourceName} · ${cm[1]}增伤+${cm[3]}%`,
        kind: cm[2] ? 'element' : 'damage',
        value: Number(cm[3]),
        basis: 'ATK',
        element: cm[2],
        categories: [...new Set(cm[1].match(/普攻|重击|星鸣技|星决技|星携技|跃击/g) || [])],
        description: line,
      });
    }

    const elMatch = /([火风地木冰水雷光暗])属性伤害(?:提高|提升|增加)([0-9]+(?:\.[0-9]+)?)%/.exec(line);
    if (elMatch && !catMatches.some((cm) => cm[2] === elMatch[1])) {
      out.push({
        source: sourceId,
        name: `${sourceName} · ${elMatch[1]}属性增伤+${elMatch[2]}%`,
        kind: 'element',
        value: Number(elMatch[2]),
        basis: 'ATK',
        element: elMatch[1],
        description: line,
      });
    }

    for (const [label, kind, basis] of patterns) {
      const m = new RegExp(`${label}(?:提高|提升|增加)([0-9]+(?:\\.[0-9]+)?)%`).exec(line);
      if (!m || (label === '伤害增幅' && /属性伤害增幅/.test(line))) continue;
      const val = Number(m[1]);
      if (!out.some((x) => x.description === line && x.kind === kind && x.basis === basis)) {
        out.push({
          source: sourceId,
          name: `${sourceName} · ${label}+${val}%`,
          kind,
          value: val,
          basis,
          description: line,
        });
      }
    }
  }

  return out.map((b) => ({
    ...b,
    owner: sourceId.split(':')[1],
    maxStacks: Number(/(?:至多|最多)?(?:可)?叠加([0-9]+)层/.exec(b.description)?.[1] || 1),
    series: `auto-series:${sourceId.split(':').slice(0, 3).join(':')}`,
    scope: /全队|队伍|所有角色|友方全体/.test(b.description)
      ? 'team'
      : /切换主控角色时[可]*继承/.test(b.description)
      ? 'active'
      : 'self',
  }));
}

function buildEquipmentSkillBuffs(entrySkill, heroId, effectStacks = {}, ruleMode = 'wiki') {
  const source = `equipment:${heroId}:skill:${entrySkill.id}:${entrySkill.level}`;
  const series = `equipment:${heroId}:skill:${entrySkill.id}`;
  const group = `${series}:stacks`;
  const desc = entrySkill.description || '';
  const parsePct = (pat) => Number(new RegExp(`${pat}(?:提高|提升|增加)([0-9.]+)%`).exec(desc)?.[1] || 0);
  const maxStacks = Number(/(?:至多|最多)?(?:可)?叠加([0-9]+)层/.exec(desc)?.[1] || 1);
  const stacks = Math.max(0, Math.min(maxStacks, effectStacks[group] ?? maxStacks));

  const makeBuff = (kind, value, extra = {}) => ({
    id: `${series}:${kind}`,
    name: entrySkill.name,
    source,
    series,
    seriesName: entrySkill.name,
    group,
    kind,
    value,
    basis: 'ATK',
    description: desc,
    scope: 'self',
    owner: heroId,
    stacks,
    maxStacks,
    ...extra,
  });

  switch (entrySkill.id) {
    case '1001': {
      if (ruleMode !== '3217420') return [];
      const dmg = parsePct('(?:造成的)?伤害');
      return dmg ? [makeBuff('damage', dmg)] : [];
    }
    case '1007': {
      const ovCrit = parsePct('超限会心率');
      return ovCrit
        ? [
            makeBuff('overloadCrit', ovCrit, {
              series: `${series}:after-overload`,
              seriesName: `${entrySkill.name} · 超限后会心`,
              defaultOff: true,
              activation: { event: 'afterOverload', seconds: 15 },
            }),
          ]
        : [];
    }
    case '1014':
      return [makeBuff('damage', parsePct('(?:造成的)?伤害'), { categories: ['普攻', '重击'] })];
    case '1015':
      return [makeBuff('damage', parsePct('(?:造成的)?伤害'), { categories: ['星鸣技', '星决技'] })];
    case '1020':
      return [makeBuff('statPercent', parsePct('攻击力'))];
    case '1022':
      return [makeBuff('critRate', parsePct('暴击率')), makeBuff('critDamage', parsePct('暴击伤害'))];
    case '1023':
      return [
        makeBuff('overload', Number(/超限强度(?:增加|提高|提升)([0-9.]+)点/.exec(desc)?.[1] || 0)),
        makeBuff('overloadCrit', parsePct('超限会心率')),
      ];
    case '1024':
      return [
        makeBuff('overload', Number(/超限强度(?:增加|提高|提升)([0-9.]+)点/.exec(desc)?.[1] || 0)),
        makeBuff('overloadCrit', parsePct('超限会心率'), {
          group: `${series}:full`,
          stacks: +(stacks === maxStacks),
          maxStacks: 1,
        }),
      ];
    case '1025':
      return [makeBuff('statPercent', parsePct('攻击力')), makeBuff('critDamage', parsePct('暴击伤害'))];
    default:
      return [];
  }
}

function buildSetBuffs(loadout, setObj, pieceCount, heroId, effectStacks = {}, ruleMode = 'wiki') {
  return setObj.effects
    .filter((ef) => ef.pieces <= pieceCount)
    .flatMap((ef) => {
      const source = `set:${heroId}:${setObj.id}:${ef.pieces}`;
      const series =
        ef.pieces === 4 && ['12', '11', '14', '15', '16'].includes(String(setObj.id))
          ? `set:${setObj.id}:${ef.pieces}`
          : `set:${heroId}:${setObj.id}:${ef.pieces}`;
      const name = `${setObj.name} · ${ef.pieces}件`;
      const efPrefix = `set-effect:${ef.id}`;
      const nativeBuffs = makeNativeBuffsFromAttrs(loadout, { ...ef, name }, heroId, source, series);

      const makeBuff = (kind, value, extra = {}) => ({
        id: `${source}:${kind}:${extra.basis || 'ATK'}`,
        name,
        series,
        seriesName: name,
        source,
        group: `${efPrefix}:${kind}:${extra.basis || 'ATK'}`,
        kind,
        value,
        basis: 'ATK',
        description: ef.description,
        stacks: 1,
        maxStacks: 1,
        scope: 'self',
        owner: heroId,
        ...extra,
      });
      const makeStackBuff = (kind, value, maxStacks, extra = {}) =>
        makeBuff(kind, value, {
          maxStacks,
          stacks: effectStacks[`${efPrefix}:${kind}:${extra.basis || 'ATK'}`] ?? maxStacks,
          ...extra,
        });

      if (ef.pieces === 2) return nativeBuffs;

      switch (String(setObj.id)) {
        case '7': {
          const m = /超限伤害提高([0-9.]+)%，持续([0-9.]+)秒.*叠加(\d+)层/.exec(ef.description);
          return m
            ? [
                makeStackBuff('overloadDamage', Number(m[1]), Number(m[3]), {
                  activation: { event: 'consumeMark', seconds: Number(m[2]) },
                }),
              ]
            : [];
        }
        case '8': {
          const ov = /超限强度(?:提高|增加)([0-9.]+)([%点])，持续([0-9.]+)秒/.exec(ef.description);
          const pen = /防御穿透(?:效果)?提高([0-9.]+)%，持续([0-9.]+)秒/.exec(ef.description);
          return [
            ...(ov
              ? [
                  makeBuff(ov[2] === '%' ? 'overloadPercent' : 'overload', Number(ov[1]), {
                    activation: { event: 'enter', seconds: Number(ov[3]) },
                    description: `携带者入场时，自身${ov[0]}。`,
                  }),
                ]
              : []),
            ...(pen
              ? [
                  makeBuff('penetration', Number(pen[1]), {
                    series: `${series}:penetration`,
                    seriesName: `${name} · 防御穿透`,
                    activation: { event: 'afterOverload', seconds: Number(pen[2]) },
                    description: `携带者造成超限伤害后，自身${pen[0]}。`,
                  }),
                ]
              : []),
          ];
        }
        case '9':
          return [makeStackBuff('critDamage', 3.5, 10)];
        case '10':
          return [
            makeBuff('statPercent', 12),
            makeBuff('statPercent', 8, { id: `${source}:broken`, group: `${efPrefix}:broken`, requiresBroken: true }),
          ];
        case '11':
          return [makeBuff('element', ruleMode === '3217420' ? 25 : 14, { scope: 'team' })];
        case '12':
          return [makeBuff('overloadDamage', ruleMode === '3217420' ? 20 : 18, { scope: 'team' })];
        case '13':
          return ruleMode === '3217420'
            ? [makeStackBuff('damage', 2.5, 6, { scope: 'team' })]
            : [makeStackBuff('native', 5, 10, { nativeAttributes: { 230: 5 }, effectLabel: '破韧值', effectUnit: '' })];
        case '14':
          return [
            makeBuff('native', ruleMode === '3217420' ? 35 : 30, {
              scope: 'enemy',
              nativeAttributes: {},
              effectLabel: '架势破坏效率',
              effectUnit: '%',
            }),
          ];
        case '15':
          return [makeBuff('statPercent', ruleMode === '3217420' ? 15 : 12, { scope: 'active' })];
        case '16':
          return [
            makeBuff('native', 20, {
              scope: 'team',
              nativeAttributes: { 105: 2000 },
              effectLabel: '星决蓄能恢复速度',
              effectUnit: '%',
            }),
          ];
        default:
          return nativeBuffs;
      }
    });
}

function buildSoulBuffs(loadout, heroId, soulSel, ruleMode = 'wiki') {
  const soul = loadout.souls.find((s) => s.id === String(soulSel?.id || ''));
  if (!soul || !isSoulMatched(loadout.heroes[heroId]?.profession || '', soul)) return [];
  const rulesTable = ruleMode === '3217420' ? SOUL_BUFF_RULES_3217420 : SOUL_BUFF_RULES_WIKI;
  const rules = rulesTable[soul.id] || [];
  if (!rules.length) return [];

  const latestGrades = new Map();
  for (const g of soul.grades.filter((x) => x.grade <= (soulSel.grade ?? 0)).sort((a, b) => a.grade - b.grade)) {
    latestGrades.set(g.slot, g);
  }
  const source = `soul:${heroId}:${soul.id}:${soulSel.grade ?? 0}`;
  const out = [];
  for (const g of latestGrades.values()) {
    const entry = loadout.entries[g.id]?.find((e) => e.level === g.level);
    if (!entry) continue;
    for (const [idx, r] of rules.entries()) {
      const m = r.pattern.exec(entry.description);
      if (!m) {
        if (r.optional) continue;
        throw new Error(`灵子模型数值缺失 ${soul.id}/${g.level}/${r.kind}`);
      }
      const basis = soul.id === '10217' ? 'DEF' : 'ATK';
      const val = Number(m[1] ?? m[2]);
      out.push({
        id: `soul-effect:${heroId}:${soul.id}:${idx}`,
        name: r.label || soul.name,
        source,
        scope: r.scope || 'self',
        owner: heroId,
        kind: r.kind,
        value: val,
        basis,
        description: entry.description,
        stacks: 1,
        maxStacks: r.maxStacks || 1,
        group: `soul:${soul.id}:${idx}`,
        series: `soul:${soul.id}`,
        seriesName: soul.name,
        alwaysOn: r.alwaysOn,
        element: r.element,
        categories: r.categories,
        aliases: [`auto:soul:${heroId}:${soul.id}:${r.kind}:${basis}:${r.element || 'all'}`],
      });
    }
  }
  return out;
}

function normalizeMemberConfig(data, cfg, isPrimary = true) {
  const heroId = String(cfg.heroId || cfg.hero);
  const detail = data.heroDetails[heroId];
  if (!detail) throw new Error(`未知角色 ID: ${heroId}`);
  const heroLoadout = data.loadout.heroes[heroId];
  const level = Math.floor(clampNum(cfg.level ?? detail.numeric.maxLevel ?? 100, 1, detail.numeric.maxLevel));
  const defRank = getDefaultRankAndRunesForLevel(detail.numeric, level);
  const rank = cfg.rank !== undefined ? Math.floor(clampNum(cfg.rank, 1, detail.numeric.ranks.length)) : defRank.rank;
  const rankObj = detail.numeric.ranks.find((r) => r.rank === rank) || detail.numeric.ranks.at(-1);
  const runeSlots = cfg.runeSlots ?? rankObj.runes.map((r) => r.slot);
  const maxFav = Math.max(0, ...(heroLoadout.favorability || []).map((f) => f.level));
  const favorability = cfg.favorability !== undefined ? Math.min(maxFav, Math.max(0, cfg.favorability)) : maxFav;
  const maxGrade = Math.max(0, ...(heroLoadout.grades || []).map((g) => g.grade));
  const grade = Math.max(0, Math.min(maxGrade, Math.floor(cfg.grade ?? 0)));

  let soul = { id: '', level: 1, rank: 1, grade: 0 };
  if (cfg.soul?.id) {
    const sObj = data.soulsById.get(String(cfg.soul.id));
    if (sObj && isSoulMatched(heroLoadout.profession, sObj)) {
      const sLv = clampNum(cfg.soul.level ?? sObj.maxLevel, 1, sObj.maxLevel);
      const sRank = cfg.soul.rank ?? getSoulRank(sObj, sLv).rank;
      const maxSGrade = Math.max(0, ...sObj.grades.map((g) => g.grade));
      soul = {
        id: sObj.id,
        level: sLv,
        rank: sRank,
        grade: Math.max(0, Math.min(maxSGrade, Math.floor(cfg.soul.grade ?? 0))),
      };
    }
  }

  const equipment = isPrimary ? resolveEquipmentSelection(data, cfg.equipment) : emptyEquipmentSlots();

  let skillLevels = cfg.skillLevels;
  if (!skillLevels && cfg.skillLevelMode !== 'ui-default') {
    skillLevels = Object.fromEntries(detail.skills.map((sk) => [sk.id, sk.levels.at(-1)?.level || 1]));
  }

  return {
    hero: heroId,
    heroId,
    selection: { level, rank, runeSlots, favorability, grade, soul, equipment },
    skillLevels,
    supportLevel: cfg.supportLevel,
    setId: cfg.setId ? String(cfg.setId) : undefined,
    setPieces: cfg.setPieces ?? 4,
    secondSetId: cfg.secondSetId ? String(cfg.secondSetId) : undefined,
    supportStats: cfg.supportStats,
    effectStacks: cfg.effectStacks || {},
  };
}

function summarizePanel(statResult) {
  const byId = new Map(statResult.rows.map((r) => [r.id, r]));
  const get = (id) => byId.get(id)?.total ?? statResult.raw[id] ?? 0;
  const atkRow = byId.get('1');
  const defRow = byId.get('3');
  const hpRow = byId.get('5');
  const elementBonus = {};
  for (const [el, attrId] of Object.entries(ELEMENT_DMG_ATTR)) {
    elementBonus[el] = (get(attrId) || 0) / 100;
  }
  return {
    atk: atkRow?.total ?? 0,
    atkBlack: atkRow?.black ?? 0,
    atkGreen: atkRow?.green ?? 0,
    def: defRow?.total ?? 0,
    defBlack: defRow?.black ?? 0,
    defGreen: defRow?.green ?? 0,
    hp: hpRow?.total ?? 0,
    hpBlack: hpRow?.black ?? 0,
    hpGreen: hpRow?.green ?? 0,
    critRatePct: (get('7') || 0) / 100,
    critDamagePct: (get('8') || 15000) / 100,
    overload: get('229') || 0,
    overloadCritRatePct: (get('231') || 0) / 100,
    penetrationPct: (get('29') || 0) / 100,
    flatPenetration: get('107') || 0,
    damageBonusPct: (get('21') || 0) / 100,
    elementBonusPct: elementBonus,
    categoryBonusPct: {
      普攻: (get('125') || 0) / 100,
      重击: (get('127') || 0) / 100,
      星鸣技: (get('129') || 0) / 100,
      跃击: (get('131') || 0) / 100,
      星决技: (get('133') || 0) / 100,
    },
    breakValue: get('230') || 0,
    breakEfficiencyPct: (statResult.raw['222'] || 0) / 100,
    healingBonusPct: (get('23') || 0) / 100,
    energyRegenPct: (get('105') || 0) / 100,
    cooldownReductionPct: (get('115') || 0) / 100,
  };
}

/**
 * Build full character state + buff registry (matching 4874 + page.js)
 */
export function buildCharacterState(data, config = {}) {
  const ruleMode = config.ruleMode || 'wiki';
  const primary = normalizeMemberConfig(data, config, true);
  const teammates = (config.teamMembers || []).slice(0, 2).map((m) => normalizeMemberConfig(data, m, false));
  const members = [primary, ...teammates];

  const memberStats = members.map((m) =>
    calculateBaseStats4874(data.heroDetails[m.hero].numeric, data.loadout, m.selection)
  );
  const primaryStats = memberStats[0];
  const primaryDetail = data.heroDetails[primary.hero];

  // Build source descriptor list (ao) and whitelist (ad)
  const buffEntries = [{ id: 'manual', name: '自定义／环境', description: '' }];
  for (let mIdx = 0; mIdx < members.length; mIdx++) {
    const m = members[mIdx];
    const det = data.heroDetails[m.hero];
    const st = memberStats[mIdx];
    for (const sk of det.skills) {
      const effLv = resolveEffectiveSkillLevel(m, det, sk.id, mIdx === 0);
      const lvObj = sk.levels.find((l) => l.level === effLv) || sk.levels[0];
      buffEntries.push({
        id: `hero:${m.hero}:${sk.id}:${lvObj.level}:${m.selection.grade}`,
        name: `${sk.kind} Lv${lvObj.level}`,
        description: lvObj.description,
      });
    }
    if (mIdx === 0) {
      for (const sk of st.skills.filter((x) => x.source === '普通装备技能')) {
        buffEntries.push({
          id: `equipment:${m.hero}:skill:${sk.id}:${sk.level}`,
          name: sk.name,
          description: sk.description,
        });
      }
    }
    for (const g of data.loadout.heroes[m.hero]?.grades || []) {
      if (g.grade <= m.selection.grade) {
        buffEntries.push({
          id: `grade:${m.hero}:${g.grade}`,
          name: `定弦${g.grade}`,
          description: stripRedundantGradeDescription(g.description, g.attributes, data.loadout.attributes),
        });
      }
    }
    const sets =
      mIdx === 0
        ? st.sets
        : [m.setId, (m.setPieces ?? 4) === 2 ? m.secondSetId : undefined]
            .filter((x, idx, arr) => x && arr.indexOf(x) === idx)
            .map((sid) => {
              const sObj = data.setsById.get(sid);
              return sObj ? { ...sObj, count: m.setPieces ?? 4 } : undefined;
            })
            .filter(Boolean);
    for (const s of sets) {
      for (const ef of s.effects) {
        if (ef.pieces <= s.count) {
          buffEntries.push({
            id: `set:${m.hero}:${s.id}:${ef.pieces}`,
            name: `${s.name} · ${ef.pieces}件`,
            description: ef.description,
          });
        }
      }
    }
    if (m.selection.soul.id && st.skills.some((x) => x.source === '灵子技能' && x.active !== false)) {
      const sObj = data.soulsById.get(m.selection.soul.id);
      buffEntries.push({
        id: `soul:${m.hero}:${m.selection.soul.id}:${m.selection.soul.grade}`,
        name: `灵子 ${sObj?.name} · 升星${m.selection.soul.grade}`,
        description: st.skills
          .filter((x) => x.source === '灵子技能' && x.active !== false)
          .map((x) => x.description)
          .join('\n'),
      });
    }
  }

  const buffSourceWhitelist = buffEntries.map((b) => b.id);
  const teammateHeroIds = members.slice(1).map((m) => m.hero);

  // Auto-parsed buffs (am)
  const autoBuffs = buffEntries
    .filter((entry) => {
      if (
        entry.id.startsWith('soul:') ||
        entry.id.startsWith('equipment:') ||
        entry.id.startsWith('set:') ||
        teammateHeroIds.some((tid) => entry.id.startsWith(`hero:${tid}:`) || entry.id.startsWith(`grade:${tid}:`))
      ) {
        return false;
      }
      const parts = entry.id.split(':');
      if (['hero', 'grade'].includes(parts[0])) {
        const key = parts[0] === 'hero' ? parts[2] : `grade:${parts[2]}`;
        const mObj = members.find((m) => m.hero === parts[1]);
        if (parseHeroSkillOrGradeBuffs(parts[1], key, entry.description, mObj?.selection.grade || 0, ruleMode).length) {
          return false;
        }
      }
      return true;
    })
    .flatMap((entry) =>
      extractAutoBuffsFromDescription(
        entry.id,
        entry.name,
        entry.description,
        entry.id.startsWith(`hero:${primary.hero}:`) || entry.id.includes(`:${primary.hero}:`)
      )
    )
    .map((b) => {
      const srcPrefix =
        b.source.startsWith('hero:') || b.source.startsWith('soul:')
          ? b.source.split(':').slice(0, 3).join(':')
          : b.source;
      return {
        ...b,
        id: `auto:${srcPrefix}:${b.kind}:${b.basis}:${b.element || 'all'}`,
        group: `auto:${srcPrefix}:${b.kind}:${b.basis}:${b.element || 'all'}`,
        stacks: 1,
      };
    });

  // Member skill & grade support buffs (ah)
  const memberSupportBuffs = mergeSharedBuffs(
    members.flatMap((m, mIdx) => {
      const det = data.heroDetails[m.hero];
      const st = memberStats[mIdx];
      const totalMap = Object.fromEntries(st.rows.map((r) => [r.id, r.total]));
      const blackMap = Object.fromEntries(st.rows.map((r) => [r.id, r.black]));
      const totalWithOverride = { ...totalMap, ...m.supportStats };
      const blackWithOverride = {
        ...blackMap,
        ...(m.supportStats?.baseDefense !== undefined ? { 3: m.supportStats.baseDefense } : {}),
      };

      const expand = (key, desc, labelPrefix) => {
        const source = String(key).startsWith('grade:')
          ? `grade:${m.hero}:${String(key).split(':')[1]}`
          : `hero:${m.hero}:${key}:${resolveEffectiveSkillLevel(m, det, key, mIdx === 0)}:${m.selection.grade}`;
        return parseHeroSkillOrGradeBuffs(m.hero, key, desc, m.selection.grade, ruleMode)
          .flatMap((rule) =>
            (rule.elements?.length ? rule.elements : [undefined]).map((el) => ({
              id: `support:${m.hero}:${key}:${rule.id}:${el || 'all'}`,
              name: `${rule.effectName ? rule.effectName : `${labelPrefix} · ${rule.id}`}${el ? ` · ${el}` : ''}`,
              source,
              series: `support-series:${rule.group}`,
              seriesName: rule.effectName || rule.id,
              kind: rule.kind,
              scope: rule.scope,
              owner: m.hero,
              origins: [labelPrefix],
              value: rule.conversion
                ? (((rule.conversion.black ? blackWithOverride : totalWithOverride)[rule.conversion.attribute] || 0) *
                    rule.value) /
                  100
                : rule.statScaling
                ? Math.min(
                    rule.statScaling.cap,
                    rule.value +
                      Math.floor((blackWithOverride[rule.statScaling.attribute] || 0) / rule.statScaling.step) *
                        rule.statScaling.perStep
                  )
                : rule.value,
              basis: 'ATK',
              description: [desc, rule.review].filter(Boolean).join('\n'),
              stacks: rule.defaultStacks || 1,
              maxStacks: rule.maxStacks,
              group: `${rule.group}:${(rule.sharedStacks ? rule.elements?.[0] : el) || 'all'}`,
              element: el,
              categories: rule.categories,
              requiresBroken: rule.requiresBroken,
            }))
          )
          .map((b) => ({
            ...b,
            name: b.name.startsWith(`${labelPrefix} · `) ? b.name.slice(labelPrefix.length + 3) : b.name,
            stacks: m.effectStacks?.[b.group] ?? b.stacks,
          }));
      };

      return [
        ...det.skills.flatMap((sk) => {
          const effLv = resolveEffectiveSkillLevel(m, det, sk.id, mIdx === 0);
          const lvObj = sk.levels.find((l) => l.level === effLv) || sk.levels[0];
          return expand(sk.id, lvObj.description, `${det.title} · ${sk.title}`);
        }),
        ...(data.loadout.heroes[m.hero]?.grades || []).flatMap((g) =>
          expand(`grade:${g.grade}`, g.description, `${det.title} · 定弦${g.grade}`)
        ),
      ];
    })
  );

  // Soul buffs (ap)
  const soulBuffs = mergeSharedBuffs(
    members.flatMap((m) =>
      buildSoulBuffs(data.loadout, m.hero, m.selection.soul, ruleMode).map((b) => ({
        ...b,
        stacks: m.effectStacks?.[b.group] ?? b.stacks,
      }))
    )
  );

  // Primary equipment skills
  const eqSkills = primaryStats.skills.map((sk) =>
    sk.source === '普通装备技能' ? { ...sk, name: `装备·${sk.name}·Lv${sk.combinedLevel ?? sk.level}` } : sk
  );
  const eqNativeBuffs = eqSkills
    .filter((sk) => sk.source === '普通装备技能' && sk.active !== false)
    .flatMap((sk) =>
      makeNativeBuffsFromAttrs(
        data.loadout,
        sk,
        primary.hero,
        `equipment:${primary.hero}:skill:${sk.id}:${sk.level}`,
        `equipment:${primary.hero}:skill:${sk.id}`
      )
    );
  const eqTriggerBuffs = eqSkills
    .filter((sk) => sk.source === '普通装备技能')
    .flatMap((sk) => buildEquipmentSkillBuffs(sk, primary.hero, primary.effectStacks, ruleMode));

  // Set buffs across members
  const setBuffs = members.flatMap((m, mIdx) => {
    const sets =
      mIdx === 0
        ? memberStats[mIdx].sets
        : [m.setId, (m.setPieces ?? 4) === 2 ? m.secondSetId : undefined]
            .filter((x, idx, arr) => x && arr.indexOf(x) === idx)
            .map((sid) => {
              const sObj = data.setsById.get(sid);
              return sObj ? { ...sObj, count: m.setPieces ?? 4 } : undefined;
            })
            .filter(Boolean);
    return sets.flatMap((sObj) => buildSetBuffs(data.loadout, sObj, sObj.count, m.hero, m.effectStacks, ruleMode));
  });

  // Custom buffs
  const customBuffs = (config.customBuffs || []).map((cb, idx) => ({
    id: cb.id || `custom:${idx}`,
    group: cb.group || cb.id || `custom:${idx}`,
    series: cb.series || cb.group || cb.id || `custom:${idx}`,
    name: cb.name || `自定义增益 ${idx + 1}`,
    source: cb.source || 'manual',
    owner: cb.owner || primary.hero,
    kind: cb.kind,
    value: Number(cb.value || 0),
    basis: cb.basis || 'ATK',
    description: cb.description || '',
    stacks: cb.stacks ?? 1,
    maxStacks: cb.maxStacks ?? cb.stacks ?? 1,
    scope: cb.scope || 'team',
    element: cb.element,
    categories: cb.categories,
    requiresBroken: cb.requiresBroken,
    alwaysOn: cb.alwaysOn,
    activation: cb.activation,
  }));

  const availableBuffs = [
    ...eqNativeBuffs,
    ...eqTriggerBuffs,
    ...setBuffs,
    ...autoBuffs,
    ...memberSupportBuffs,
    ...soulBuffs,
    ...customBuffs,
  ].map((b) => {
    const owner = b.owner || primary.hero;
    const ownerMember = members.find((m) => m.hero === owner);
    return {
      ...b,
      owner,
      stacks: ownerMember?.effectStacks?.[b.group] ?? b.stacks,
    };
  });

  const disabledSet = new Set(config.disabledSeries || []);
  const optedInSet = new Set(config.optedInSeries || []);
  let enabledSeries;
  if (Array.isArray(config.activeBuffIds)) {
    const wanted = new Set(config.activeBuffIds);
    enabledSeries = [
      ...new Set(
        availableBuffs
          .filter((b) => wanted.has(b.id) || wanted.has(b.series) || wanted.has(b.group) || (b.aliases || []).some((a) => wanted.has(a)))
          .map((b) => b.series || b.group || b.id)
      ),
    ];
  } else {
    enabledSeries = [
      ...new Set(
        availableBuffs
          .filter((b) => !b.defaultOff || optedInSet.has(b.series || b.group || b.id))
          .map((b) => b.series || b.group || b.id)
      ),
    ].filter((sId) => !disabledSet.has(sId));
  }

  return {
    heroId: primary.hero,
    name: primaryDetail.rawTitle || primaryDetail.title,
    displayName: primaryDetail.title,
    profession: data.loadout.heroes[primary.hero].profession,
    level: primaryStats.level,
    rank: primaryStats.rank,
    grade: primary.selection.grade,
    ruleMode,
    effectiveSkillLevels: Object.fromEntries(
      primaryDetail.skills.map((sk) => [sk.id, resolveEffectiveSkillLevel(primary, primaryDetail, sk.id, true)])
    ),
    raw: primaryStats.raw,
    combatRaw: stripEquipmentAndSetNativeFromRaw(primaryStats),
    rows: primaryStats.rows,
    panel: summarizePanel(primaryStats),
    skills: primaryStats.skills,
    sets: primaryStats.sets,
    modules: primaryStats.modules,
    equipmentStats: primaryStats.equipmentStats,
    soul: primaryStats.soul,
    members,
    memberStats,
    availableBuffs,
    enabledSeries,
    buffSourceWhitelist,
    customBuffs,
  };
}

// ---------- Page.js Damage Formula (P) & Sequence Simulation (F) ----------

function matchesBuffId(buffIdList, buff) {
  return [buff.id, ...(buff.aliases || [])].some((id) => buffIdList.includes(id));
}

export function calcSinglePartDamage(part, attacker, allBuffs, sourceWhitelist, target) {
  const preventG1DoubleCount =
    part.castSourceVersion === '3217420' &&
    part.multiplierGrade !== undefined &&
    part.category === '星决技';

  const candidates = allBuffs
    .filter(
      (b) =>
        !(preventG1DoubleCount && /^support:19900[12]:grade:1:星决增伤:all$/.test(b.id)) &&
        (b.alwaysOn || matchesBuffId(part.buffs || [], b)) &&
        (b.sources || [b.source]).some((s) => sourceWhitelist.includes(s)) &&
        (b.scope !== 'self' || (!!b.owner && b.owner === attacker.heroId)) &&
        (!b.element || b.element === part.element) &&
        (!b.categories?.length || b.categories.includes(part.category)) &&
        (!b.requiresBroken || part.broken)
    )
    .map((b) => (part.buffStacks?.[b.id] === undefined ? b : { ...b, stacks: part.buffStacks[b.id] }));

  const deduped = new Map();
  for (const b of candidates) {
    const key = buffDedupKey(b);
    const prev = deduped.get(key);
    const prevVal = prev ? prev.value * Math.min(prev.stacks, prev.maxStacks ?? prev.stacks) : -Infinity;
    const curVal = b.value * Math.min(b.stacks, b.maxStacks ?? b.stacks);
    if (!prev || curVal > prevVal) deduped.set(key, b);
  }

  const activeBuffs = [...deduped.values()];
  const sumKind = (kind) =>
    activeBuffs
      .filter((b) => b.kind === kind && (!['statPercent', 'statFlat'].includes(kind) || b.basis === part.basis))
      .reduce((acc, b) => acc + b.value * Math.min(b.stacks, b.maxStacks ?? b.stacks), 0);

  const attrs = { ...attacker.raw };
  for (const b of activeBuffs) {
    if (b.kind === 'native') {
      const mul = Math.min(b.stacks, b.maxStacks ?? b.stacks);
      for (const [k, v] of Object.entries(b.nativeAttributes || {})) {
        attrs[k] = (attrs[k] || 0) + v * mul;
      }
    }
  }

  const basisAttrId = part.basis === 'DEF' ? '3' : part.basis === 'MAXHP' ? '5' : '1';
  const effectiveStat =
    Math.max(0, (attrs[basisAttrId] || 0) * (1 + (attrs['100' + basisAttrId] || 0) / 1e4) + (attrs['200' + basisAttrId] || 0)) *
      (1 + sumKind('statPercent') / 100) +
    sumKind('statFlat');

  const f32 = Math.fround;
  const fAdd = (x, y) => f32(f32(x) + f32(y));
  const fMul = (x, y) => f32(f32(x) * f32(y));
  const fDiv = (x, y) => f32(f32(x) / f32(y));

  const hits = Math.max(0, part.hits);
  const baseDamageTotal = f32(f32(effectiveStat) * fDiv(100 * Math.max(0, part.ratio), 1e4)) * hits;
  const critRateNormal = Math.min(1, Math.max(0, ((attrs['7'] || 0) / 100 + sumKind('critRate')) / 100));
  const critDmgNormal = Math.max(1, ((attrs['8'] || 15000) / 100 + sumKind('critDamage')) / 100);
  const defPen = Math.min(1, Math.max(0, (attrs['29'] || 0) / 1e4 + sumKind('penetration') / 100));
  const enemyDefAfter =
    Math.max(
      0,
      target.defense * Math.max(0, 1 - sumKind('defenseReduction') / 100) - (attrs['107'] || 0) - sumKind('flatPenetration')
    ) *
    (1 - defPen);
  const defConst = 500 + 5 * attacker.level;

  const factors = { 基础伤害: baseDamageTotal };
  if (part.type !== 'true') {
    factors['防御'] = fDiv(defConst, fAdd(defConst, enemyDefAfter));
    const elUp = fAdd(fDiv(attrs[ELEMENT_DMG_ATTR[part.element]] || 0, 1e4), fDiv(sumKind('element'), 100));
    const elRes = fAdd(fDiv(100 * target.elementResistance, 1e4), -fDiv(sumKind('elementVulnerability'), 100));
    factors['属性增伤'] = Math.max(0, fAdd(1, fMul(fAdd(elUp, -elRes), fDiv(part.elementCalFactor ?? 1e4, 1e4))));
    const genUp = fAdd(
      fDiv((attrs['21'] || 0) + (attrs[CATEGORY_DMG_ATTR[part.category]] || 0), 1e4),
      fDiv(sumKind('damage') + (part.type === 'overload' ? sumKind('overloadDamage') : 0), 100)
    );
    const genRes = fAdd(fDiv(100 * target.resistance, 1e4), -fDiv(sumKind('vulnerability'), 100));
    factors['通用增伤'] = Math.max(0, fAdd(1, fAdd(genUp, -genRes)));
    factors['属性克制'] = Math.max(0, 1 + 0.25 * (part.advantage || 0));
    factors['等级压制'] = target.suppression ? Math.pow(0.96, Math.max(0, target.level - attacker.level)) : 1;
  }

  if (part.type === 'overload') {
    const ovStat =
      fAdd(fMul(attrs['229'] || 0, 1 + (attrs['1229'] || 0) / 1e4), attrs['2229'] || 0) *
        (1 + sumKind('overloadPercent') / 100) +
      sumKind('overload');
    factors['超限强度'] = fAdd(1, fDiv(Math.max(0, ovStat), 40));
  } else {
    factors['破架势易伤'] = part.broken ? Math.max(0, 2 + sumKind('breakVulnerability') / 100) : 1;
    factors['部位'] = Math.max(0, part.part ?? 100) / 100;
  }

  if (part.type === 'normal') {
    factors['特殊乘区'] = activeBuffs
      .filter((b) => b.kind === 'independent')
      .reduce((acc, b) => acc * Math.max(0, 1 + (b.value * Math.min(b.stacks, b.maxStacks ?? b.stacks)) / 100), 1);
  }

  const critRate =
    part.type !== 'true' && part.canCrit
      ? part.type === 'overload'
        ? Math.min(1, Math.max(0, (attrs['231'] || 0) / 1e4 + sumKind('overloadCrit') / 100))
        : critRateNormal
      : 0;
  const critMult = part.type !== 'true' && part.canCrit ? (part.type === 'overload' ? 2 : critDmgNormal) : 1;

  const evalWithCrit = (cm) => {
    if (!hits) return 0;
    let dmg = f32(Math.max(1, f32(baseDamageTotal / hits)));
    const mul = (val) => {
      dmg = f32(dmg * f32(val));
    };
    if (part.type !== 'true') {
      for (const fk of ['防御', '属性增伤', '通用增伤']) mul(factors[fk]);
      mul(part.type === 'normal' ? factors['部位'] : factors['超限强度']);
      mul(cm);
      mul(factors['等级压制']);
      mul(factors['属性克制']);
      dmg = Math.max(1, dmg);
      if (part.type === 'normal') {
        mul(factors['特殊乘区']);
        mul(factors['破架势易伤']);
      }
    } else {
      mul(factors['部位']);
      mul(factors['破架势易伤']);
    }
    const fl = Math.floor(dmg);
    const frac = dmg - fl;
    return (frac > 0.5 || (frac === 0.5 && fl % 2 !== 0) ? fl + 1 : fl) * hits;
  };

  const normal = evalWithCrit(1);
  const critical = evalWithCrit(critMult);
  return {
    normal,
    critical,
    expected: normal * (1 - critRate) + critical * critRate,
    stat: effectiveStat,
    rate: critRate,
    crit: critMult,
    active: activeBuffs.length,
    factors,
    breakEfficiencyBonusPct: sumKind('native') && activeBuffs.filter((b) => b.effectLabel === '架势破坏效率').reduce((a, b) => a + b.value, 0),
  };
}

function normalizeMarks(marks = {}) {
  return Object.fromEntries(ELEMENTS.map((el) => [el, Math.min(5, Math.max(0, Math.floor(Number(marks[el]) || 0)))]));
}

function buildHeldMarkBuffs(marks) {
  return MARK_PASSIVE_RULES.filter(([el]) => (marks[el] || 0) > 0).map(([el, kind, val]) => ({
    id: `held:${el}:${kind}`,
    name: `${el}印记`,
    source: 'marks',
    scope: 'team',
    series: `mark:${el}`,
    seriesName: `${el}印记加成`,
    group: `held:${el}:${kind}`,
    kind,
    value: val,
    basis: 'ATK',
    description: MARK_DESCRIPTIONS[el],
    stacks: marks[el] || 0,
    maxStacks: 5,
  }));
}

export function simulateSequenceF(actions, attacker, baseBuffs, sourceWhitelist, target, enabledSeries, initialMarks = {}, computeImpacts = true, options = {}) {
  const nonAlwaysOnBuffs = baseBuffs.map((b) => ({ ...b, alwaysOn: false }));

  // Timeline & mark simulation
  let currentMarks = normalizeMarks(initialMarks);
  let time = 0;
  let onField;
  let prevAction;
  let burstBuffs = [];

  const timeline = actions.map((action) => {
    time += Math.max(0, action.delaySeconds || 0);
    burstBuffs = burstBuffs.filter((b) => b.expires > time);

    const warnings = [];
    let blocked = false;
    if (action.gradeRange && ((attacker.grade ?? 0) < action.gradeRange[0] || (attacker.grade ?? 0) > action.gradeRange[1])) {
      blocked = true;
      warnings.push('当前定弦改变了此技能的原生伤害轨道，请按当前定弦重新添加；本次不结算伤害或消耗印记。');
    }
    if (action.multiplierGrade !== undefined && (attacker.grade ?? 0) !== action.multiplierGrade && !blocked) {
      warnings.push(`此行动沿用添加时的定弦 ${action.multiplierGrade} 倍率。使用当前定弦请重新添加技能。`);
    }
    if (
      ['10300213', '10700112', '10800113', '10800501', '10900101'].includes(action.castSkillId || '') &&
      action.components?.some((c) => !c.sourceKey && (c.element === '无' || c.name?.includes('均分估算')))
    ) {
      blocked = true;
      warnings.push('此旧技能段缺少原生伤害叶属性关联，请按最新配置重新添加；不再按无属性或各半估算。');
    }

    if (action.trigger) {
      const entering = action.trigger === 'enter';
      if (onField === entering) {
        blocked = true;
        warnings.push(entering ? '角色已在场，本次重复入场不触发星携技。' : '角色已离场，本次重复离场不触发星携技。');
      } else {
        onField = entering;
      }
    } else if (onField === false) {
      blocked = true;
      warnings.push('角色当前离场，请先添加入场事件再施放技能。');
    } else {
      onField = true;
    }

    if (action.requiresXiaoyuFinisher) {
      const afterNormal =
        prevAction?.normalChain &&
        prevAction.normalChain.count === prevAction.normalChain.total &&
        !!prevAction.normalChain.bonded === !!action.xiaoyuBonded;
      const afterSkill =
        prevAction &&
        ['10101012', '10101013'].includes(prevAction.castSkillId || '') &&
        !!prevAction.xiaoyuBonded === !!action.xiaoyuBonded;
      if (!afterNormal && !afterSkill) {
        blocked = true;
        warnings.push(
          action.xiaoyuBonded
            ? '强化派生重击需要在结缘普攻第3段、星鸣技或星决技后施放。'
            : '派生重击需要在普攻第5段、星鸣技或星决技后施放。'
        );
      }
    }

    prevAction = blocked ? undefined : action;

    const beforeMarks = normalizeMarks((!blocked && action.marksBefore) || currentMarks);
    if (!blocked && (options.forceConsumeMarks || action.forceConsumeMarks) && action.consumeOptions?.length) {
      for (const opt of action.consumeOptions) {
        if ((beforeMarks[opt.element] || 0) < opt.max) {
          beforeMarks[opt.element] = Math.min(5, opt.max);
        }
      }
    }

    const workingMarks = { ...beforeMarks };
    const consumed = {};

    if (!blocked && action.consumeOptions?.length && action.type !== 'overload') {
      const chosenGroups = new Set();
      for (const opt of action.consumeOptions) {
        const el = opt.element;
        const avail = Math.min(opt.max, workingMarks[el] || 0);
        if (!avail || (opt.choice && chosenGroups.has(opt.choice))) continue;
        const amt = Math.min(avail, opt.max, workingMarks[el] || 0);
        if (amt < avail) warnings.push(`${el}印记不足或超出技能上限，只消耗${amt}枚`);
        if (amt > 0) {
          consumed[el] = amt;
          workingMarks[el] = (workingMarks[el] || 0) - amt;
          if (opt.choice) chosenGroups.add(opt.choice);
        }
      }
    }

    const marksDuringExtra = { ...workingMarks };
    for (const el of ELEMENTS) {
      workingMarks[el] = Math.min(5, (workingMarks[el] || 0) + (blocked ? 0 : action.markGains?.[el] || 0));
    }

    const markBuffs = [...buildHeldMarkBuffs(beforeMarks), ...burstBuffs.map((b) => b.buff)].map((b, idx) => ({
      ...b,
      id: `${action.id}:${b.id}:${idx}`,
    }));
    const extraMarkBuffs = [...buildHeldMarkBuffs(marksDuringExtra), ...burstBuffs.map((b) => b.buff)].map((b, idx) => ({
      ...b,
      id: `${action.id}:extra:${b.id}:${idx}`,
    }));

    const triggeredBurst = OVERLOAD_BURST_RULES.filter(([el]) => (consumed[el] || 0) > 0).map(([el, kind, val]) => ({
      id: `burst:${el}:${kind}`,
      name: `${el}超限后续增益`,
      source: 'marks',
      scope: ['水', '暗'].includes(el) ? 'enemy' : 'team',
      series: `mark:${el}`,
      seriesName: `${el}印记加成`,
      group: `burst:${el}:${kind}`,
      kind,
      value: val,
      basis: 'ATK',
      description: '超限命中后获得，持续15秒，同名不重复叠加。',
      stacks: consumed[el] || 0,
      maxStacks: 5,
    }));

    for (const tb of triggeredBurst) {
      if (['木', '雷'].some((el) => tb.group.startsWith(`burst:${el}:`))) {
        burstBuffs = burstBuffs.filter((b) => b.buff.group !== tb.group);
      } else {
        const prefix = tb.group;
        const existing = burstBuffs.filter((b) => b.buff.group.startsWith(`${prefix}:`));
        if (existing.length >= 5) {
          const oldest = existing[0];
          burstBuffs = burstBuffs.filter((b) => b !== oldest);
        }
        tb.group += `:${action.id}`;
      }
      burstBuffs.push({ buff: tb, expires: time + 15 });
    }

    currentMarks = normalizeMarks(workingMarks);

    const extraSubgroups = Object.entries(consumed)
      .flatMap(([el, cnt]) => ({
        ...action,
        id: `${action.id}:mark:${el}`,
        name: `${el}印记超限（消耗${cnt}枚）`,
        basis: 'ATK',
        type: 'overload',
        ratio: ['10800113', '10700313'].includes(action.castSkillId || '') ? 40 * Number(cnt) : 40,
        hits: ['10800113', '10700313'].includes(action.castSkillId || '') ? 1 : Number(cnt),
        category: '其他',
        element: el,
        canCrit: true,
        consumeMarks: false,
      }))
      .flatMap((ov) =>
        ov.element === '光'
          ? [ov, { ...ov, id: `${ov.id}:true`, name: `${ov.name} · 追加真实伤害`, type: 'true', ratio: 30, canCrit: false }]
          : [ov]
      );

    return {
      action,
      before: beforeMarks,
      after: currentMarks,
      consumed,
      warnings,
      extra: extraSubgroups,
      markBuffs,
      extraMarkBuffs,
      triggeredBurst,
      time,
      blocked,
      onField,
    };
  });

  nonAlwaysOnBuffs.push(
    ...timeline.flatMap((step) => [...step.markBuffs, ...step.extraMarkBuffs].map((b) => ({ ...b, alwaysOn: false })))
  );
  const fullWhitelist = [...sourceWhitelist, 'marks'];
  const baseComponentsPerStep = timeline.map((step) =>
    step.blocked
      ? []
      : step.action.components
      ? step.action.components.map((c, idx) => ({ ...step.action, ...c, id: `${step.action.id}:part:${idx}` }))
      : [step.action]
  );

  const expandWithSeries = (seriesList) => {
    const activeSeriesSet = new Set(seriesList);
    const activeBuffs = nonAlwaysOnBuffs.filter((b) => activeSeriesSet.has(b.series || b.group || b.id));
    const staticBuffIds = activeBuffs.filter((b) => !b.activation).map((b) => b.id);
    const triggeredBuffs = activeBuffs.filter((b) => b.activation && b.owner === attacker.heroId);
    const activeTimers = new Map();

    const fireEvent = (evName, tNow) => {
      for (const tb of triggeredBuffs) {
        if (tb.activation?.event === evName && tb.stacks > 0) {
          const prev = activeTimers.get(tb.id);
          const nextStacks = evName === 'consumeMark' && prev && prev.expires > tNow ? prev.stacks + 1 : 1;
          activeTimers.set(tb.id, {
            expires: tNow + tb.activation.seconds,
            stacks: Math.min(nextStacks, tb.stacks),
          });
        }
      }
    };

    return timeline.map((step, sIdx) => {
      if (!step.blocked && step.action.trigger === 'enter') fireEvent('enter', step.time);
      const baseComps = baseComponentsPerStep[sIdx];
      return [...baseComps, ...step.extra].flatMap((sub, subIdx) => {
        const isGenerated = subIdx >= baseComps.length;
        if (subIdx === baseComps.length && Object.values(step.consumed).some((v) => v > 0)) {
          fireEvent('consumeMark', step.time);
        }
        const mBuffs = isGenerated ? step.extraMarkBuffs : step.markBuffs;
        const buffStacks = {};
        for (const tb of triggeredBuffs) {
          const timer = activeTimers.get(tb.id);
          if (timer && timer.expires > step.time) buffStacks[tb.id] = timer.stacks;
        }
        const buffIds = [...staticBuffIds, ...Object.keys(buffStacks), ...mBuffs.map((b) => b.id)];
        const entry = { ...sub, buffs: buffIds, buffStacks, isGenerated };

        if (sub.type !== 'overload' || sub.hits <= 0) return [entry];

        fireEvent('afterOverload', step.time);
        const newAfterOverload = triggeredBuffs.filter(
          (tb) =>
            tb.activation?.event === 'afterOverload' &&
            (activeTimers.get(tb.id)?.expires ?? 0) > step.time &&
            buffStacks[tb.id] === undefined
        );
        if (sub.hits <= 1 || !newAfterOverload.length) return [entry];
        return [
          { ...entry, hits: 1, name: `${sub.name} · 首次命中` },
          {
            ...entry,
            id: `${sub.id}:after-first`,
            hits: sub.hits - 1,
            name: `${sub.name} · 后续命中`,
            buffs: [...buffIds, ...newAfterOverload.map((b) => b.id)],
          },
        ];
      });
    });
  };

  const subgroupsPerStep = expandWithSeries(enabledSeries);
  const allExpanded = subgroupsPerStep.flat();

  const rows = timeline.map((step, sIdx) => {
    const subs = subgroupsPerStep[sIdx];
    const parts = subs.map((sub) => calcSinglePartDamage(sub, attacker, nonAlwaysOnBuffs, fullWhitelist, target));
    const baseCount = subs.filter((s) => !s.isGenerated).length;
    return {
      ...step,
      baseCount,
      parts,
      subgroups: subs,
      normal: parts.reduce((a, p) => a + p.normal, 0),
      critical: parts.reduce((a, p) => a + p.critical, 0),
      expected: parts.reduce((a, p) => a + p.expected, 0),
      active: parts[0]?.active || 0,
      factors: parts[0]?.factors || {},
    };
  });

  const totals = rows.reduce(
    (acc, r) => ({
      normal: acc.normal + r.normal,
      critical: acc.critical + r.critical,
      expected: acc.expected + r.expected,
    }),
    { normal: 0, critical: 0, expected: 0 }
  );

  let seriesImpacts = [];
  if (computeImpacts) {
    const bySeries = new Map();
    for (const b of nonAlwaysOnBuffs) {
      const sKey = b.series || b.group || b.id;
      bySeries.set(sKey, [...(bySeries.get(sKey) || []), b]);
    }
    seriesImpacts = [...bySeries].map(([sKey, list]) => {
      const bSet = new Set(list);
      const selected = list.some((b) => b.alwaysOn || allExpanded.some((sub) => matchesBuffId(sub.buffs, b)));
      const without = allExpanded.reduce(
        (acc, sub) => acc + calcSinglePartDamage(sub, attacker, nonAlwaysOnBuffs.filter((b) => !bSet.has(b)), fullWhitelist, target).expected,
        0
      );
      const hasActivation = list.some((b) => b.activation);
      const withExpanded = !selected && hasActivation ? expandWithSeries([...enabledSeries, sKey]).flat() : allExpanded;
      const withBuff = withExpanded.reduce(
        (acc, sub) =>
          acc +
          calcSinglePartDamage(
            selected || hasActivation ? sub : { ...sub, buffs: [...sub.buffs, ...list.map((b) => b.id)] },
            attacker,
            nonAlwaysOnBuffs,
            fullWhitelist,
            target
          ).expected,
        0
      );
      const increase = withBuff - without;
      return {
        id: sKey,
        name: list[0].seriesName || list[0].name,
        buffIds: list.map((b) => b.id),
        selected,
        without,
        withBuff,
        increase,
        percent: without > 0 ? (increase / without) * 100 : null,
      };
    });
  }

  return { rows, totals, expanded: allExpanded, seriesImpacts };
}

// ---------- High-Level Public APIs ----------

export function createStandardEnemy(enemyConfig = {}) {
  const level = Math.max(1, Math.floor(enemyConfig.level ?? 100));
  const defaultDef = 500 + 5 * level;
  return {
    level,
    defense: enemyConfig.defense ?? defaultDef,
    elementResistance: enemyConfig.elementResistance ?? 0,
    resistance: enemyConfig.resistance ?? 0,
    suppression: enemyConfig.suppression ?? true,
  };
}

function mapActionTypeToCategory(actionType) {
  if (!actionType) return '其他';
  if (['普攻', '重击', '星鸣技', '星决技', '跃击', '星携技', '其他'].includes(actionType)) return actionType;
  if (actionType === '特殊重击' || actionType === '强化重击') return '重击';
  if (actionType === '强化普攻') return '普攻';
  if (actionType === '闪击' || actionType === '闪避反击' || actionType === '极限反击' || actionType === '星结合击' || actionType === '精准防御') {
    return '其他';
  }
  return '其他';
}

function normalizeMarkGainsInput(rawGains) {
  if (!rawGains || typeof rawGains !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(rawGains)) {
    const n = Number(v);
    if (ELEMENTS.includes(k) && Number.isFinite(n) && n > 0) {
      out[k] = n;
    }
  }
  return out;
}

function getActionDurationSeconds(rawAction) {
  if (rawAction.durationSeconds !== undefined) return Math.max(0, Number(rawAction.durationSeconds) || 0);
  if (Array.isArray(rawAction.timeRangeSec) && rawAction.timeRangeSec.length === 2) {
    return Math.max(0, (Number(rawAction.timeRangeSec[1]) || 0) - (Number(rawAction.timeRangeSec[0]) || 0));
  }
  return Math.max(0, Number(rawAction.delaySeconds) || 0);
}

function parseConsumeFromAction(action) {
  if (Array.isArray(action.consumeOptions)) return action.consumeOptions;
  const ovConsumed = action.overloadMarksConsumed;
  if (!ovConsumed) return undefined;
  if (Array.isArray(ovConsumed)) {
    return ovConsumed.map((x) => ({ element: x.element, max: Number(x.count ?? x.max ?? 1), choice: x.choice }));
  }
  if (typeof ovConsumed === 'object') {
    return Object.entries(ovConsumed)
      .filter(([, cnt]) => Number(cnt) > 0)
      .map(([el, cnt]) => ({ element: el, max: Number(cnt) }));
  }
  if (typeof ovConsumed === 'number' && ovConsumed > 0) {
    const el = action.overloadElement || action.element;
    if (el && el !== '无') return [{ element: el, max: ovConsumed }];
  }
  return undefined;
}

function buildActionForSequence(rawAction, idx, state) {
  const id = rawAction.id || `act:${idx}`;
  if (rawAction.trigger === 'enter' || rawAction.trigger === 'exit' || rawAction.actionType === 'enter' || rawAction.actionType === 'exit') {
    const trig = rawAction.trigger || rawAction.actionType;
    return {
      id,
      name: rawAction.name || rawAction.segmentLabel || (trig === 'enter' ? '角色入场' : '角色离场'),
      trigger: trig,
      delaySeconds: rawAction.delaySeconds ?? 0,
      components: rawAction.components,
      castSkillId: rawAction.castSkillId || rawAction.skillId,
      castSourceVersion: rawAction.castSourceVersion || rawAction.sourceVersion,
      multiplierGrade: rawAction.multiplierGrade,
      gradeRange: rawAction.gradeRange,
      normalChain: rawAction.normalChain,
      requiresXiaoyuFinisher: rawAction.requiresXiaoyuFinisher,
      xiaoyuBonded: rawAction.xiaoyuBonded,
      markGains: rawAction.markGains || {},
      consumeOptions: parseConsumeFromAction(rawAction) || [],
      marksBefore: rawAction.marksBefore,
      forceConsumeMarks: rawAction.forceConsumeMarks,
      basis: rawAction.basis || 'ATK',
      ratio: rawAction.ratio ?? rawAction.baseMultiplierPct ?? 0,
      hits: rawAction.hits ?? 0,
      type: rawAction.type || 'normal',
      element: rawAction.element || '无',
      category: mapActionTypeToCategory(rawAction.category || rawAction.actionType),
      canCrit: rawAction.canCrit ?? true,
      broken: rawAction.broken ?? false,
      part: rawAction.part ?? 100,
      advantage: rawAction.advantage ?? 0,
      buffs: rawAction.buffs || [],
      isPendingTrack: !!rawAction.isPendingTrack,
      skillId: rawAction.skillId || rawAction.castSkillId || null,
      actionType: rawAction.actionType || rawAction.category || trig,
      durationSeconds: rawAction.durationSeconds ?? rawAction.delaySeconds ?? 0,
    };
  }

  const components = rawAction.components
    ? rawAction.components.map((c) => ({
        ...c,
        broken: c.broken ?? rawAction.broken ?? false,
        part: c.part ?? rawAction.part ?? 100,
        advantage: c.advantage ?? rawAction.advantage ?? 0,
      }))
    : undefined;

  const first = components?.[0];
  const rawHits = rawAction.hits ?? first?.hits ?? (rawAction.baseMultiplierPct === 0 ? 0 : 1);
  const resolvedHits = rawAction.components === undefined && rawAction.ratio === undefined && rawAction.baseMultiplierPct > 0 && rawHits === 0 ? 1 : Math.max(0, rawHits);
  const resolvedRatio =
    rawAction.ratio !== undefined
      ? rawAction.ratio
      : rawAction.baseMultiplierPct !== undefined && rawAction.components === undefined
        ? resolvedHits > 0
          ? rawAction.baseMultiplierPct / resolvedHits
          : 0
        : first?.ratio ?? 0;
  const resolvedBreakPercent =
    rawAction.breakPercent !== undefined
      ? rawAction.breakPercent
      : rawAction.breakMultiplierPct !== undefined
        ? resolvedHits > 0
          ? rawAction.breakMultiplierPct / resolvedHits
          : 0
        : null;
  const resolvedMarkGains = rawAction.markGains !== undefined ? rawAction.markGains : normalizeMarkGainsInput(rawAction.marksGenerated);
  const resolvedDur = getActionDurationSeconds(rawAction);

  return {
    id,
    name: rawAction.name || rawAction.segmentLabel || rawAction.label || `行动${idx + 1}`,
    skillId: rawAction.skillId || rawAction.castSkillId || null,
    actionType: rawAction.actionType || rawAction.category || first?.category || '其他',
    isPendingTrack: !!rawAction.isPendingTrack,
    durationSeconds: resolvedDur,
    delaySeconds: rawAction.delaySeconds ?? 0,
    components,
    castSkillId: rawAction.castSkillId || rawAction.skillId,
    castSourceVersion: rawAction.castSourceVersion || rawAction.sourceVersion,
    multiplierGrade: rawAction.multiplierGrade,
    gradeRange: rawAction.gradeRange,
    normalChain: rawAction.normalChain,
    requiresXiaoyuFinisher: rawAction.requiresXiaoyuFinisher,
    xiaoyuBonded: rawAction.xiaoyuBonded,
    markGains: resolvedMarkGains,
    consumeOptions: parseConsumeFromAction(rawAction) || [],
    marksBefore: rawAction.marksBefore,
    forceConsumeMarks: rawAction.forceConsumeMarks,
    basis: rawAction.basis || first?.basis || 'ATK',
    ratio: resolvedRatio,
    hits: resolvedHits,
    type: rawAction.type || first?.type || 'normal',
    element: rawAction.element || first?.element || '无',
    category: mapActionTypeToCategory(rawAction.category || rawAction.actionType || first?.category),
    canCrit: rawAction.canCrit ?? first?.canCrit ?? ((rawAction.type || first?.type) !== 'true'),
    broken: rawAction.broken ?? false,
    part: rawAction.part ?? 100,
    advantage: rawAction.advantage ?? 0,
    elementCalFactor: rawAction.elementCalFactor ?? first?.elementCalFactor,
    buffs: rawAction.buffs || [],
    breakPercent: resolvedBreakPercent,
  };
}

function calcBreakValueFromComponents(components, panel, activeEnemyBreakEffPct = 0) {
  if (!components?.length) return { breakPercent: null, breakValue: null };
  const allHave = components.every((c) => Number.isFinite(c.breakPercent));
  if (!allHave) return { breakPercent: null, breakValue: null };
  const breakPercent = components.reduce((acc, c) => acc + c.breakPercent * Math.max(0, c.hits), 0);
  const eff = 1 + ((panel.breakEfficiencyPct || 0) + activeEnemyBreakEffPct) / 100;
  const breakValue = (panel.breakValue || 0) * (breakPercent / 100) * eff;
  return { breakPercent, breakValue };
}

/**
 * Calculate single cast or custom component damage + overload + break value.
 */
export function calcCastDamage(state, castConfig, options = {}) {
  const target = createStandardEnemy(options.enemyConfig || options.target);
  const enabledSeries = options.enabledSeries || state.enabledSeries;

  const hasExplicitMarks = options.initialMarks !== undefined || castConfig.marksBefore !== undefined;
  const consumeOptions = parseConsumeFromAction(castConfig);
  const seededMarks =
    !hasExplicitMarks && !options.strictMarks && consumeOptions?.length
      ? Object.fromEntries(consumeOptions.map((c) => [c.element, Math.min(5, c.max)]))
      : options.initialMarks || {};

  const action = buildActionForSequence(
    {
      ...castConfig,
      broken: options.broken ?? castConfig.broken ?? false,
      part: options.part ?? castConfig.part ?? 100,
      advantage: options.advantage ?? castConfig.advantage ?? 0,
      consumeOptions,
    },
    0,
    state
  );

  const sim = simulateSequenceF(
    [action],
    { raw: state.combatRaw, level: state.level, heroId: state.heroId, grade: state.grade },
    state.availableBuffs,
    state.buffSourceWhitelist,
    target,
    enabledSeries,
    seededMarks,
    false
  );

  const row = sim.rows[0];
  let baseExpected = 0;
  let overloadExpected = 0;
  let trueExpected = 0;
  for (let i = 0; i < row.subgroups.length; i++) {
    const sub = row.subgroups[i];
    const part = row.parts[i];
    if (!sub.isGenerated) baseExpected += part.expected;
    if (sub.type === 'overload') overloadExpected += part.expected;
    if (sub.type === 'true') trueExpected += part.expected;
  }

  const compsForBreak = action.components || [{ breakPercent: action.breakPercent, hits: action.hits }];
  const enemyBreakEffPct = state.availableBuffs
    .filter((b) => enabledSeries.includes(b.series || b.group || b.id) && b.effectLabel === '架势破坏效率')
    .reduce((acc, b) => acc + b.value * Math.min(b.stacks, b.maxStacks ?? b.stacks), 0);
  const brk = calcBreakValueFromComponents(compsForBreak, state.panel, enemyBreakEffPct);

  return {
    name: action.name,
    normal: row.normal,
    critical: row.critical,
    expected: row.expected,
    baseExpected,
    overloadExpected,
    trueExpected,
    consumed: row.consumed,
    beforeMarks: row.before,
    afterMarks: row.after,
    warnings: row.warnings,
    blocked: row.blocked,
    parts: row.parts,
    subgroups: row.subgroups,
    factors: row.factors,
    breakPercent: brk.breakPercent,
    breakValue: brk.breakValue,
  };
}

/**
 * Calculate full rotation damage, per-step breakdown, DPS, and overload mark gains.
 */
export function calcRotationDamage(data, rotationConfig) {
  const heroId = String(rotationConfig.heroId);
  const loadoutCfg = rotationConfig.loadoutConfig || {};

  // Parse teamBuffs: supports teammate objects, custom buff objects, or buff series IDs
  const extraMembers = [];
  const extraCustomBuffs = [...(rotationConfig.customBuffs || [])];
  const extraBuffIds = [...(rotationConfig.activeBuffIds || [])];
  for (const tb of rotationConfig.teamBuffs || []) {
    if (typeof tb === 'string') {
      extraBuffIds.push(tb);
    } else if (tb && typeof tb === 'object') {
      if (tb.heroId || tb.hero) extraMembers.push(tb);
      else if (tb.kind !== undefined && tb.value !== undefined) extraCustomBuffs.push(tb);
    }
  }

  const state = buildCharacterState(data, {
    heroId,
    ...loadoutCfg,
    teamMembers: [...(rotationConfig.teamMembers || loadoutCfg.teamMembers || []), ...extraMembers],
    customBuffs: [...(loadoutCfg.customBuffs || []), ...extraCustomBuffs],
    activeBuffIds: rotationConfig.activeBuffIds ? extraBuffIds : loadoutCfg.activeBuffIds,
    disabledSeries: rotationConfig.disabledSeries ?? loadoutCfg.disabledSeries,
    optedInSeries: rotationConfig.optedInSeries ?? loadoutCfg.optedInSeries,
    ruleMode: rotationConfig.ruleMode ?? loadoutCfg.ruleMode ?? 'wiki',
  });

  const target = createStandardEnemy(rotationConfig.enemyConfig || rotationConfig.target);

  // Expand actions by repeat & convert durationSeconds -> inter-action delay when delaySeconds omitted
  const expandedInputs = [];
  let pendingStepDuration = 0;
  let elapsedDuration = 0;
  for (const rawAct of rotationConfig.actions || []) {
    const rep = Math.max(1, Math.floor(rawAct.repeat ?? 1));
    for (let r = 0; r < rep; r++) {
      const hasDelay = rawAct.delaySeconds !== undefined;
      const delay = hasDelay ? rawAct.delaySeconds : pendingStepDuration;
      const hasExplicitDur = rawAct.durationSeconds !== undefined || (Array.isArray(rawAct.timeRangeSec) && rawAct.timeRangeSec.length === 2);
      const dur = getActionDurationSeconds(rawAct);
      elapsedDuration += hasExplicitDur ? dur : Math.max(0, rawAct.delaySeconds ?? 0);
      pendingStepDuration = hasDelay ? 0 : dur;
      expandedInputs.push({
        ...rawAct,
        id: `${rawAct.id || rawAct.skillId || 'step'}:${expandedInputs.length}`,
        delaySeconds: delay,
        xiaoyuBonded: rawAct.xiaoyuBonded ?? (heroId === '101010' ? rotationConfig.xiaoyuBonded : undefined),
      });
    }
  }

  const seqActions = expandedInputs.map((act, idx) => buildActionForSequence(act, idx, state));
  const sim = simulateSequenceF(
    seqActions,
    { raw: state.combatRaw, level: state.level, heroId: state.heroId, grade: state.grade },
    state.availableBuffs,
    state.buffSourceWhitelist,
    target,
    state.enabledSeries,
    rotationConfig.initialMarks || {},
    rotationConfig.computeImpacts ?? true,
    { forceConsumeMarks: !!rotationConfig.forceConsumeMarks }
  );

  const enemyBreakEffPct = state.availableBuffs
    .filter((b) => state.enabledSeries.includes(b.series || b.group || b.id) && b.effectLabel === '架势破坏效率')
    .reduce((acc, b) => acc + b.value * Math.min(b.stacks, b.maxStacks ?? b.stacks), 0);

  let totalBase = 0;
  let totalOverload = 0;
  let totalTrue = 0;
  let totalBreak = 0;
  let hasAnyBreak = false;
  const totalConsumedMarksByElement = {};
  const burstBuffsTriggered = [];

  const rows = sim.rows.map((r, idx) => {
    let baseExpected = 0;
    let overloadExpected = 0;
    let trueExpected = 0;
    for (let i = 0; i < r.subgroups.length; i++) {
      const sub = r.subgroups[i];
      const part = r.parts[i];
      if (!sub.isGenerated) baseExpected += part.expected;
      if (sub.type === 'overload') overloadExpected += part.expected;
      if (sub.type === 'true') trueExpected += part.expected;
    }
    totalBase += baseExpected;
    totalOverload += overloadExpected;
    totalTrue += trueExpected;

    for (const [el, cnt] of Object.entries(r.consumed || {})) {
      totalConsumedMarksByElement[el] = (totalConsumedMarksByElement[el] || 0) + cnt;
    }
    for (const tb of r.triggeredBurst || []) {
      burstBuffsTriggered.push({ stepIndex: idx, time: r.time, name: tb.name, kind: tb.kind, value: tb.value, stacks: tb.stacks });
    }

    const compsForBreak = r.action.components || [{ breakPercent: r.action.breakPercent, hits: r.action.hits }];
    const brk = calcBreakValueFromComponents(compsForBreak, state.panel, enemyBreakEffPct);
    if (brk.breakValue !== null) {
      hasAnyBreak = true;
      totalBreak += brk.breakValue;
    }

    return {
      stepIndex: idx,
      id: r.action.id,
      skillId: r.action.skillId,
      name: r.action.name,
      actionType: r.action.actionType,
      isPendingTrack: r.action.isPendingTrack,
      time: r.time,
      blocked: r.blocked,
      warnings: r.warnings,
      beforeMarks: r.before,
      afterMarks: r.after,
      consumedMarks: r.consumed,
      normal: r.normal,
      critical: r.critical,
      expected: r.expected,
      baseExpected,
      overloadExpected,
      trueExpected,
      breakPercent: brk.breakPercent,
      breakValue: brk.breakValue,
      parts: r.parts,
      subgroups: r.subgroups,
      factors: r.factors,
    };
  });

  const durationSeconds =
    rotationConfig.totalDurationSeconds ??
    rotationConfig.durationSeconds ??
    rotationConfig.cycleDurationSec ??
    (elapsedDuration > 0 ? elapsedDuration : null);
  const dps = durationSeconds && durationSeconds > 0 ? sim.totals.expected / durationSeconds : null;

  return {
    heroId,
    heroName: state.name,
    ruleMode: state.ruleMode,
    state,
    enemy: target,
    rows,
    totals: {
      normal: sim.totals.normal,
      critical: sim.totals.critical,
      expected: sim.totals.expected,
      baseExpected: totalBase,
      overloadExpected: totalOverload,
      trueExpected: totalTrue,
      breakValue: hasAnyBreak ? totalBreak : null,
      overloadDamageSharePct:
        sim.totals.expected > 0 ? ((totalOverload + totalTrue) / sim.totals.expected) * 100 : 0,
    },
    durationSeconds,
    dps,
    overloadSummary: {
      totalConsumedMarksByElement,
      totalOverloadExpected: totalOverload,
      totalTrueExpected: totalTrue,
      burstBuffsTriggered,
    },
    seriesImpacts: sim.seriesImpacts,
    pendingTracks: rows.filter((r) => r.isPendingTrack).map((r) => ({ stepIndex: r.stepIndex, skillId: r.skillId, name: r.name })),
  };
}
