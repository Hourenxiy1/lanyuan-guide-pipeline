import fs from 'node:fs';
import path from 'node:path';
import {
  loadWikiData,
  calcRotationDamage,
  calculateBaseStats4874,
} from './calc_engine.mjs';
import { WORK_DIR } from './paths.mjs';
const data = loadWikiData();
const rotationsData = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));

const TARGET_11 = [
  '101010', '103002', '109001', '107001', '108001', // 猛攻 5
  '101008', '109002', // 爆发 2
  '107003', '111001', '112001', '199003', // 破坏 4
];
const BREAKER_IDS = new Set(['107003', '111001', '112001', '199003']);

// 红宝石新增实测机制变体轴：星携技消耗1枚雷印记触发天赋获12发弹药 -> 3套12连段强化普攻
const RUBY_3MAG_ROTATION = {
  rotationId: '103002_entry_thunder_3mag',
  name: '入场吃雷3弹匣变体轴（星携消1雷获12弹→12连→重击+E消1火获12弹→12连→R消1火1雷无限弹药→12连）',
  cycleDurationSec: 19.5,
  actions: [
    { step: 1, timeRangeSec: [0, 1.4], actionType: '星携技', skillId: '10300221', segmentLabel: '星携技·入场(消1雷→实测获12发弹药)', baseMultiplierPct: 504, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: { '雷': 1 }, marksGenerated: {} },
    { step: 2, timeRangeSec: [1.4, 5.8], actionType: '普攻', skillId: '10300201', segmentLabel: '第1波强化普攻12连段', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 3, timeRangeSec: [5.8, 6.4], actionType: '重击', skillId: '10300201', segmentLabel: '重击(装弹+产1火印记)', baseMultiplierPct: 0, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '火': 1 } },
    { step: 4, timeRangeSec: [6.4, 7.6], actionType: '星鸣技', skillId: '10300212', segmentLabel: '星鸣技(消1火→+12弹)', baseMultiplierPct: 300.3, element: '火', hits: 7, repeat: 1, overloadMarksConsumed: { '火': 1 }, marksGenerated: {} },
    { step: 5, timeRangeSec: [7.6, 12.0], actionType: '普攻', skillId: '10300201', segmentLabel: '第2波强化普攻12连段', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 6, timeRangeSec: [12.0, 12.6], actionType: '重击', skillId: '10300201', segmentLabel: '重击(第2次产1火印记)', baseMultiplierPct: 0, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '火': 1 } },
    { step: 7, timeRangeSec: [12.6, 15.1], actionType: '星决技', skillId: '10300213', segmentLabel: '星决技(消1火1雷→无限弹药满红温)', baseMultiplierPct: 2545, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: { '火': 1, '雷': 1 }, marksGenerated: {} },
    { step: 8, timeRangeSec: [15.1, 19.5], actionType: '普攻', skillId: '10300201', segmentLabel: '第3波强化普攻12连段(无限弹药)', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  ],
};

// 角色自身天赋在默认轴中的稳态层数
function getHeroSelfStacks(heroId) {
  switch (heroId) {
    case '101010': return { '101010:10101061:攻击提高:all': 4 }; // 4层满叠(+16% ATK)
    case '103002': return {
      'auto:hero:103002:10300261:damage:ATK:all': 6, // 满6层红温(+24%普攻)
      'auto:hero:103002:10300261:critRate:ATK:all': 6, // 满6层红温(+24%暴击)
    };
    case '101008': return { 'auto:hero:101008:10100861:penetration:ATK:all': 3 }; // 强化重击叠满3层(+24%防穿)
    case '111001': return { '111001:11100161:追击暴伤:all': 4 }; // 单轮追击约叠4层(附注6层上限)
    default: return {};
  }
}

// 评估灵子对指定角色/技能轴的实战有效性与禁用规则
function evaluateSoulEligibility(heroId, soulId, actions, opts = {}) {
  const actEls = new Set(actions.map((a) => a.element));
  const actTypes = new Set(actions.map((a) => a.actionType));
  const consEls = new Set();
  const genEls = new Set();
  let totalCons = 0;
  for (const a of actions) {
    for (const [el, c] of Object.entries(a.overloadMarksConsumed || {})) {
      if (c > 0) { consEls.add(el); totalCons += c; }
    }
    for (const [el, c] of Object.entries(a.marksGenerated || {})) {
      if (c > 0) genEls.add(el);
    }
  }
  const hasAnyOverload = totalCons > 0;
  const disabledSeries = [];
  const effectStacks = {};
  let valid = true;
  let note = '';

  switch (String(soulId)) {
    case '10021': { // 修行中：造成地伤后光+25%；造成光伤后重击+20%
      if (!actEls.has('地') && !actEls.has('光')) { valid = false; note = '无地伤与光伤无法触发'; }
      else if (!actEls.has('地')) {
        // 夏儿：无地伤，光伤+25%无法触发；仅保留重击+20%
        effectStacks['soul:10021:0'] = 0;
        note = '无地伤，仅触发光伤后重击+20%(0精)/40%(满精)，不触发+25%光伤';
      } else {
        note = '地伤与光伤双条件全触发';
      }
      break;
    }
    case '10071': { // 羽夜的思念：拥有>=2水印记或光印记时重击暴击+10%重击伤+20%
      if (heroId === '101008') {
        if (!opts.allowTeamMarks) {
          valid = false;
          note = '佩佩0弦仅产地印记，单人无水/光印记无法触发；进水/光队可触发';
        } else {
          note = '需水/光队友供>=2枚水/光印记触发';
        }
      } else if (heroId === '109002') {
        // 夏儿自产1水+1光(不同属性各1枚)，注意文本是"拥有2枚及以上水印记或光印记"
        if (!opts.allowTeamMarks) {
          valid = false;
          note = '夏儿单轮仅自产1水+1光(同属性不足2枚)，单人严格口径不触发；若队友补同色>=2水/光则常驻触发';
        } else {
          note = '需队友补足同色>=2枚水/光印记触发';
        }
      }
      break;
    }
    case '10037': // 厨房的秘密：星鸣技超限+7.5%叠3层(单轮1-2次E稳态2层)
      effectStacks[`soul:10037:0`] = heroId === '101010' ? 2 : 2;
      note = '按实战稳态2层计(长轴或高E频可满3层)';
      break;
    case '10044': // 狩猎姿态：造成火或风超限伤害后火伤+15%
      if (!hasAnyOverload || (!consEls.has('火') && !consEls.has('风'))) {
        valid = false; note = '未造成火/风超限伤害，无法触发';
      }
      break;
    case '10078': // 星晚的追忆：拥有>=2雷印记时E/R+13.5%
      if (heroId === '109001') note = '末音自产4雷稳定满足>=2雷印记';
      else if (heroId === '103002') {
        if (!opts.allowTeamMarks) { valid = false; note = '红宝石单人0雷印记不可触发；且消耗雷后剩余不足2枚'; }
        else { valid = false; note = '红宝石随打随消雷印记难以常驻>=2雷'; }
      } else { valid = false; note = '非雷印记输出者'; }
      break;
    case '10084': // 风语之愿：施放重击时超限+3%叠4层(6s短窗)
      if (!actTypes.has('重击') && !actTypes.has('特殊重击') && !actTypes.has('强化重击')) {
        valid = false; note = '轴内无重击动作';
      } else {
        effectStacks[`soul:10084:0`] = heroId === '101010' ? 3 : 2;
        note = '持续6s短窗口，按实战平均2~3层计';
      }
      break;
    case '10121': // 折纸寄情：普攻/重击/E/R各+5%风伤叠4层
      effectStacks[`soul:10121:0`] = (actTypes.has('普攻') ? 1 : 0) +
        (actTypes.has('重击') || actTypes.has('特殊重击') || actTypes.has('强化重击') ? 1 : 0) +
        (actTypes.has('星鸣技') ? 1 : 0) + (actTypes.has('星决技') ? 1 : 0);
      if (effectStacks[`soul:10121:0`] === 0) valid = false;
      note = `按轴内触发种类计 ${effectStacks['soul:10121:0']}/4 层`;
      break;
    case '10122': { // 花之舞：风/光超限->超限强度+20%；普攻/E/R->花舞3层超限会心
      effectStacks[`soul:10122:1`] = 3;
      const hasWindOrLightOverload = consEls.has('风') || consEls.has('光');
      if (!hasWindOrLightOverload) {
        // 红宝石只消火/雷，末音消雷/风(有风可触发！)，忒拉拉消火/风(有风可触发！)，西芙莉雅消木/风(有风可触发！)，小玉消风/光(全触发！)
        disabledSeries.push(`soul-effect:${heroId}:10122:0`);
        // Note: calc_engine sets series `soul:10122` for both buffs! If we want to disable only overloadPercent we should pass effectStacks[`soul:10122:0`] = 0!
        effectStacks[`soul:10122:0`] = 0;
        note = '未消耗风/光印记，+20%超限强度不触发，仅触发3层花舞超限会心';
      } else {
        note = '可消耗风/光印记，+20%超限强度与3层花舞全触发';
      }
      break;
    }
    case '10123': // 桃芳春笺：造成风超限后风伤+10%
      if (!consEls.has('风')) { valid = false; note = '轴内未触发风超限'; }
      break;
    case '10154': { // 月下秘仪：消耗火印记普攻暴击+10%；普攻叠5层普攻暴伤+6%
      effectStacks[`soul:10154:1`] = actTypes.has('普攻') ? 5 : 0;
      if (!consEls.has('火')) {
        effectStacks[`soul:10154:0`] = 0;
        note = '未消耗火印记，普攻暴击+10%不触发，仅吃普攻暴伤5层';
      } else {
        note = '消耗火印记+高频普攻，双词条全吃满';
      }
      break;
    }
    case '10155': // 恶作剧前奏：普攻命中叠5层火伤
      if (!actTypes.has('普攻')) { valid = false; note = '无普攻'; }
      else { effectStacks[`soul:10155:0`] = 5; }
      break;
    case '10218': // 点滴积累：每秒1层最多5层(+16% ATK)
      effectStacks[`soul:10218:0`] = 5;
      break;
    case '10219': // 迫不及待：每消耗2枚印记超限+10%
      if (totalCons < 2) { valid = false; note = '消耗印记不足2枚'; }
      break;
    case '10221': { // 利箭锋芒：普攻+重击+E+R全有才触发+16%全伤
      const hasN = actTypes.has('普攻');
      const hasH = actTypes.has('重击') || actTypes.has('特殊重击') || actTypes.has('强化重击');
      const hasE = actTypes.has('星鸣技');
      const hasR = actTypes.has('星决技');
      if (!(hasN && hasH && hasE && hasR)) {
        valid = false;
        note = `缺少触发键位(普=${hasN},重=${hasH},E=${hasE},R=${hasR})`;
      }
      break;
    }
    case '10237': // 碧水激浪：暴击叠3层+15%全伤
      effectStacks[`soul:10237:0`] = 3;
      break;
    case '10239': // 猛攻对决：拥有>=3枚印记超限+15%(不足3枚8s后消失)
      if (!hasAnyOverload) { valid = false; note = '无超限消耗'; }
      else note = '需保持>=3印记(单人缺外部印记时覆盖率受限，进队可稳)';
      break;
    case '10248': // 精打细算：重击叠4层地伤(5s)
      if (!actTypes.has('重击') && !actTypes.has('特殊重击') && !actTypes.has('强化重击')) { valid = false; note = '无重击'; }
      else { effectStacks[`soul:10248:0`] = 4; }
      break;
    case '10130': // 女仆的疗养日：造成雷伤时重击+12%
      if (!actEls.has('雷')) { valid = false; note = '无雷属性伤害'; }
      break;
    case '10094': // 陪伴：星鸣技后重击+12.5%(15s)
    case '10098': // 此身为枪：重击后重击+8.6%(4s)
      if (!actTypes.has('重击') && !actTypes.has('特殊重击') && !actTypes.has('强化重击')) {
        valid = false; note = '无重击动作';
      }
      break;
    default:
      break;
  }

  return { valid, disabledSeries, effectStacks, note };
}

// 准备装备库（5星 Lv15 6星 传奇）
const eq5 = data.loadout.equipment.filter((e) => e.rarityLabel === '5星');
const weapons5 = eq5.filter((e) => e.slot === 1).map((w) => ({ id: w.id, name: w.name, level: 15, star: 6, quality: 5, raw: w }));
const armorBySetSlot = {};
for (const e of eq5.filter((x) => x.slot >= 2)) {
  const sid = String(e.set?.id);
  if (!armorBySetSlot[sid]) armorBySetSlot[sid] = { 2: [], 3: [], 4: [], 5: [] };
  armorBySetSlot[sid][e.slot].push(e);
}
const setIds = Object.keys(armorBySetSlot);

// 构造全部 102 种 4件套组合
const all4pcCombos = [];
for (const sid of setIds) {
  const s = armorBySetSlot[sid];
  const sName = data.setsById.get(sid).name;
  for (const p2 of s[2]) {
    for (const p3 of s[3]) {
      for (const p4 of s[4]) {
        for (const p5 of s[5]) {
          all4pcCombos.push({
            type: '4pc',
            setIds: [sid],
            setLabel: `${sName}(4)`,
            slots: [p2, p3, p4, p5],
          });
        }
      }
    }
  }
}

// 构造全部 2514 种 2+2 混搭组合
const all22Combos = [];
const slotPairs = [[2, 3], [2, 4], [2, 5], [3, 4], [3, 5], [4, 5]];
for (let i = 0; i < setIds.length; i++) {
  for (let j = i + 1; j < setIds.length; j++) {
    const sidA = setIds[i];
    const sidB = setIds[j];
    const nameA = data.setsById.get(sidA).name;
    const nameB = data.setsById.get(sidB).name;
    for (const sp of slotPairs) {
      const spB = [2, 3, 4, 5].filter((x) => !sp.includes(x));
      const mapA = {};
      for (const p1 of armorBySetSlot[sidA][sp[0]]) {
        for (const p2 of armorBySetSlot[sidA][sp[1]]) {
          for (const p3 of armorBySetSlot[sidB][spB[0]]) {
            for (const p4 of armorBySetSlot[sidB][spB[1]]) {
              const slots = [p1, p2, p3, p4].sort((a, b) => a.slot - b.slot);
              all22Combos.push({
                type: '2+2',
                setIds: [sidA, sidB],
                setLabel: `${nameA}(2)+${nameB}(2)`,
                slots,
              });
            }
          }
        }
      }
    }
  }
}
console.log(`Loaded ${weapons5.length} 5★ weapons, ${all4pcCombos.length} 4pc combos, ${all22Combos.length} 2+2 combos.`);

function runEval(heroId, rotation, weapon, armorCombo, soulObj, soulGrade, elig, extraOpts = {}) {
  const selfStacks = getHeroSelfStacks(heroId);
  const equipment = [
    { id: weapon.id, level: 15, star: 6, quality: 5 },
    ...armorCombo.slots.map((s) => ({ id: s.id, level: 15, star: 6, quality: 5 })),
  ];
  const res = calcRotationDamage(data, {
    heroId,
    ruleMode: '3217420',
    grade: 0,
    actions: rotation.actions.map((a) => ({ ...a, broken: extraOpts.broken ?? a.broken ?? false })),
    cycleDurationSec: rotation.cycleDurationSec,
    initialMarks: extraOpts.initialMarks || { 火: 5, 水: 5, 风: 5, 雷: 5, 地: 5, 木: 5, 冰: 5, 光: 5, 暗: 5 },
    computeImpacts: false,
    loadoutConfig: {
      equipment,
      soul: soulObj ? { id: soulObj.id, level: soulObj.maxLevel, grade: soulGrade } : undefined,
      effectStacks: { ...selfStacks, ...elig.effectStacks, ...(extraOpts.extraStacks || {}) },
      disabledSeries: elig.disabledSeries,
    },
  });
  return {
    expected: res.totals.expected,
    dps: res.dps,
    baseExpected: res.totals.baseExpected,
    overloadExpected: res.totals.overloadExpected,
    overloadSharePct: res.totals.overloadDamageSharePct,
    breakValue: res.totals.breakValue,
    atk: res.state.panel.atk,
    critRatePct: res.state.panel.critRatePct,
    critDamagePct: res.state.panel.critDamagePct,
    overload: res.state.panel.overload,
    overloadCritRatePct: res.state.panel.overloadCritRatePct,
  };
}

function optimizeForHeroAndRotation(heroId, rotation, labelSuffix = '') {
  const heroObj = data.loadout.heroes[heroId];
  const det = data.heroDetails[heroId];
  // 筛选匹配职业的 4星/5星 灵子（含通用4星/5星）
  const candSouls = data.loadout.souls.filter(
    (s) => s.rarityLabel !== '3星' && (s.profession === '0' || s.profession === heroObj.profession)
  );

  const soulEntries = candSouls.map((s) => ({
    soul: s,
    elig: evaluateSoulEligibility(heroId, s.id, rotation.actions, { allowTeamMarks: false }),
  })).filter((x) => x.elig.valid);

  // 阶段 I：在基准防具(第一个4pc，如昂扬或长空)下扫 16 武器 x 全部合法灵子(0精)
  const baseArmor = all4pcCombos.find((c) => c.setIds[0] === '10') || all4pcCombos[0];
  const baseSoul = soulEntries.find((x) => x.soul.rarityLabel === '5星') || soulEntries[0];

  const weaponScan = weapons5.map((w) => {
    const r = runEval(heroId, rotation, w, baseArmor, baseSoul.soul, 0, baseSoul.elig);
    return { weaponId: w.id, weaponName: w.name, expected: r.expected, dps: r.dps };
  }).sort((a, b) => b.expected - a.expected);

  const topWeaponObj = weapons5.find((w) => w.id === weaponScan[0].weaponId);

  const soulScan0 = soulEntries.map(({ soul, elig }) => {
    const r0 = runEval(heroId, rotation, topWeaponObj, baseArmor, soul, 0, elig);
    const r4 = runEval(heroId, rotation, topWeaponObj, baseArmor, soul, 4, elig);
    return {
      soulId: soul.id,
      soulName: soul.name,
      rarity: soul.rarityLabel,
      profession: soul.professionName,
      note: elig.note,
      expectedG0: r0.expected,
      dpsG0: r0.dps,
      expectedG4: r4.expected,
      dpsG4: r4.dps,
    };
  }).sort((a, b) => b.expectedG0 - a.expectedG0);

  const topSoulEntry = soulEntries.find((x) => x.soul.id === soulScan0[0].soulId);

  // 阶段 II：在 Top-1 武器 + Top-1 灵子上穷举全部 102 套 4pc 与 2,514 套 2+2
  const eval4pc = all4pcCombos.map((c) => {
    const r = runEval(heroId, rotation, topWeaponObj, c, topSoulEntry.soul, 0, topSoulEntry.elig);
    return { combo: c, ...r };
  }).sort((a, b) => b.expected - a.expected);

  const eval22 = all22Combos.map((c) => {
    const r = runEval(heroId, rotation, topWeaponObj, c, topSoulEntry.soul, 0, topSoulEntry.elig);
    return { combo: c, ...r };
  }).sort((a, b) => b.expected - a.expected);

  // 按套装去重取 Top-10 4pc（每套取最优单件组合）与 Top-10 2+2（每对套装取最优单件组合）
  const bestPerSet4pc = [];
  const seen4 = new Set();
  for (const item of eval4pc) {
    const k = item.combo.setIds[0];
    if (!seen4.has(k)) { seen4.add(k); bestPerSet4pc.push(item); }
  }
  const bestPerPair22 = [];
  const seen22 = new Set();
  for (const item of eval22) {
    const k = item.combo.setIds.join('+');
    if (!seen22.has(k)) { seen22.add(k); bestPerPair22.push(item); }
  }

  // 阶段 III：对 Top-6 4pc + Top-6 2+2 方案，交叉全量 16 武器 x Top-6 灵子(0精 & 满精) 确认全局联合最优
  const topArmors = [...bestPerSet4pc.slice(0, 6), ...bestPerPair22.slice(0, 6)].map((x) => x.combo);
  const topSoulIds = new Set([
    ...soulScan0.slice(0, 6).map((x) => x.soulId),
    ...[...soulScan0].sort((a, b) => b.expectedG4 - a.expectedG4).slice(0, 4).map((x) => x.soulId),
  ]);
  const topSouls = soulEntries.filter((x) => topSoulIds.has(x.soul.id));

  let globalBest4pc = null;
  let globalBest22 = null;
  const crossTop4pcBySet = new Map();
  const crossTop22ByPair = new Map();

  for (const w of weapons5) {
    for (const arm of topArmors) {
      for (const se of topSouls) {
        const r0 = runEval(heroId, rotation, w, arm, se.soul, 0, se.elig);
        const rec = {
          weaponId: w.id,
          weaponName: w.name,
          setType: arm.type,
          setIds: arm.setIds,
          setLabel: arm.setLabel,
          armorSlotIds: arm.slots.map((s) => s.id),
          armorSlotNames: arm.slots.map((s) => s.name),
          soulId: se.soul.id,
          soulName: se.soul.name,
          soulNote: se.elig.note,
          ...r0,
        };
        if (arm.type === '4pc') {
          if (!globalBest4pc || rec.expected > globalBest4pc.expected) globalBest4pc = rec;
          const k = arm.setIds[0];
          if (!crossTop4pcBySet.has(k) || rec.expected > crossTop4pcBySet.get(k).expected) crossTop4pcBySet.set(k, rec);
        } else {
          if (!globalBest22 || rec.expected > globalBest22.expected) globalBest22 = rec;
          const k = arm.setIds.join('+');
          if (!crossTop22ByPair.has(k) || rec.expected > crossTop22ByPair.get(k).expected) crossTop22ByPair.set(k, rec);
        }
      }
    }
  }

  // 在全局最优 4件套 / 2+2 确定后，重算该套装下的全部 16 武器榜与全部合法灵子 0精/满精榜
  const refArmForTables = (globalBest22.expected > globalBest4pc.expected * 1.05 ? globalBest22 : globalBest4pc);
  const refComboObj = topArmors.find((c) => c.slots.map((s) => s.id).join(',') === refArmForTables.armorSlotIds.join(','));
  const refWeaponObj = weapons5.find((w) => w.id === refArmForTables.weaponId);
  const refSoulEntry = soulEntries.find((x) => x.soul.id === refArmForTables.soulId);

  const finalWeaponRank = weapons5.map((w) => {
    const r = runEval(heroId, rotation, w, refComboObj, refSoulEntry.soul, 0, refSoulEntry.elig);
    return { weaponId: w.id, weaponName: w.name, expected: r.expected, dps: r.dps, breakValue: r.breakValue };
  }).sort((a, b) => b.expected - a.expected);

  const finalSoulRank = soulEntries.map(({ soul, elig }) => {
    const r0 = runEval(heroId, rotation, refWeaponObj, refComboObj, soul, 0, elig);
    const r4 = runEval(heroId, rotation, refWeaponObj, refComboObj, soul, 4, elig);
    return {
      soulId: soul.id, soulName: soul.name, rarity: soul.rarityLabel, note: elig.note,
      expectedG0: r0.expected, dpsG0: r0.dps,
      expectedG4: r4.expected, dpsG4: r4.dps,
    };
  });
  const soulRankG0 = [...finalSoulRank].sort((a, b) => b.expectedG0 - a.expectedG0);
  const soulRankG4 = [...finalSoulRank].sort((a, b) => b.expectedG4 - a.expectedG4);

  const diff22vs4pcPct = ((globalBest22.expected - globalBest4pc.expected) / globalBest4pc.expected) * 100;
  const use22ByRuleA = diff22vs4pcPct > 5;

  const out = {
    heroId,
    heroName: det.title,
    profession: heroObj.professionName,
    rotationId: rotation.rotationId + labelSuffix,
    cycleDurationSec: rotation.cycleDurationSec,
    ruleA: {
      best4pc: globalBest4pc,
      best22: globalBest22,
      diff22vs4pcPct: Number(diff22vs4pcPct.toFixed(2)),
      selectedType: use22ByRuleA ? '2+2' : '4pc',
      selected: use22ByRuleA ? globalBest22 : globalBest4pc,
    },
    top4pcSets: [...crossTop4pcBySet.values()].sort((a, b) => b.expected - a.expected),
    top22Pairs: [...crossTop22ByPair.values()].sort((a, b) => b.expected - a.expected),
    weaponRankTop5: finalWeaponRank.slice(0, 5),
    soulRankG0Top6: soulRankG0.slice(0, 6),
    soulRankG4Top5: soulRankG4.slice(0, 5),
    soulRankFlippedAtG4: soulRankG0[0]?.soulId !== soulRankG4[0]?.soulId,
    weaponRankNoDodgeTop3: weapons5.map((w) => {
      const r = runEval(heroId, rotation, w, refComboObj, refSoulEntry.soul, 0, refSoulEntry.elig, {
        extraStacks: { [`equipment:${heroId}:skill:1020:stacks`]: 0 },
      });
      return { weaponId: w.id, weaponName: w.name, expected: r.expected };
    }).sort((a, b) => b.expected - a.expected).slice(0, 3),
  };

  if (heroId === '101008') {
    const ang4Combo = all4pcCombos.filter((c) => c.setIds[0] === '10');
    let bestAngBroken = null;
    for (const c of ang4Combo) {
      const r = runEval(heroId, rotation, refWeaponObj, c, refSoulEntry.soul, 0, refSoulEntry.elig, { broken: true });
      if (!bestAngBroken || r.expected > bestAngBroken.expected) bestAngBroken = { setLabel: c.setLabel, expected: r.expected };
    }
    const r22Broken = runEval(heroId, rotation, refWeaponObj, refComboObj, refSoulEntry.soul, 0, refSoulEntry.elig, { broken: true });
    out.peipeiBrokenSensitivity = {
      ang4BrokenExpected: bestAngBroken.expected,
      best22BrokenExpected: r22Broken.expected,
      diff22vsAng4BrokenPct: Number((((r22Broken.expected - bestAngBroken.expected) / bestAngBroken.expected) * 100).toFixed(2)),
    };
  }

  // 针对爆发位补充队友供印记下的 10071 羽夜的思念 敏感性
  if (heroId === '101008' || heroId === '109002') {
    const s10071 = data.soulsById.get('10071');
    const elig71 = evaluateSoulEligibility(heroId, '10071', rotation.actions, { allowTeamMarks: true });
    const r0 = runEval(heroId, rotation, refWeaponObj, refComboObj, s10071, 0, elig71);
    const r4 = runEval(heroId, rotation, refWeaponObj, refComboObj, s10071, 4, elig71);
    out.soul10071WithTeamMarks = {
      note: elig71.note,
      expectedG0: r0.expected,
      expectedG4: r4.expected,
      vsCurrentTopG0Pct: Number((((r0.expected - soulRankG0[0].expectedG0) / soulRankG0[0].expectedG0) * 100).toFixed(2)),
    };
  }

  // 针对破坏位额外输出：实战功能定位（14隙间锐影 / 13摧锋 / 11行旅磨锋 / 12陷阵勇志 + 破坏团队灵子）
  if (BREAKER_IDS.has(heroId)) {
    const funcSetIds = ['14', '13', '11', '12'];
    const breakerTeamSouls = ['10147', '10076', '10238', '10255', '10252'].map((id) => data.soulsById.get(id)).filter(Boolean);
    const funcCandidates = [];
    for (const fSid of funcSetIds) {
      const fArm = eval4pc.find((x) => x.combo.setIds[0] === fSid)?.combo;
      if (!fArm) continue;
      for (const bs of breakerTeamSouls) {
        // 选最优回能武器 vs 最优输出武器
        const erWeapons = weapons5.filter((w) => (w.raw.attributeNames || []).some((n) => n.includes('能量')));
        const candWs = [finalWeaponRank[0], ...erWeapons.slice(0, 3)].map((x) => weapons5.find((w) => w.id === (x.weaponId || x.id))).filter(Boolean);
        const uniqWs = [...new Map(candWs.map((w) => [w.id, w])).values()];
        for (const fw of uniqWs) {
          const r0 = runEval(heroId, rotation, fw, fArm, bs, 0, { disabledSeries: [], effectStacks: {} });
          funcCandidates.push({
            setId: fSid,
            setName: data.setsById.get(fSid).name,
            armorSlotIds: fArm.slots.map((s) => s.id),
            armorSlotNames: fArm.slots.map((s) => s.name),
            weaponId: fw.id,
            weaponName: fw.name,
            soulId: bs.id,
            soulName: bs.name,
            expectedG0: r0.expected,
            dpsG0: r0.dps,
            breakValue: r0.breakValue,
            vsPureDpsPct: Number((((r0.expected - out.ruleA.selected.expected) / out.ruleA.selected.expected) * 100).toFixed(2)),
          });
        }
      }
    }
    // 按套装保留各自高破韧+高输出代表
    const bySetFunc = {};
    for (const c of funcCandidates) {
      if (!bySetFunc[c.setId] || c.breakValue > bySetFunc[c.setId].maxBreak.breakValue) {
        bySetFunc[c.setId] = bySetFunc[c.setId] || {};
        bySetFunc[c.setId].maxBreak = c;
      }
      if (!bySetFunc[c.setId].maxDps || c.expectedG0 > bySetFunc[c.setId].maxDps.expectedG0) {
        bySetFunc[c.setId].maxDps = c;
      }
    }
    out.breakerFunctionalSummary = bySetFunc;
  }

  return out;
}

const tStart = Date.now();
const results = {};
for (const hid of TARGET_11) {
  const r = rotationsData.heroes[hid];
  const defRot = r.rotations.find((x) => x.isDefault) || r.rotations[0];
  console.log(`Optimizing ${hid} ${r.heroName}...`);
  results[hid] = optimizeForHeroAndRotation(hid, defRot);
  if (hid === '103002') {
    console.log(`Optimizing 103002 红宝石 (3-mag thunder entry variant)...`);
    results['103002_entry_thunder_3mag'] = optimizeForHeroAndRotation('103002', RUBY_3MAG_ROTATION);
  }
}

const outputObj = {
  generatedAt: new Date().toISOString(),
  ruleMode: '3217420',
  baseline: 'Lv.100 满临阶满技能满好感 0弦 | 装备Lv.15 6星 传奇 | 灵子Lv.100 0精(附满精对照) | 标准木桩Lv.100 DEF=1000',
  elapsedMs: Date.now() - tStart,
  heroes: results,
};

const outPath = path.join(WORK_DIR, 'data/equip_candidates.json');
fs.writeFileSync(outPath, JSON.stringify(outputObj, null, 2), 'utf8');
console.log(`Done in ${outputObj.elapsedMs} ms! Saved to ${outPath}`);

// Print concise summary
for (const [k, v] of Object.entries(results)) {
  const s = v.ruleA.selected;
  console.log(
    `  ${k} ${v.heroName}: [${v.ruleA.selectedType}] ${s.setLabel} | W=${s.weaponName} | S=${s.soulName} | Exp=${Math.round(s.expected)} (DPS=${Math.round(s.dps)}) | 2+2 vs 4pc=${v.ruleA.diff22vs4pcPct}% | flipAtG4=${v.soulRankFlippedAtG4}`
  );
}
