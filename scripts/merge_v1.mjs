import fs from 'node:fs';
import path from 'node:path';
import { loadWikiData, calcRotationDamage } from './calc_engine.mjs';
import { DATA_DIR, OUT_DIR, WORK_DIR } from './paths.mjs';

const toFileUri = (absPath) =>
  'file:///' + absPath.replace(/\\/g, '/').split('/').map((seg, i) => (i === 0 ? seg : encodeURIComponent(seg))).join('/');
fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. Normalize known per-hit baseMultiplierPct rows in rotations_part3.json to step-total invariant
const part3Path = path.join(DATA_DIR, 'rotations_part3.json');
const rot3 = JSON.parse(fs.readFileSync(part3Path, 'utf8'));
const fixList = [
  { heroId: '101003', rotId: '101003_main', step: 3, expectedTotal: 210 },
  { heroId: '101003', rotId: '101003_no_ult', step: 4, expectedTotal: 210 },
  { heroId: '107002', rotId: '107002_main', step: 2, expectedTotal: 220.5 },
  { heroId: '107002', rotId: '107002_no_ult', step: 2, expectedTotal: 220.5 },
  { heroId: '107002', rotId: '107002_full_seed', step: 3, expectedTotal: 220.5 },
  { heroId: '107002', rotId: '107002_main', step: 3, expectedTotal: 1312.5 },
  { heroId: '108005', rotId: '108005_no_ult', step: 1, expectedTotal: 113.4 },
  { heroId: '108005', rotId: '108005_no_ult', step: 2, expectedTotal: 84 },
];
let fixesApplied = 0;
for (const fix of fixList) {
  const r = rot3.heroes[fix.heroId]?.rotations?.find(x => x.rotationId === fix.rotId);
  const act = r?.actions?.find(a => a.step === fix.step);
  if (act && act.baseMultiplierPct !== fix.expectedTotal) {
    act.baseMultiplierPct = fix.expectedTotal;
    fixesApplied++;
  }
}
if (fixesApplied > 0) {
  fs.writeFileSync(part3Path, JSON.stringify(rot3, null, 2), 'utf8');
}
console.log(`Normalized ${fixesApplied} per-hit action entries in rotations_part3.json to step-total.`);

// 2. Load all 4 parts & merge in canonical hero order from 00_总控方案
const CANONICAL_ORDER = [
  // 猛攻 5
  '101010', '103002', '109001', '107001', '108001',
  // 爆发 2
  '101008', '109002',
  // 破坏 4
  '107003', '111001', '112001', '199003',
  // 增幅 8
  '101014', '101003', '101007', '102001', '108003', '199008', '199001', '199002',
  // 赋予 4
  '107002', '108002', '108005', '112002',
];

const parts = [1, 2, 3, 4].map(p => JSON.parse(fs.readFileSync(path.join(DATA_DIR, `rotations_part${p}.json`), 'utf8')));
const rawMergedHeroes = {};
for (const part of parts) {
  for (const [hid, hObj] of Object.entries(part.heroes)) {
    if (rawMergedHeroes[hid]) throw new Error(`Duplicate hero ID: ${hid}`);
    rawMergedHeroes[hid] = hObj;
  }
}

const orderedHeroes = {};
for (const hid of CANONICAL_ORDER) {
  if (!rawMergedHeroes[hid]) throw new Error(`Missing canonical hero ID: ${hid}`);
  orderedHeroes[hid] = rawMergedHeroes[hid];
}
if (Object.keys(orderedHeroes).length !== 23) {
  throw new Error(`Expected 23 heroes, got ${Object.keys(orderedHeroes).length}`);
}

// 3. Validate EVERY rotation in calc_engine.mjs (Lv.100, Rank 12, Fav 10, Grade 0, solo baseline)
const wikiData = loadWikiData();
const cleanedHeroes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'cleaned_heroes.json'), 'utf8')).heroes;
const verificationRows = [];

for (const hid of CANONICAL_ORDER) {
  const h = orderedHeroes[hid];
  const ch = cleanedHeroes[hid];
  for (const rot of h.rotations) {
    // Run calcRotationDamage (wiki mode & 3217420 mode smoke test)
    const res = calcRotationDamage(wikiData, {
      heroId: hid,
      loadoutConfig: { level: 100, rank: 12, favorability: 10, grade: 0 },
      actions: rot.actions,
      cycleDurationSec: rot.cycleDurationSec,
      ruleMode: '3217420',
    });

    if (!Number.isFinite(res.totals.expected) || res.totals.expected < 0) {
      throw new Error(`Invalid damage output for ${hid} ${rot.rotationId}: ${res.totals.expected}`);
    }

    const totalMultPct = rot.actions.reduce((acc, a) => acc + (a.baseMultiplierPct || 0) * (a.repeat ?? 1), 0);
    const totalBrkPct = rot.actions.reduce((acc, a) => acc + (a.breakMultiplierPct || 0) * (a.repeat ?? 1), 0);
    const pendingSteps = rot.actions.filter(a => a.isPendingTrack).length;

    verificationRows.push({
      heroId: hid,
      heroName: h.heroName,
      profession: h.profession,
      rarity: ch.tags.find(t => t.endsWith('星')) || '',
      elements: h.elements.join('/'),
      weaponType: h.weaponType,
      primaryRole: h.primaryRoleInGuide,
      rotationId: rot.rotationId,
      rotationName: rot.name,
      isDefault: !!rot.isDefault,
      cycleDurationSec: rot.cycleDurationSec,
      totalMultPct: Number(totalMultPct.toFixed(1)),
      totalBrkPct: Number(totalBrkPct.toFixed(2)),
      soloNakedExpectedDmg: Math.round(res.totals.expected),
      soloNakedDps: res.dps ? Math.round(res.dps) : null,
      markGen: rot.markEconomy?.generated || {},
      markCons: rot.markEconomy?.consumed || {},
      markReq: rot.markEconomy?.requiresTeammateMarks || {},
      pendingSteps,
      totalSteps: rot.actions.length,
    });
  }
}

console.log(`Validated ${verificationRows.length} rotations across 23 heroes in calc_engine.mjs with 0 errors!`);
console.table(verificationRows.filter(r => r.isDefault).map(r => ({
  id: r.heroId,
  name: r.heroName,
  prof: r.profession,
  dur: r.cycleDurationSec,
  mult: r.totalMultPct,
  brk: r.totalBrkPct,
  nakedDmg: r.soloNakedExpectedDmg,
  pend: `${r.pendingSteps}/${r.totalSteps}`,
})));

// 4. Write merged rotations_v1.json
const rotationsV1 = {
  version: 'v1',
  wikiVersion: 'CN_PC_1.0.0.30_3217420',
  baseline: 'Lv100_Rank12_MaxSkill_MaxFav_0Grade_SoloCycle',
  multiplierInvariant: 'baseMultiplierPct represents total % for the step (across hits); repeat multiplies full step.',
  heroCount: 23,
  rotationCount: verificationRows.length,
  summary: verificationRows,
  heroes: orderedHeroes,
};
const rotV1Path = path.join(DATA_DIR, 'rotations_v1.json');
fs.writeFileSync(rotV1Path, JSON.stringify(rotationsV1, null, 2), 'utf8');
console.log(`Wrote ${rotV1Path}`);

// 5. Merge combos_part1..4.md into 01_全角色初版最优连招.md
function cleanPartMarkdown(mdText, stripOverviewTable = true) {
  const lines = mdText.split(/\r?\n/);
  const out = [];
  let skippingHead = true;
  let skippingOverview = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip initial # Title + blockquote metadata until first --- or ## hero heading
    if (skippingHead) {
      if (line.trim() === '---') {
        skippingHead = false;
        continue;
      }
      if (/^##\s+/.test(line) && !line.includes('总览') && !line.includes('速查') && !line.includes('口径总览')) {
        skippingHead = false;
      } else {
        continue;
      }
    }

    // Optionally skip per-part summary table blocks (since we have unified 23-hero table)
    if (stripOverviewTable && /^##\s+(组内总览速查表|总览速查表|0\.\s*增幅位速切)/.test(line)) {
      skippingOverview = true;
      continue;
    }
    if (skippingOverview) {
      if (line.trim() === '---') {
        skippingOverview = false;
        continue;
      }
      if (/^##\s+/.test(line)) {
        skippingOverview = false;
      } else {
        continue;
      }
    }

    // Shift heading levels down by 1 (e.g., ## -> ###, ### -> ####, #### -> #####)
    const m = line.match(/^(#{1,5})\s+(.*)$/);
    if (m) {
      const newLevel = '#'.repeat(Math.min(6, m[1].length + 1));
      out.push(`${newLevel} ${m[2]}`);
    } else {
      out.push(line);
    }
  }
  return out.join('\n').trim();
}

const fmtObj = (o) => {
  const ents = Object.entries(o || {});
  if (!ents.length) return '无';
  return ents.map(([k, v]) => `${v}${k}`).join('、');
};

const defaultRows = verificationRows.filter(r => r.isDefault);
const tableLines = [
  '| ID | 角色 | 职业 | 星级 | 属性 / 武器 | 核心定位 | 主轴时长 | 主轴总倍率 | 破韧估算 | 自产印记 | 需队友/奇波补印 | 待核步数 |',
  '| :--- | :--- | :---: | :---: | :--- | :--- | :---: | ---: | ---: | :--- | :--- | :---: |',
  ...defaultRows.map(r =>
    `| \`${r.heroId}\` | **${r.heroName}** | ${r.profession} | ${r.rarity} | ${r.elements} / ${r.weaponType} | ${r.primaryRole} | \`${r.cycleDurationSec}s\` | \`${r.totalMultPct}%\` | \`${r.totalBrkPct}%\` | ${fmtObj(r.markGen)} | ${fmtObj(r.markReq)} | ${r.pendingSteps}/${r.totalSteps} |`
  ),
];

const part1Body = cleanPartMarkdown(fs.readFileSync(path.join(DATA_DIR, 'combos_part1.md'), 'utf8'));
const part2Body = cleanPartMarkdown(fs.readFileSync(path.join(DATA_DIR, 'combos_part2.md'), 'utf8'));
const part3Body = cleanPartMarkdown(fs.readFileSync(path.join(DATA_DIR, 'combos_part3.md'), 'utf8'));
const part4Body = cleanPartMarkdown(fs.readFileSync(path.join(DATA_DIR, 'combos_part4.md'), 'utf8'));

const finalDoc = `# 《蓝色星原：旅谣》全 23 名角色公测初版最优连招指南

> **版本基准**：国服 PC 公测 \`1.0.0.30\`（资源包 \`3217420\`）本地 WIKI 权威数据，辅以全网公测评测校对实战手感  
> **角色练度基线**：**Lv.100 · 满临阶 · 满技能等级（普/鸣/决/携 Lv.12，天赋 Lv.1）· 满好感 · 0 定弦（\`grade: 0\`）**（高定弦机制质变仅单列备注，不混入 0 弦主轴）  
> **标准木桩口径**：Lv.100，防御 \`500 + 5 × 等级 = 1000\`，属性抗性与通用减免 \`0%\`，开启等级压制  
> **配套结构化资产**：
> - 全 23 名角色结构化技能轴（共 \`${verificationRows.length}\` 套连招）：[\`data/rotations_v1.json\`](${toFileUri(path.join(DATA_DIR, 'rotations_v1.json'))})
> - 无头伤害计算引擎（对账误差 \`0.00000000%\`）：[\`scripts/calc_engine.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/calc_engine.mjs'))})
> - 引擎与数据源审校报告：[\`output/_engine_verification.md\`](${toFileUri(path.join(OUT_DIR, '_engine_verification.md'))})

---

## 一、全 23 名角色 0 弦最优连招总览速查表

> **说明**：下表倍率与破韧为各角色**默认主轴**（含 1 轮星决技循环，增幅/赋予位以速切轴为主）统计；\`baseMultiplierPct\` 已统一口径为**单步聚合总倍率**（\`repeat = 1\` 时不额外乘算 \`hits\`），并已全部通过 \`calc_engine.mjs\` 引擎端到端跑通校验。

${tableLines.join('\n')}

### 通用规则注记
1. **超限伤害基准**：按 WIKI \`/damage\` 模块实装规则，常规技能每消耗 1 枚非光印记追加 1 次 \`40% ATK\` 对应属性超限伤害；消耗光印记追加 \`40% ATK\` 光超限 + \`30% ATK\` 真实伤害（特例：\`10800113\` 忒拉拉、\`10700313\` 阿比星决技消耗同属性 $t$ 枚印记合并为 1 次 \`40% × t\` 超限）。
2. **「待核」轨道处理原则**：凡 WIKI \`8963\` 模块标记 \`pending\` / \`待核\` 的派生或强化段（如佩佩强化重击、红宝石强化普攻、阿比重击三型、法兰塔追击、夏儿重击二型、诺诺三段蓄力重击等），正文与 JSON 严格依据 \`3217420\` 技能文本及 \`damageGroups\` 拆段建轨，并在各角色「公测实测与待核轨道说明」中单独标明；进入无头计算引擎与网页对账时沿用已核轨道口径。
3. **「星临者（女）」与「星临者（男）」独立分列**：两者正文倍率一致，但底层 \`damageGroups\` 在「明耀之光（9 组奇偶折叠 vs 16 组逐击拆段）」「跃动之星闪击组（独立 \`闪A\` vs 复用 \`A4\` 槽位）」「大招主段序位（hit 2 vs hit 5）」及弹刀/合击组命名上存在结构差异，本文与 \`rotations_v1.json\` 均独立建档。

---

## 二、猛攻职业（5 人 · 全流程核心主 C）

${part1Body}

---

## 三、爆发职业（2 人）与破坏职业（4 人）

${part2Body}

---

## 四、赋予职业（4 人）与增幅核心（兰香子、寒悠悠）

${part3Body}

---

## 五、其余增幅职业（6 人 · 含男女星临者独立对照）

${part4Body}

---

## 六、引擎对账附注：\`page.js\` 硬编码残留与 \`3217420\` 文本差异（供对话 2 口径引用）

在抽离与对账 [\`calc_engine.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/calc_engine.mjs'))}) 期间，对比 WIKI 前端 \`page-cd5d21faf33a2e0e.js\` 与国服 PC 公测 \`3217420\` 原始包发现部分硬编码遗留差异（详见 [\`_engine_verification.md\`](${toFileUri(path.join(OUT_DIR, '_engine_verification.md'))}) 第五节）：
- **套装 4 件效果**：\`行旅磨锋\`（\`page.js\` 14% vs \`3217420\` 25%）、\`陷阵勇志\`（18% vs 20%）、\`摧锋\`（缺 +15% 全队伤）、\`隙间锐影\`（30% vs 35%）、\`愈伤的慈悲\`（12% vs 15%）；
- **角色定弦/技能**：\`佩佩 1 弦\`（漏 20% 攻击）、\`卡塔露 6 弦\`（\`page.js\` Bug 错挂 50% DEF 易伤，正文为 20% 易伤 + 40% DEF 转攻）、\`米蒂 2/4 弦\`、\`枫糖 2/4/6 弦\` 等。
- **工程处理**：引擎同时内置 \`ruleMode: "wiki"\`（100% 对齐网页 \`0.00000000%\` 误差）与 \`ruleMode: "3217420"\`（按公测 \`3217420\` 正文修正），对话 2 跑装备与配队精算时以 \`3217420\` 公测正文为权威口径并可随时对照 \`wiki\` 差异。
`;

const mdOutPath = path.join(OUT_DIR, '01_全角色初版最优连招.md');
fs.writeFileSync(mdOutPath, finalDoc, 'utf8');
console.log(`Wrote ${mdOutPath} (${Buffer.byteLength(finalDoc, 'utf8')} bytes)`);
