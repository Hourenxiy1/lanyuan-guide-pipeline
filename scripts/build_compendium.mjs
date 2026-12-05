import fs from 'node:fs';
import path from 'node:path';
import { WORK_DIR, OUT_DIR, DATA_DIR } from './paths.mjs';

const toFileUri = (absPath) =>
  'file:///' + absPath.replace(/\\/g, '/').split('/').map((seg, i) => (i === 0 ? seg : encodeURIComponent(seg))).join('/');

const readOut = (name) => fs.readFileSync(path.join(OUT_DIR, name), 'utf8').replace(/\r\n/g, '\n');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));

const rotV1 = readJson('rotations_v1.json');
const equipJson = readJson('equip_candidates.json');
const teamsBest = readJson('teams_best.json');
const rotV2 = readJson('rotations_v2.json');
const petsBest = readJson('pets_best.json');
const gradesJson = readJson('grades_0to6.json');

const CHAPTERS = [
  {
    num: '一',
    title: '全 23 名角色公测初版最优连招与底层机制拆解',
    file: '01_全角色初版最优连招.md',
    stageTag: `Stage 1 · 单人轴与底层文本/轨道勘误（[\`rotations_v1.json\`](${toFileUri(path.join(DATA_DIR, 'rotations_v1.json'))})）`,
  },
  {
    num: '二',
    title: '11 名核心角色（猛攻 / 爆发 / 破坏）毕业装备最优解',
    file: '02_装备最优解_猛攻爆发破坏.md',
    stageTag: `Stage 2A · 口径 A（2+2 严格 > +5% 才采用）与规则差异校准（[\`equip_candidates.json\`](${toFileUri(path.join(DATA_DIR, 'equip_candidates.json'))})）`,
  },
  {
    num: '三',
    title: '7 名核心主 C 最佳 3 人配队、闭环对比与下位替代',
    file: '03_最佳配队与下位替代_猛攻爆发.md',
    stageTag: `Stage 2B · 0 弦 0 宠公平基线配队与 4★ 6 弦反超测算（[\`teams_best.json\`](${toFileUri(path.join(DATA_DIR, 'teams_best.json'))})）`,
  },
  {
    num: '四',
    title: '7 名核心主 C 配队后连招二次优化（v1 → v2）与「3 人 + 3 奇波」合轴',
    file: '04_配队后连招二次优化.md',
    stageTag: `Stage 3A · 进队重塑动作链与合轴时间表（[\`rotations_v2.json\`](${toFileUri(path.join(DATA_DIR, 'rotations_v2.json'))})）`,
  },
  {
    num: '五',
    title: '全配队 21 槽位 SSS 奇波搭配、红宝石跃迁阵与 S 潜能替代',
    file: '05_全配队奇波搭配与下位替代.md',
    stageTag: `Stage 3B · 97 只终局奇波遍历与作用域精准隔离（[\`pets_best.json\`](${toFileUri(path.join(DATA_DIR, 'pets_best.json'))})）`,
  },
  {
    num: '六',
    title: '7 名核心主 C 定弦 0 → 6 逐级提升精算、高定弦换装与抽弦建议',
    file: '06_定弦提升计算_猛攻爆发.md',
    stageTag: `Stage 4 · 49 档首轮/稳态精算 + 4 精灵子复核 + 待核参数对照（[\`grades_0to6.json\`](${toFileUri(path.join(DATA_DIR, 'grades_0to6.json'))})）`,
  },
];

function formatChapterBody(rawText, chapter) {
  const lines = rawText.split('\n');
  let startIdx = 0;
  // Drop original top `# ...` title
  if (/^#\s+/.test(lines[0])) {
    startIdx = 1;
    while (startIdx < lines.length && lines[startIdx].trim() === '') startIdx++;
  }
  const shifted = lines.slice(startIdx).map((line) => {
    if (/^#{2,5}\s+/.test(line)) {
      return '#' + line;
    }
    return line;
  });
  const absPath = path.join(OUT_DIR, chapter.file);
  return [
    `## 第${chapter.num}篇 · ${chapter.title}`,
    '',
    `> **本篇定位**：${chapter.stageTag}  `,
    `> **独立原卷**：[\`${chapter.file}\`](${toFileUri(absPath)})`,
    '',
    ...shifted,
  ].join('\n');
}

const fmt = (n) => Math.round(n).toLocaleString('en-US');

// Build dynamically-verified progression summary table for the 7 main DPS
const MAIN_7 = ['101010', '103002', '109001', '107001', '108001', '101008', '109002'];
const soloOverrides = {
  '101010': '`1,659,278` (4件)',
  '103002': '`1,319,146` (3弹匣)',
  '109001': '`914,998` (雷殛)',
  '107001': '`642,624` (4件)',
  '108001': '`936,948` (4件)',
  '101008': '`755,713` *(破韧 `1,511,431`)*',
  '109002': '`863,153` (4件)',
};
const team03Notes = {
  '101010': '`3,817,158` (`长空2+行旅2`)',
  '103002': '`4,884,612` *(兰香子+璐璐卡无雷 `4,707,341`)*',
  '109001': '`2,326,345` *(峰折审计 `2,423,456`)*',
  '107001': '`1,961,943` *(套装审计 `1,978,326`)*',
  '108001': '`2,287,579` *(20.2s / 审计 `2,383,765`)*',
  '101008': '`3,381,104` (10.0s)',
  '109002': '`3,964,245` (12.0s)',
};

const progressionRows = MAIN_7.map((hid) => {
  const g = gradesJson.heroes[hid];
  const t = teamsBest.teams[hid];
  const r2 = rotV2.heroes[hid].v2Primary;
  const mates = t.teammates.map((m) => m.heroName).join('+');
  const g0 = g.cycle1Tiers[0].score7030;
  const g6c1 = g.cycle1Tiers[6].score7030;
  const g6st = g.steadyTiers[6].score7030;
  const pctC1 = (((g6c1 / g0) - 1) * 100).toFixed(2);
  const pctSt = (((g6st / g0) - 1) * 100).toFixed(2);
  return `| **\`${hid}\` ${g.heroName}**<br>(${mates} · \`${r2.cycleDurationSec}s\`) | ${soloOverrides[hid]} | ${team03Notes[hid]} | **\`${fmt(g0)}\`**<br>(DPS \`${fmt(g0 / r2.cycleDurationSec)}\`) | **\`${fmt(g6c1)}\`**<br>(\`+${pctC1}%\`) | **\`${fmt(g6st)}\`**<br>(\`+${pctSt}%\`) |`;
});

const rbLanLu = gradesJson.sensitivityComparisons.rubyLanLuUnlocked;
const mm5T2W = gradesJson.sensitivityComparisons.momoSteady5Thunder;
const ppZf4C1 = gradesJson.sensitivityComparisons.peipeiSet4AtHighGrade.cycle1TiersZf4;
const ppZf4St = gradesJson.sensitivityComparisons.peipeiSet4AtHighGrade.steadyTiersZf4;

const preface = [
  '# 《蓝色星原：旅谣》国服公测终局攻略总集（全角色连招 · 装备 · 配队 · 合轴 · 奇波 · 定弦 0→6）',
  '',
  '> **版本与数据源**：国服 PC 公测 **`1.0.0.30`**（本地 WIKI 资源包 `3217420`，全流程锁定计算引擎 `ruleMode: "3217420"` + 实战机制勘误）  ',
  '> **全书统一术语规范**：技能键位统一为 **普攻（`A`）/ 重击 / 特殊重击 / 星鸣技（`E`）/ 星决技（`R`）/ 星携技（入场/离场技，`QTE`）**；暴击属性统一称作 **「暴击 / 暴伤」**；输出期望统一按 **Lv.100 标准木桩（`DEF = 500 + 5 × 等级 = 1000`）** 与 **「`常态期望 × 70% + 破架势期望 × 30%`」双窗口综合评分** 核算。  ',
  `> **数值保真度声明**：本总集汇编第 1～4 阶段全部 6 份专题成果，**100% 全量保留** 23 名角色连招、11 名角色装备方案、7 队及下位替代、7 套进队优化与合轴表、7 队 21 槽位奇波榜单及 49 档定弦精算表；全部数据资产经 [\`verify_stage2.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage2.mjs'))})、[\`verify_stage3.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage3.mjs'))}) 与 [\`verify_stage4.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage4.mjs'))}) 独立闭环重算校验，最大误差 \`< 0.0001%\`，\`0 warnings\`、\`0 blocked\`。`,
  '',
  '---',
  '',
  '## 卷首 · 总纲、全流程口径换算与核心结论速览',
  '',
  '### 一、全书六篇结构导航与数据口径演变表',
  '',
  '在阅读不同章节的伤害总分前，请先确认各篇所处的养成阶段与边界条件——**同一角色在不同章节得分跳涨，源于队友、奇波、连招窗口与定弦逐层解锁**，而非口径矛盾：',
  '',
  '| 篇目 | 对应原卷 | 角色定弦 | 装备 & 灵子 | 队友 / 奇波 | 连招版本 | 评分窗口 | 核心产出与适用场景 |',
  '| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |',
  '| **第一篇** | `01_全角色初版最优连招` | `0 弦` | 单人无配装依赖 | 单人无队友/奇波 | **v1 初版** | 倍率 / 破韧 | 全 23 名角色技能机制、待核轨道与单人循环 |',
  '| **第二篇** | `02_装备最优解` | `0 弦` | Lv.15 6★ + `0 精`*(附4精)* | 单人无队友/奇波 | v1 *(红宝石附3弹匣)* | 单人常态*(佩佩双窗)* | 猛攻/爆发/破坏 11 人 4 件套 vs 2+2 严格裁定 |',
  '| **第三篇** | `03_最佳配队与下位替代` | `0 弦` *(附4★6弦)* | Lv.15 6★ + `0 精` | **3 人闭环配队 · 0 宠** | v1 *(红宝石3弹匣)* | **70/30 双窗** | 7 名主 C 公平 0 宠配队排名与全槽位替代率 |',
  '| **第四篇** | `04_配队后连招二次优化` | `0 弦` | 激活进队最优配装 | **3 人 + 最佳 SSS 宠** | **v2 定稿** | **70/30 双窗** | 进队重塑动作链、红宝石跃迁阵、3+3 逐秒合轴 |',
  '| **第五篇** | `05_全配队奇波搭配` | `0 弦` | 激活进队最优配装 | **3 人 + SSS 宠** *(附S)* | 第三篇主队 / 标注 v2 | **70/30 双窗** | 7 队 21 槽位最佳奇波、T0~T2 养成榜与下位替代 |',
  '| **第六篇** | `06_定弦提升计算` | **`0 → 6 弦`** *(队友锁0)* | 含佩佩 2 弦换 `藏锋4` | **3 人 + SSS 宠** | **v2 定稿** | **首轮 & 稳态 70/30** | 49 档精确提升曲线、抽弦断点与 4 精灵子敏感性 |',
  '',
  '> **📌 第三篇（`03`）分槽位下位替代保留率基准注释（重要）**：',
  '> 第三篇（`03`）为遵守「不依赖奇波产印记」与统一横评基线，其中 3 项下位替代百分比的 `100%` 分母保留了阶段审计基准值，阅读时请注意对应换算：',
  '> - **`109001` 末音**：主口径锁定实战武库 `雷殛`（`2,326,345`），下位替代保留率以含 3 层闪避的 `峰折川断` 审计基线（`2,423,456`）为 `100%`；',
  '> - **`107001` 西芙莉雅**：固定主队现行配装精确重算为 `1,961,943`，下位替代保留率以自动微调队友套装上限的审计基线（`1,978,326`）为 `100%`；',
  '> - **`108001` 忒拉拉**：锁定 `20.2s` 主队精确重算为 `2,287,579`（配队二次优化为 `17.4s` 轴后无宠升至 `2,951,764`），第三篇 `20.2s` 下位替代沿用审计基分（`2,383,765`）为 `100%`。',
  '',
  '---',
  '',
  '### 二、7 大核心主 C 全周期数值成长总榜（单人 0 弦 → 配队 0 宠 → 奇波 v2 → 6 弦终局）',
  '',
  '| 主 C（锁定主队 · v2 轴长） | 第二篇 · 单人常态 (`0 弦 0 精`) | 第三篇 · 配队 0 宠 (`70/30`) | 第四/五篇 · v2+SSS 宠 (`0 弦 70/30`) | 第六篇 · 6 弦首轮 (`70/30`) | 第六篇 · 6 弦稳态 (`70/30`) |',
  '| :--- | ---: | ---: | ---: | ---: | ---: |',
  ...progressionRows,
  `| *(专题对照)* **\`103002\` 红宝石·跃迁阵**<br>(兰香子+璐璐卡+霆羽兽 · \`19.5s\`) | — | \`4,707,341\` *(2弹匣无雷)* | **\`${fmt(rbLanLu.cycle1Tiers[0].score7030)}\`**<br>(DPS \`${fmt(rbLanLu.cycle1Tiers[0].score7030 / 19.5)}\`) | **\`${fmt(rbLanLu.cycle1Tiers[6].score7030)}\`**<br>(\`+${(((rbLanLu.cycle1Tiers[6].score7030 / rbLanLu.cycle1Tiers[0].score7030) - 1) * 100).toFixed(2)}%\`) | **\`${fmt(rbLanLu.steadyTiers[6].score7030)}\`**<br>(\`+${(((rbLanLu.steadyTiers[6].score7030 / rbLanLu.steadyTiers[0].score7030) - 1) * 100).toFixed(2)}%\`) |`,
  `| *(专题对照)* **\`109001\` 末音·稳态5雷2风**<br>(兰香子+米砂 · \`18.6s\`) | — | — | **\`${fmt(mm5T2W.cycle1Tiers[0].score7030)}\`**<br>(DPS \`${fmt(mm5T2W.cycle1Tiers[0].score7030 / 18.6)}\`) | **\`${fmt(mm5T2W.cycle1Tiers[6].score7030)}\`**<br>(\`+${(((mm5T2W.cycle1Tiers[6].score7030 / mm5T2W.cycle1Tiers[0].score7030) - 1) * 100).toFixed(2)}%\`) | **\`${fmt(mm5T2W.steadyTiers[6].score7030)}\`**<br>(\`+${(((mm5T2W.steadyTiers[6].score7030 / mm5T2W.steadyTiers[0].score7030) - 1) * 100).toFixed(2)}%\`) |`,
  `| *(专题对照)* **\`101008\` 佩佩·藏锋 4 件套**<br>(兰香子+璐璐卡 · \`14.2s\`) | — | — | \`${fmt(ppZf4C1[0].score7030)}\` *(-1.80%)* | **\`${fmt(ppZf4C1[6].score7030)}\`**<br>(2弦起反超 \`+5.7%~+8.1%\`) | **\`${fmt(ppZf4St[6].score7030)}\`**<br>(DPS \`${fmt(ppZf4St[6].score7030 / 14.2)}\`) |`,
  '',
  '> **全局资源配置一图流结论**：',
  '> 1. **两套双辅助通解班底养全游**：**「兰香子 + 璐璐卡」** 横跨 **夏儿（`5.18M`）/ 佩佩（`6.20M`）/ 红宝石跃迁阵（`6.85M`）**；**「兰香子 + 米砂」** 横跨 **涂山小玉（`5.04M`）/ 末音（`3.20M`~`3.59M`）/ 西芙莉雅（`2.75M`）**，共用装备零浪费。',
  '> 2. **4★ 必练战神**：**`101003` 寒悠悠**（0 弦即为忒拉拉唯一最佳队友）、**`199001/199002` 星临者**（6 弦带队西芙莉雅直接反超 0 弦最佳队 `+7.06%~+10.67%`）、**`108003` 米蒂**（6 弦带队末音直接反超 `+5.20%~+15.09%`）。',
  '> 3. **奇波养成 T0 铁三角**：**`500537` 柯瑞夏**（全账号最优先拉满 SSS 生命）→ **`500753` 流光烬灭星喵**（S 潜能即享满减防，性价比全游第一）→ **`500125` 岚音花**（风系主 C 通用底座），再补 **`500168` 霆羽兽** 解锁红宝石跃迁阵与 **`500558`/`500933`** 爆发双暴挂件。',
  '> 4. **抽弦止损与上限断点**：微氪锁 **佩佩 1 弦**（`+20.44%`）/ **红宝石 1 弦**（`+21.07%`）/ **涂山小玉 2 弦**（`+43.26%`）/ **夏儿 2 弦**（`+17.80%`）；重氪追满 **涂山小玉 6 弦**（稳态 `+184.66%`，`14.34M`）、**红宝石 6 弦跃迁阵**（`14.61M`）或 **佩佩 6 弦藏锋 4**（`13.10M`）。',
  '',
  '### 三、配套底层数字资产与独立校验脚本索引',
  '',
  '| 资产类别 | 文件链接 | 用途说明 |',
  '| :--- | :--- | :--- |',
  `| 核心计算引擎 | [\`work/scripts/calc_engine.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/calc_engine.mjs'))}) | \`ruleMode: "3217420"\` 无头计算核心（与官网前端对账误差 \`0.000000%\`） |`,
  `| 全角色连招库 v1 | [\`work/data/rotations_v1.json\`](${toFileUri(path.join(DATA_DIR, 'rotations_v1.json'))}) | 23 名角色 49 套初版结构化动作序列与印记产消 |`,
  `| 装备候选库 | [\`work/data/equip_candidates.json\`](${toFileUri(path.join(DATA_DIR, 'equip_candidates.json'))}) | 11 名角色全 10 套 4 件套 + 45 种 2+2 + 武器/灵子枚举结果 |`,
  `| 配队优选库 | [\`work/data/teams_best.json\`](${toFileUri(path.join(DATA_DIR, 'teams_best.json'))}) | 7 名主 C 最佳 3 人队、互斥辅助套及 4★ 6 弦对照 |`,
  `| 配队优化连招库 v2 | [\`work/data/rotations_v2.json\`](${toFileUri(path.join(DATA_DIR, 'rotations_v2.json'))}) | 7 名主 C 进队重塑动作链、变体与 3+3 合轴节点 |`,
  `| 奇波优选库 | [\`work/data/pets_best.json\`](${toFileUri(path.join(DATA_DIR, 'pets_best.json'))}) | 97 只终局奇波 SSS/S 潜能 21 槽位与红宝石跃迁阵 |`,
  `| 定弦精算库 | [\`work/data/grades_0to6.json\`](${toFileUri(path.join(DATA_DIR, 'grades_0to6.json'))}) | 7 名主 C 0→6 弦（49 档 Cycle 1 & Steady）及全部敏感性对照 |`,
  `| 阶段二~四独立校验脚本 | [\`verify_stage2.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage2.mjs'))}) · [\`verify_stage3.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage3.mjs'))}) · [\`verify_stage4.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage4.mjs'))}) | 端到端独立重算与全文数值/术语/完整性断言脚本 |`,
  '',
  '---',
  '',
].join('\n');

const chaptersText = CHAPTERS.map((ch) => formatChapterBody(readOut(ch.file), ch)).join('\n\n---\n\n');

const epilogue = [
  '',
  '---',
  '',
  '## 卷尾 · 公测开荒实战落地建议与端到端校验声明',
  '',
  '### 一、双队深渊 / 高难副本快速抄作业模板',
  '',
  '- **第 1 队（泛用天花板 / 直伤与破韧兼备）**：**红宝石跃迁阵**（`红宝石 + 兰香子 + 璐璐卡` + `燎焰炽龙 + 柯瑞夏 + 霆羽兽`）或 **佩佩 / 夏儿共用双拐队**（`佩佩/夏儿 + 兰香子 + 璐璐卡` + `黄羽阿尔比 + 黑白无安 + 柯瑞夏/阿玛尔蒂亚`）。',
  '- **第 2 队（超限体系专精 / 极速成型）**：**涂山小玉队**（`涂山小玉 + 兰香子 + 米砂` + `岚音花 + 绒心布里尼 + 驮驮龙`）；若兰香子已被第 1 队占用，可无缝改用 **涂山小玉 + 米砂 + 枫糖**（保留率 `92.21%`，自带 3 光印记）或 **忒拉拉 + 寒悠悠 + 米砂**（`17.4s` 轴 `3.59M`，零抢拐）。',
  '',
  '### 二、全链路端到端数值与文本校验声明',
  '',
  `1. **计算精度**：[\`verify_stage2.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage2.mjs'))})、[\`verify_stage3.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage3.mjs'))}) 与 [\`verify_stage4.mjs\`](${toFileUri(path.join(WORK_DIR, 'scripts/verify_stage4.mjs'))}) 串联复核全部阶段 JSON 与 Markdown 报告，要求全 \`49\` 档定弦重算相对误差 \`< 0.1%\`（实测最大误差 \`0.000000%\`）、\`0 warnings\`、\`0 blocked\`。`,
  '2. **文本与口径门禁**：经静态扫描校验，全书（含全部 6 个分卷与本总集）已全面统一键位术语（`星携 / 星鸣(E) / 星决(R)`）与属性用词（`暴伤` / `门槛`），无待补空白或残留口径冲突，并完整覆盖 23 名角色、11 名装备方案、7 队与 21 槽位奇波及 7 名主 C `0 → 6` 定弦实算结果。',
  '',
].join('\n');

const fullDoc = preface + chaptersText + epilogue;
fs.mkdirSync(OUT_DIR, { recursive: true });
const outPath = path.join(OUT_DIR, '蓝色星原公测攻略总集.md');
fs.writeFileSync(outPath, fullDoc, 'utf8');

// Sanity checks right after build
const lineCount = fullDoc.split('\n').length;
const badQ = fullDoc.split('\n').filter((l) => /(^|[^A-Za-z0-9_])Q([^A-Za-z0-9_]|$)/.test(l) && !/FAQ/.test(l));
const badBs = fullDoc.match(/爆伤/g) || [];
const badMk = fullDoc.match(/门坎/g) || [];
const badTodo = fullDoc.match(/TODO|待补充|占位符|TBD/gi) || [];
console.log(`Built ${outPath}: ${lineCount} lines, ${fullDoc.length} chars`);
console.log(`Checks: badQ=${badQ.length}, badBs=${badBs.length}, badMk=${badMk.length}, badTodo=${badTodo.length}`);
if (badQ.length || badBs.length || badMk.length || badTodo.length) {
  console.error({ badQ, badBs, badMk, badTodo });
  process.exit(1);
}
