import fs from 'node:fs';
import path from 'node:path';
import { WORK_DIR, OUT_DIR } from './paths.mjs';

const toFileUri = (absPath) =>
  'file:///' + absPath.replace(/\\/g, '/').split('/').map((seg, i) => (i === 0 ? seg : encodeURIComponent(seg))).join('/');
const p1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/stage3_part1_menggong.json'), 'utf8'));
const p2 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/stage3_part2_baofa.json'), 'utf8'));
const md1 = fs.readFileSync(path.join(WORK_DIR, 'data/stage3_part1_menggong.md'), 'utf8');
const md2 = fs.readFileSync(path.join(WORK_DIR, 'data/stage3_part2_baofa.md'), 'utf8');

const rotV1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const teamsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/teams_best.json'), 'utf8'));
const rotCand = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rot_v2_candidates.json'), 'utf8'));

const MAIN_7_ORDER = ['101010', '103002', '109001', '107001', '108001', '101008', '109002'];

// Build exact executable action arrays for Baofa (101008 & 109002)
const peiV1Actions = rotV1.heroes['101008'].rotations[0].actions;
const peiV2Actions142 = [
  ...peiV1Actions,
  { step: 8, timeRangeSec: [10.0, 12.5], actionType: '强化重击', skillId: '10100801', segmentLabel: '第2轮强化重击1~4段·地段（1838%地）', baseMultiplierPct: 1838, element: '地', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  { step: 9, timeRangeSec: [12.5, 14.2], actionType: '强化重击', skillId: '10100801', segmentLabel: '第2轮强化重击1~4段·光段（1197%光）', baseMultiplierPct: 1197, element: '光', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
];
const peiV2Actions198 = [
  ...peiV2Actions142,
  { step: 10, timeRangeSec: [14.2, 14.9], actionType: '星鸣技', skillId: '10100812', segmentLabel: '星鸣技②·地段（CD12s转好）', baseMultiplierPct: 378, element: '地', hits: 5, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '地': 1 } },
  { step: 11, timeRangeSec: [14.9, 15.6], actionType: '星鸣技', skillId: '10100812', segmentLabel: '星鸣技②·光段', baseMultiplierPct: 378, element: '光', hits: 6, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  { step: 12, timeRangeSec: [15.6, 18.1], actionType: '强化重击', skillId: '10100801', segmentLabel: '第3轮强化重击1~4段·地段', baseMultiplierPct: 1838, element: '地', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  { step: 13, timeRangeSec: [18.1, 19.8], actionType: '强化重击', skillId: '10100801', segmentLabel: '第3轮强化重击1~4段·光段', baseMultiplierPct: 1197, element: '光', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
];

const xiarV1Actions = rotV1.heroes['109002'].rotations[0].actions;
const xiarV2Actions151 = [
  xiarV1Actions[0],
  { ...xiarV1Actions[2], step: 2, timeRangeSec: [2.0, 3.6] },
  { ...xiarV1Actions[1], step: 3, timeRangeSec: [3.6, 4.9] },
  xiarV1Actions[3],
  xiarV1Actions[4],
  xiarV1Actions[5],
  { step: 7, timeRangeSec: [12.0, 13.3], actionType: '普攻', skillId: '10900201', segmentLabel: '跳段普攻5~6段(续勇毅)', baseMultiplierPct: 420, element: '水', hits: 11, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '水': 1 } },
  { step: 8, timeRangeSec: [13.3, 15.1], actionType: '特殊重击', skillId: '10900201', segmentLabel: '第3发满蓄投枪(仍在R后8s增伤窗内!)', baseMultiplierPct: 1365, element: '光', hits: 6, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
];

function normalizeBaofaRot(hid) {
  const raw = p2.rotations_v2[hid];
  const v1Metrics = teamsBest.teams[hid].metrics;
  const cand = rotCand.heroes[hid];
  if (hid === '101008') {
    return {
      heroId: hid,
      heroName: raw.heroName,
      v1Baseline: {
        rotationId: '101008_main',
        cycleDurationSec: 10,
        actions: peiV1Actions,
        markEconomy: rotV1.heroes[hid].rotations[0].markEconomy,
        metricsNoPet: {
          expNormal: v1Metrics.expNormal,
          expBroken: v1Metrics.expBroken,
          score7030: v1Metrics.score7030,
          dpsNormal: v1Metrics.dpsNormal,
          dpsBroken: v1Metrics.dpsBroken,
          dps7030: Number((v1Metrics.score7030 / 10).toFixed(2)),
        },
      },
      v2Primary: {
        rotationId: raw.v2Primary.rotationId,
        label: raw.v2Primary.name,
        cycleDurationSec: 14.2,
        actions: peiV2Actions142,
        markEconomy: raw.v2Primary.marksEconomy,
        optimizationReason: raw.v2Primary.optimizationSummary,
        metricsNoPet: raw.v2Primary.noPet,
        metricsWithPets: raw.v2Primary.withBestPets,
        gainVsV1NoPetPct: Number((((raw.v2Primary.withBestPets.score7030 / v1Metrics.score7030) - 1) * 100).toFixed(2)),
        gainVsV1DpsPct: raw.v2Primary.dpsGainVsV1WithPetsExactPct,
        warnings: [],
      },
      v2Variants: [
        {
          variantId: '101008_v1_quick_10s',
          label: raw.v2Variants[0].name,
          cycleDurationSec: 10,
          actions: peiV1Actions,
          markEconomy: rotV1.heroes[hid].rotations[0].markEconomy,
          metricsWithPets: cand.v1_teamWithBestPets,
          note: raw.v2Variants[0].useCase,
        },
        {
          variantId: '101008_v2_triple_19_8s',
          label: raw.v2Variants[1].name,
          cycleDurationSec: 19.8,
          actions: peiV2Actions198,
          markEconomy: { generated: { '地': 4 }, consumed: {} },
          metricsWithPets: cand.v2_triple_19_8s,
          note: raw.v2Variants[1].useCase,
        },
      ],
      teamCoopTimeline: raw.teamCoopTimeline,
    };
  }
  // 109002 夏儿
  return {
    heroId: hid,
    heroName: raw.heroName,
    v1Baseline: {
      rotationId: '109002_main',
      cycleDurationSec: 12,
      actions: xiarV1Actions,
      markEconomy: rotV1.heroes[hid].rotations[0].markEconomy,
      metricsNoPet: {
        expNormal: v1Metrics.expNormal,
        expBroken: v1Metrics.expBroken,
        score7030: v1Metrics.score7030,
        dpsNormal: v1Metrics.dpsNormal,
        dpsBroken: v1Metrics.dpsBroken,
        dps7030: Number((v1Metrics.score7030 / 12).toFixed(2)),
      },
    },
    v2Primary: {
      rotationId: raw.v2Primary.rotationId,
      label: raw.v2Primary.name,
      cycleDurationSec: 12,
      actions: xiarV1Actions,
      markEconomy: raw.v2Primary.marksEconomy,
      optimizationReason: raw.v2Primary.optimizationSummary,
      metricsNoPet: raw.v2Primary.noPet,
      metricsWithPets: raw.v2Primary.withBestPets,
      gainVsV1NoPetPct: raw.v2Primary.gainVsV1NoPetPct,
      gainVsV1DpsPct: raw.v2Primary.gainVsV1NoPetPct,
      warnings: [],
    },
    v2Variants: [
      {
        variantId: '109002_v2_triple_spear_15_1s',
        label: raw.v2Variants[0].name,
        cycleDurationSec: 15.1,
        actions: xiarV2Actions151,
        markEconomy: { generated: { '水': 2, '光': 1 }, consumed: {} },
        metricsWithPets: cand.v2_ext15_1s,
        note: raw.v2Variants[0].useCase,
      },
    ],
    teamCoopTimeline: raw.teamCoopTimeline,
  };
}

const rotationsV2 = {
  version: 'stage3-rotations-v2',
  generatedAt: new Date().toISOString(),
  ruleMode: '3217420',
  baseline: {
    heroLevel: 100,
    grade: 0,
    equipLevel: 15,
    equipStar: 6,
    equipQuality: '传奇',
    soulLevel: 100,
    soulGrade: 0,
    petPotential: 'SSS(9级)',
    enemy: 'Lv.100 标准木桩 (DEF=1000)',
    scoringWeight: '常态 70% + 破架势 30%',
  },
  heroes: {},
};

const petsBest = {
  version: 'stage3-pets-best-v1',
  generatedAt: new Date().toISOString(),
  ruleMode: '3217420',
  petBaseline: {
    level: 100,
    primaryPotential: 'SSS (level 9: 非比率属性×1.65, 暴击率+18.2%)',
    robustnessCheckPotential: 'S (level 7: 非比率属性×1.40, 暴击率+12.0%)',
    skillSource: '3217420 原生满级 Lv.5 (petSkills.battle[].variants[0])',
    scopeRules: [
      '自身与搭档/自身及X属性搭档：仅 slotIdx=0 主C佩戴时生效',
      '自身外友方：仅 slotIdx=1/2 队友佩戴时对主C生效',
      '友方全体/X属性友方/敌方Debuff：任意槽位佩戴均生效',
      '全队共享印记池：任意槽位产印记均并入全队初始印记池（单元素上限5枚）',
    ],
  },
  teams: {},
};

for (const hid of MAIN_7_ORDER) {
  if (p1.rotations_v2[hid]) {
    rotationsV2.heroes[hid] = p1.rotations_v2[hid];
  } else {
    rotationsV2.heroes[hid] = normalizeBaofaRot(hid);
  }

  const pbRaw = p1.pets_best[hid] || p2.pets_best[hid];
  const rv = rotationsV2.heroes[hid];
  petsBest.teams[hid] = {
    ...pbRaw,
    v2PrimaryMetrics: {
      rotationId: rv.v2Primary.rotationId,
      cycleDurationSec: rv.v2Primary.cycleDurationSec,
      metricsNoPet: rv.v2Primary.metricsNoPet,
      metricsWithPets: rv.v2Primary.metricsWithPets,
    },
  };
}

fs.writeFileSync(path.join(WORK_DIR, 'data/rotations_v2.json'), JSON.stringify(rotationsV2, null, 2), 'utf8');
fs.writeFileSync(path.join(WORK_DIR, 'data/pets_best.json'), JSON.stringify(petsBest, null, 2), 'utf8');

// Helper to split markdown by ## PART_04 and ## PART_05
function splitParts(mdText) {
  const idx4 = mdText.indexOf('## PART_04');
  const idx5 = mdText.indexOf('## PART_05');
  const part4Body = mdText.slice(idx4, idx5).replace(/^## PART_04[^\n]*\n+/, '').trim();
  const part5Body = mdText.slice(idx5).replace(/^## PART_05[^\n]*\n+/, '').trim();
  return { part4Body, part5Body };
}

const s1 = splitParts(md1);
const s2 = splitParts(md2);

const fmtInt = (n) => Math.round(n).toLocaleString('en-US');

// Build 04_配队后连招二次优化.md
const doc04 = [
  '# 《蓝色星原：旅谣》7 名核心主 C 配队后连招二次优化',
  '',
  '> **版本与规则基准**：国服 PC 公测 `1.0.0.30`（资源包 `3217420`，锁定引擎 `ruleMode: "3217420"`）',
  '> **计算基线**：角色 Lv.100 满临阶满技能满好感 **0 定弦**；装备 Lv.15 6★ 传奇；灵子 Lv.100 **0 精**；奇波 Lv.100 **SSS 潜能**（附 S 潜能对照）；Lv.100 标准木桩（`DEF = 1000`）；双窗口综合评分 = **`常态期望 × 70% + 破架势期望 × 30%`**。',
  `> **前置资产与输入**：[\`data/teams_best.json\`](${toFileUri(path.join(WORK_DIR, 'data/teams_best.json'))}) · [\`data/pets_best.json\`](${toFileUri(path.join(WORK_DIR, 'data/pets_best.json'))}) · [\`data/rotations_v2.json\`](${toFileUri(path.join(WORK_DIR, 'data/rotations_v2.json'))})`,
  '',
  '---',
  '',
  '## 一、7 名主 C 配队后连招二次优化总览（v1 → v2 定量对比）',
  '',
  '| 主 C（锁定配队 / 最佳 3 奇波） | v1 基线轴（无宠 70/30 / DPS） | v2 定稿主轴（轴长） | v2 无宠 70/30 | v2 携宠 70/30 / DPS | 较 v1 无宠总伤 / DPS 提升 | 核心机制优化点 |',
  '| :--- | ---: | :--- | ---: | ---: | :---: | :--- |',
  ...MAIN_7_ORDER.map((hid) => {
    const rv = rotationsV2.heroes[hid];
    const pb = petsBest.teams[hid];
    const tmNames = pb.teammates.map((m) => m.heroName).join('+');
    const petNames = pb.slots.map((s) => s.petName).join('+');
    const v1s = rv.v1Baseline.metricsNoPet.score7030;
    const v1d = v1s / rv.v1Baseline.cycleDurationSec;
    const v2np = rv.v2Primary.metricsNoPet.score7030;
    const v2p = rv.v2Primary.metricsWithPets.score7030;
    const v2d = rv.v2Primary.metricsWithPets.dps7030;
    const gainTot = (((v2p / v1s) - 1) * 100).toFixed(2);
    const gainDps = (((v2d / v1d) - 1) * 100).toFixed(2);
    const keyNote = {
      '101010': '奇波补3光解锁E+R光超限；保留长空2+行旅2',
      '103002': '实测星携消1雷获12弹转正3弹匣；奇波另解兰香子+璐璐卡6.85M阵',
      '109001': '单轮电锯螳补1雷4雷2风闭环；第2轮起稳态合法5雷2风3.59M',
      '107001': '莱朵斯补1木达成木3/3风3/3 100%闭环；附4.8s速切变体',
      '108001': '寒悠悠+炎晶甲充裕火池打满6火2风，17.4s合法速切切人',
      '101008': 'R刷新15s聚气后续打第2轮强化重击1~4段，吃满双爆+穿透窗口',
      '109002': '验证先A5~6(+1水)再E多吃1层持水印记；附15.1s三投枪变体',
    }[hid];
    return `| **\`${hid}\` ${rv.heroName}**<br>（${tmNames} / ${petNames}） | \`${fmtInt(v1s)}\`<br>(\`${fmtInt(v1d)}/s\`) | \`${rv.v2Primary.rotationId}\`<br>(\`${rv.v2Primary.cycleDurationSec}s\`) | \`${fmtInt(v2np)}\` | **\`${fmtInt(v2p)}\`**<br>(\`${fmtInt(v2d)}/s\`) | **\`+${gainTot}%\`**<br>(\`+${gainDps}%\`) | ${keyNote} |`;
  }),
  '',
  '> **🔥 跨队重大战术发现（红宝石 `103002`）**：对话 2 无奇波时，\`兰香子 + 璐璐卡\` 因缺少雷印记无法触发红宝石 3 弹匣，屈居于 \`璐璐卡 + 姬瑟贝露\` 之下。进入奇波阶段后，\`兰香子 + 璐璐卡\` 仅需携带 1 只 **\`500168 霆羽兽\`（+1 雷印记 +4% 敌受全伤）** 即可直接解锁 3 弹匣，搭配 \`燎焰炽龙 + 柯瑞夏 + 霆羽兽\` 70/30 飙升至 **\`6,854,568\`**（反超 \`璐璐卡 + 姬瑟贝露\` 队 **\`+13.09%\`**，常态暴涨 \`+31.34%\` 达 \`5,307,406\`）。本报告主表严格保留对话 2 锁定基线（高压破韧 BOSS 破架势上限仍属姬瑟贝露队 \`10,775,396\`），并在红宝石专章完整给出两套配队的切换操作轴。',
  '',
  '---',
  '',
  '## 二、猛攻职业（5 人 · 配队后连招二次优化详析）',
  '',
  s1.part4Body,
  '',
  '---',
  '',
  '## 三、爆发职业（2 人 · 配队后连招二次优化详析）',
  '',
  s2.part4Body,
  '',
  '---',
  '',
  '## 四、公测实测机制与「待核」技能轨道汇总',
  '',
  '| 角色 | 实测 / 待核条目 | 引擎与实战处理口径 |',
  '| :--- | :--- | :--- |',
  '| **红宝石 (`103002`)** | 星携技消耗 1 雷印记实际触发天赋「以心燃焰」获 12 发弹药（技能文本未明写） | 已正式固化为 `103002_entry_thunder_3mag`（3 弹匣），搭配 1 雷队友或 1 雷奇波即可无缝打满 3 波强化普攻 12 连段 |',
  '| **红宝石 (`103002`)** | R 消双印记提供至多 10s 无限弹药（需第 2 雷印记） | 主轴 R 仅消 1 火（5s 无限弹药，刚好覆盖第 3 波 4.4s 12 连段）；若带电锯螳/霆羽兽补出第 2 雷，可延伸打 `23.9s` 4 弹匣变体轴 |',
  '| **佩佩 (`101008`)** | 强化重击 1~4 段派生倍率（1838% 地 + 1197% 光） | 计算引擎严格沿用 WIKI `8963` 已核轨道与动作倍率，14.2s 双强化重击轴实算零警告通过 |',
  '| **西芙莉雅 (`107001`)** | 星鸣技触发后续段后 CD 升至 18s；露米自动攻击响应 | 14.0s 完整循环仅施放 1 次星鸣技（0 冲突），靠露米叠满 10 层风语切风息打满 4 层绽放收尾 |',
  '| **忒拉拉 (`108001`)** | 「炽腾」不可叠加且释放星决技会直接赋予「炽腾」 | v2 主轴严禁提前开 R 覆盖前面技能的「炽腾」，改为「星携→派生①→A5→派生②→星鸣→派生③→星决切人」17.4s 零浪费 6 火 2 风闭环 |',
  '| **末音 (`109001`)** | R 刷新星鸣技 CD；第 4 段需持有「璀璨」才能触发普攻追击 | v2 严禁非法跳过 E 直接跳 A4~5；第 2 轮起靠上轮 `派生A4~5` 结余 1 雷 + 电锯螳 1 雷合法打出 5 雷 2 风稳态循环 |',
  '',
].join('\n');

// Build 05_全配队奇波搭配与下位替代.md
const doc05 = [
  '# 《蓝色星原：旅谣》7 个最佳配队全员 21 槽位奇波搭配与下位替代指南',
  '',
  '> **版本与规则基准**：国服 PC 公测 `1.0.0.30`（资源包 `3217420`，锁定引擎 `ruleMode: "3217420"`）',
  '> **奇波面板与技能口径**：覆盖全部 **97 只终局奇波**（成熟期 89 + 超限体 8；`500024` 与 `500298` 同名菜鸡为图鉴 13/13A 同模，已去重合并）；技能文本严格采用 `3217420` 原生满级 Lv.5 配置（`petSkills.battle[].variants[0]`），禁用旧版 `raw.skills`。Lv.100 面板主口径按 **满潜能 SSS（`level 9`：非比率属性 `×1.65`，暴击率 `+18.2%`）** 计算，并以 **常规成型 S（`level 7`：`×1.40` / `+12.0%`）** 做全榜稳健性复核。',
  '> **作用域与防虚标红线**：①「自身与搭档/X属性搭档」仅装在 **Slot 0 主 C 位** 生效；②「自身外友方」仅装在 **Slot 1/2 队友位** 对主 C 生效；③「友方全体/X属性友方/敌方Debuff/产印记」任意槽位皆可生效；④ 同队 3 只奇波**严格互异**，长线暖机层数（如流光烬灭星喵 6 层、炎晶甲 4 层、阿玛尔蒂亚 5 层、森彩灵蝶 1 层）一律按单轮 ~15–20s 保守取值。',
  `> **配套结构化资产**：[\`data/pets_best.json\`](${toFileUri(path.join(WORK_DIR, 'data/pets_best.json'))}) · [\`data/pet_buff_catalog.json\`](${toFileUri(path.join(WORK_DIR, 'data/pet_buff_catalog.json'))}) · [\`data/pet_candidates.json\`](${toFileUri(path.join(WORK_DIR, 'data/pet_candidates.json'))})`,
  '',
  '---',
  '',
  '## 一、7 队 21 槽位最佳奇波总览速查表',
  '',
  '| 主 C（锁定配队） | Slot 0 · 主 C 搭档位（单宠贡献） | Slot 1 · 队友 1 位（单宠贡献） | Slot 2 · 队友 2 位（单宠贡献） | 印记补齐 | 无宠基线 70/30 | 携宠 70/30（增益） | S 潜能稳健性 |',
  '| :--- | :--- | :--- | :--- | :---: | ---: | ---: | :---: |',
  ...MAIN_7_ORDER.map((hid) => {
    const pb = petsBest.teams[hid];
    const tmNames = pb.teammates.map((m) => m.heroName).join('+');
    const s0 = pb.slots[0], s1 = pb.slots[1], s2 = pb.slots[2];
    const mk = Object.entries(pb.combinedExtraMarks || {}).map(([k, v]) => `${k}+${v}`).join(' ') || '无(纯增伤)';
    const sNote = pb.sPotentialRankStable ? '✅ #1 稳定' : '⚠️ 微调(见详析)';
    return `| **\`${hid}\` ${pb.heroName}**<br>（${tmNames}） | **${s0.petName}**(\`${s0.petId}\`)<br>+\`${s0.soloContributionPct}%\` | **${s1.petName}**(\`${s1.petId}\`)<br>+\`${s1.soloContributionPct}%\` | **${s2.petName}**(\`${s2.petId}\`)<br>+\`${s2.soloContributionPct}%\` | ${mk} | \`${fmtInt(pb.metricsWithoutPets.score7030)}\` | **\`${fmtInt(pb.metricsWithPets.score7030)}\`**<br>(\`+${pb.petGainPct}%\`) | ${sNote} |`;
  }),
  '',
  `> **📌 注**：上表“无宠基线 → 携宠 70/30”均在 \`teams_best.json\` 同轴基线上独立剥离奇波增益；若叠加连招二次优化（如佩佩 \`14.2s\` 轴 \`6,204,089\`、忒拉拉 \`17.4s\` 6 火 2 风轴 \`3,594,446\`），最终实战总输出见 [\`04_配队后连招二次优化.md\`](${toFileUri(path.join(OUT_DIR, '04_配队后连招二次优化.md'))})。`,
  '',
  '---',
  '',
  '## 二、猛攻职业（5 队 15 槽位奇波详析与下位替代）',
  '',
  s1.part5Body,
  '',
  '---',
  '',
  '## 三、爆发职业（2 队 6 槽位奇波详析与下位替代）',
  '',
  s2.part5Body,
  '',
  '---',
  '',
  '## 四、通用毕业增伤基因（`innateFactors`）洗练推荐',
  '',
  '> 以下基因均核对自 `cleaned_pets_endgame.json` 5★ 卓越品质词条（仅作额外养成增益参考，未计入上文奇波本体评分）：',
  '',
  '| 基因名称 | 品质 | 原生生效文本 | 推荐适用位置 | 说明 |',
  '| :--- | :---: | :--- | :--- | :--- |',
  '| **`开朗·卓越`** | 5★ | 友方全体攻击力提高 `2%`，暴击率提高 `2%`，造成暴击伤害提高 `3%` | **全队 3 个槽位通用首选** | 攻击 + 双爆三乘区常驻光环，萝冠灵狐/岚音花/电音花/霆羽兽/雷雷云等自带池 |',
  '| **`开心果·卓越`** | 5★ | 战斗开始后，友方全体暴击率提高 `5%`，持续 `10` 秒 | **短轴爆发 / 速切队必洗** | 佩佩(`14.2s`)、夏儿(`12.0s`) 开局核爆期可几乎全覆盖 |',
  '| **`啦啦队·卓越`** | 5★ | 自身施放奇波特技后，友方全体超限强度提高 `5%`，超限会心率提高 `6%`，持续 `10` 秒（不可叠加） | **超限主 C 队辅助位**（小玉/末音/西芙莉雅/忒拉拉） | 10s 覆盖主 C 技能+大招集中泄印记爆发窗 |',
  '| **`协调·卓越`** | 5★ | 自身施放奇波特技后，友方全体超限强度提高 `4%`，至多提高 `12%`，持续 `30` 秒 | **长线深渊 / 多轮循环** | 30s 超长持续，叠满 3 层提供 +12% 全队超限强度 |',
  '| **`无私·卓越`** | 5★ | 自身暴击率及超限会心率降低 `2%`，友方全体架势破坏效率提高 `6%` | **破架势攻坚位**（红宝石姬瑟贝露队等） | 牺牲自身微弱双爆换全队 +6% 破韧提速 |',
  '| **`炽阳` / `无拘无束`** | 5★专属 | `炽阳`（梦华九尾）：全队火伤/暴击/攻击各 `+5%`；`无拘无束`（风翼狮鹫）：自身与搭档风伤 `+20%` | **特定奇波专属词条** | 极高单卡面板强度，保留勿洗掉 |',
  '',
  '---',
  '',
  '## 五、跨队高泛用奇波养成优先级 TOP 榜',
  '',
  '| 优先级 | 奇波 ID & 名称 | 阶段 | 覆盖队伍数 | 核心泛用价值与养成建议 |',
  '| :---: | :--- | :---: | :---: | :--- |',
  '| **T0** | **`500537` 柯瑞夏** | 超限体 | **4 队主选 + 全队顶配替补** | 唯一集“领域全队高额加攻(`9.9%`)+高频群奶+搭档复活兜底”于一体的全能辅助，**全账号第一优先拉满 SSS 生命** |',
  '| **T0** | **`500753` 流光烬灭星喵** | 成熟期 | **2 队主选 + 全队顶配替补** | 稀有通用**减防乘区**（单轮 6 层 `-9.6%` 防，长线 10 层 `-16%` 防），**不吃自身潜能面板缩放**，S 潜能即享满额减防，性价比全游第一 |',
  '| **T0** | **`500125` 岚音花** | 成熟期 | **3 队主 C 位主选**（小玉/西芙莉雅/忒拉拉） | 只要主 C 带风属性（吃「花灵」`+13%` 超限强度 + 风场 `+4.2%` 风伤），就是主 C 位泛用天花板 |',
  '| **T1** | **`500558` 黑白无安** | 成熟期 | **2 队爆发核主选**（佩佩/夏儿）+ 直伤队通用 | 特性常驻全队 `+9.5%` 暴击率 + 特技 `+7.2%` 暴伤（S 潜能 `+5.3%`），不挑主 C 属性的通用双爆光环 |',
  '| **T1** | **`500933` 黄羽阿尔比** | 成熟期 | **2 队光系爆发主 C 位主选**（佩佩/夏儿） | 固定数值「灵光狂闪」`+15%` 光伤 + `+15%` 暴伤（**零潜能依赖**），光系主 C 必养 |',
  '| **T1** | **`500260` 萝冠灵狐** | 成熟期 | **全队高保留率替补（96%~99.5%）** | 双爆+超限会心+木印记四合一，任何队伍缺位时均能稳居 Top-3 替补 |',
  '| **T1** | **`500168` 霆羽兽** | 成熟期 | **红宝石跃迁阵钥匙** + 通用易伤替补 | 全队 `+1` 雷印记 + `4%` 通用敌方易伤，低门槛解锁红宝石「兰香子+璐璐卡」6.85M 终极 3 弹匣阵 |',
  '| **T2（专精）** | **`500766` 燎焰炽龙 / `500070` 电锯螳 / `500313` 绒心布里尼 / `500206` 驮驮龙 / `500751` 莱朵斯 / `500364` 阿玛尔蒂亚** | 成熟期/超限体 | 各对应属性专精队核心 | 分别为火直伤（+16%暴/+30%爆伤）、雷系（+14%雷伤/+1雷）、光系（+2光/+22%光超限）、木系（+1木/双爆）、水光（+20.9%水光伤+群奶）核心拼图，按主力主 C 优先培养 |',
  '',
].join('\n');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(WORK_DIR, 'output/04_配队后连招二次优化.md'), doc04, 'utf8');
fs.writeFileSync(path.join(WORK_DIR, 'output/05_全配队奇波搭配与下位替代.md'), doc05, 'utf8');

console.log('Merged deliverables written successfully!');
console.log('rotations_v2.json heroes:', Object.keys(rotationsV2.heroes));
console.log('pets_best.json teams:', Object.keys(petsBest.teams));
console.log('04_配队后连招二次优化.md bytes:', Buffer.byteLength(doc04, 'utf8'), 'chars:', doc04.length);
console.log('05_全配队奇波搭配与下位替代.md bytes:', Buffer.byteLength(doc05, 'utf8'), 'chars:', doc05.length);
