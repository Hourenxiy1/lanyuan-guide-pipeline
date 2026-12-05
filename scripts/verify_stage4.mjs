import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  loadWikiData,
  calcRotationDamage,
  calcSinglePartDamage,
  calculateBaseStats4874,
  createStandardEnemy,
} from './calc_engine.mjs';
import { WORK_DIR } from './paths.mjs';

function assert(cond, msg) {
  if (!cond) throw new Error(`[STAGE4 VERIFY FAIL] ${msg}`);
}

console.log('=== Step 1: Re-running verify_stage2.mjs & verify_stage3.mjs ===');
execFileSync('node', [path.join(WORK_DIR, 'scripts/verify_stage2.mjs')], { stdio: 'inherit' });
execFileSync('node', [path.join(WORK_DIR, 'scripts/verify_stage3.mjs')], { stdio: 'inherit' });

console.log('\n=== Step 2: Independent Verification of 49 Tiers (grades_0to6.json) ===');
const data = loadWikiData();
const teamsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/teams_best.json'), 'utf8'));
const petsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pets_best.json'), 'utf8'));
const rotationsV2 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v2.json'), 'utf8'));
const rotationsV1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const gradesJson = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/grades_0to6.json'), 'utf8'));

assert(gradesJson.ruleMode === '3217420', `Unexpected ruleMode: ${gradesJson.ruleMode}`);
const MAIN_7 = ['101010', '103002', '109001', '107001', '108001', '101008', '109002'];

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

const buildHeld = (marks) =>
  MARK_PASSIVE_RULES.filter(([el]) => (marks[el] || 0) > 0).map(([el, kind, val]) => ({
    id: `held:${el}:${kind}`,
    name: `${el}印记`,
    source: 'marks',
    scope: 'team',
    series: `mark:${el}`,
    group: `held:${el}:${kind}`,
    kind,
    value: val,
    basis: 'ATK',
    stacks: marks[el] || 0,
    maxStacks: 5,
  }));

function getBreakerChaseBuff(heroId) {
  switch (heroId) {
    case '107003': return { id: 'chase:107003', name: '阿比·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '111001': return { id: 'chase:111001', name: '法兰塔·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    case '112001': return { id: 'chase:112001', name: '姬瑟贝露·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '199003': return { id: 'chase:199003', name: '诺诺·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    default: return null;
  }
}

function expandActs(actions) {
  const out = [];
  for (const a of actions) {
    const rep = Math.max(1, Math.floor(a.repeat ?? 1));
    for (let r = 0; r < rep; r++) out.push(a);
  }
  return out;
}

function stepReeval(rotRes, grade, stepBuffFn) {
  const target = createStandardEnemy();
  const attacker = { raw: rotRes.state.combatRaw, level: rotRes.state.level, heroId: rotRes.state.heroId, grade };
  const wl = [...rotRes.state.buffSourceWhitelist, 'marks'];
  let burstBuffs = [];
  let totalExp = 0;
  for (let sIdx = 0; sIdx < rotRes.rows.length; sIdx++) {
    const row = rotRes.rows[sIdx];
    burstBuffs = burstBuffs.filter((b) => b.expires > row.time);
    const beforeMarks = row.beforeMarks || {};
    const consumed = row.consumedMarks || {};
    const workingMarks = { ...beforeMarks };
    for (const [el, c] of Object.entries(consumed)) workingMarks[el] = Math.max(0, (workingMarks[el] || 0) - c);
    const markBuffs = [...buildHeld(beforeMarks), ...burstBuffs.map((b) => b.buff)].map((b, idx) => ({ ...b, id: `${row.id}:${b.id}:${idx}` }));
    const extraMarkBuffs = [...buildHeld(workingMarks), ...burstBuffs.map((b) => b.buff)].map((b, idx) => ({ ...b, id: `${row.id}:extra:${b.id}:${idx}` }));
    const triggeredBurst = OVERLOAD_BURST_RULES.filter(([el]) => (consumed[el] || 0) > 0).map(([el, kind, val]) => ({
      id: `burst:${el}:${kind}`,
      name: `${el}超限后续增益`,
      source: 'marks',
      scope: ['水', '暗'].includes(el) ? 'enemy' : 'team',
      series: `mark:${el}`,
      group: `burst:${el}:${kind}`,
      kind,
      value: val,
      basis: 'ATK',
      stacks: consumed[el] || 0,
      maxStacks: 5,
    }));
    for (const tb of triggeredBurst) {
      if (['木', '雷'].some((el) => tb.group.startsWith(`burst:${el}:`))) {
        burstBuffs = burstBuffs.filter((b) => b.buff.group !== tb.group);
      } else {
        const prefix = tb.group;
        const existing = burstBuffs.filter((b) => b.buff.group.startsWith(`${prefix}:`));
        if (existing.length >= 5) burstBuffs = burstBuffs.filter((b) => b !== existing[0]);
        tb.group += `:${row.id}`;
      }
      burstBuffs.push({ buff: tb, expires: row.time + 15 });
    }
    const extraStepBuffs = stepBuffFn(sIdx).map((b) => ({
      source: 'manual', basis: 'ATK', stacks: 1, maxStacks: 1, scope: 'self', owner: rotRes.heroId, ...b,
    }));
    const fullPool = [...rotRes.state.availableBuffs, ...markBuffs, ...extraMarkBuffs, ...extraStepBuffs];
    for (const sub of row.subgroups) {
      const pRes = calcSinglePartDamage({ ...sub, buffs: [...sub.buffs, ...extraStepBuffs.map((b) => b.id)] }, attacker, fullPool, wl, target);
      totalExp += pRes.expected;
    }
  }
  return totalExp;
}

function independentRecompute(hid, grade, mode, customLoadout = null) {
  const t = teamsBest.teams[hid];
  const actLoad = customLoadout || t.activeLoadout;
  const pbi = petsBest.teams[hid];
  const rv = rotationsV2.heroes[hid].v2Primary;
  let actions = rv.actions.map((a) => ({ ...a }));
  const dur = rv.cycleDurationSec;
  const extraInitialMarks = {};
  const disabledSeries = [];
  const extraCustomBuffs = [];
  const mainExtraStacks = {};

  if (actLoad.soulId === '10122') { mainExtraStacks['soul:10122:1'] = 3; if (hid === '103002') mainExtraStacks['soul:10122:0'] = 0; }
  if (actLoad.soulId === '10154') mainExtraStacks['soul:10154:1'] = 5;
  if (actLoad.soulId === '10237') mainExtraStacks['soul:10237:0'] = 3;

  const pushB = (b) => extraCustomBuffs.push({ source: 'manual', basis: 'ATK', stacks: 1, maxStacks: 1, scope: 'self', owner: hid, alwaysOn: true, ...b });

  if (hid === '101010') {
    mainExtraStacks['101010:10101061:攻击提高:all'] = 4;
    if (grade >= 1 && mode === 'cycle1') disabledSeries.push('support-series:101010:grade:1:与君结缘增伤');
    if (grade >= 2) {
      pushB({ id: 'xy:g2:atk', name: 'G2天赋', kind: 'statPercent', value: 32 });
      actions = actions.map((a) => (a.step === 1 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 } } : a));
      if (grade <= 5) actions = actions.map((a) => (a.step === 1 ? { ...a, overloadMarksConsumed: { 风: 1 } } : a));
    }
    if (grade >= 4 && mode === 'steady') extraInitialMarks['光'] = 1;
    if (grade >= 6) {
      if (mode === 'cycle1') {
        disabledSeries.push('support-series:101010:grade:6:与君结缘超限增伤');
        disabledSeries.push('support-series:101010:grade:6:超限会心');
      }
      actions = actions.map((a) =>
        a.step === 3 || a.step === 5 || a.step === 8
          ? { ...a, overloadMarksConsumed: { 风: 2 }, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 }, consumeOptions: [{ element: '风', max: 2 }] }
          : a
      );
    }
  }
  if (hid === '103002') {
    mainExtraStacks['auto:hero:103002:10300261:damage:ATK:all'] = 6;
    mainExtraStacks['auto:hero:103002:10300261:critRate:ATK:all'] = 6;
    if (grade >= 1) {
      actions = actions.map((a) => (a.skillId === '10300201' && a.actionType === '普攻' ? { ...a, baseMultiplierPct: 2352 } : a));
      if (mode === 'cycle1') disabledSeries.push('auto-series:grade:103002:1');
    }
    if (grade >= 2 && mode === 'cycle1') disabledSeries.push('auto-series:grade:103002:2');
    if (grade >= 4) {
      disabledSeries.push('auto-series:grade:103002:4');
      if (mode === 'steady') {
        mainExtraStacks['auto:hero:103002:10300261:damage:ATK:all'] = 9;
        mainExtraStacks['auto:hero:103002:10300261:critRate:ATK:all'] = 9;
        pushB({ id: 'rb:g4:dmg', name: 'G4红温', kind: 'damage', value: 18 });
      }
    }
    if (grade >= 6) {
      actions = actions.map((a) => (a.skillId === '10300201' && a.actionType === '普攻' ? { ...a, baseMultiplierPct: Number((a.baseMultiplierPct * 1.15).toFixed(4)) } : a));
      disabledSeries.push('auto-series:grade:103002:6');
      if (mode === 'steady') pushB({ id: 'rb:g6:pen', name: 'G6穿防', kind: 'penetration', value: 30 });
    }
  }
  if (hid === '109001') {
    if (grade >= 2 && mode === 'cycle1') disabledSeries.push('auto-series:grade:109001:2');
    if (grade >= 4 && mode === 'steady') {
      pushB({ id: 'my:g4:el', name: 'G4雷', kind: 'element', element: '雷', value: 20 });
      pushB({ id: 'my:g4:wind', name: 'G4风', kind: 'element', element: '风', value: 20 });
    }
    if (grade >= 6) {
      disabledSeries.push('auto-series:grade:109001:6');
      if (mode === 'steady') {
        pushB({ id: 'my:g6:oc', name: 'G6会心', kind: 'overloadCrit', value: 20 });
        pushB({ id: 'my:g6:ovp', name: 'G6璀璨', kind: 'overloadPercent', value: 30 });
      }
    }
  }
  if (hid === '107001') {
    if (grade >= 1) {
      pushB({ id: 'sf:g1:od', name: 'G1超限', kind: 'overloadDamage', value: 12 });
      actions = actions.map((a) => (a.step === 2 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 } } : a));
    }
    if (grade >= 2 && mode === 'steady') pushB({ id: 'sf:g2:ov', name: 'G2风息', kind: 'overload', value: 150 });
    if (grade >= 4) {
      actions = actions.map((a) => (a.step === 7 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 木: 1 } } : a));
      actions.push({ step: 8, timeRangeSec: [dur, dur], actionType: '星决技', skillId: '10700113', segmentLabel: 'G4木超限', baseMultiplierPct: 0, element: '木', hits: 0, repeat: 1, overloadMarksConsumed: { 木: 1 }, marksGenerated: {} });
    }
    if (grade >= 6) {
      disabledSeries.push('auto-series:grade:107001:6');
      if (mode === 'steady') pushB({ id: 'sf:g6:oc', name: 'G6超限会心', kind: 'overloadCrit', value: 20 });
    }
  }
  if (hid === '108001') {
    if (grade >= 2) actions = actions.map((a) => (a.step === 5 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 } } : a));
    if (grade >= 4 && mode === 'cycle1') disabledSeries.push('auto-series:grade:108001:4');
    if (grade >= 6) {
      disabledSeries.push('auto-series:grade:108001:6');
      if (mode === 'steady') pushB({ id: 'tl:g6:ovp', name: 'G6炽腾', kind: 'overloadPercent', value: 12 });
    }
  }
  if (hid === '101008') {
    mainExtraStacks['auto:hero:101008:10100861:penetration:ATK:all'] = 3;
    if (grade >= 1 && mode === 'cycle1') {
      disabledSeries.push('support-series:101008:grade:1:减防');
      disabledSeries.push('support-series:101008:grade:1:自身攻击');
    }
    if (grade >= 2 && mode === 'cycle1') disabledSeries.push('auto-series:grade:101008:2');
    if (grade >= 6) actions = actions.map((a) => (a.actionType === '强化重击' ? { ...a, baseMultiplierPct: Number((a.baseMultiplierPct * 1.35).toFixed(4)) } : a));
  }
  if (hid === '109002') {
    if (grade >= 1) {
      disabledSeries.push('auto-series:grade:109002:1');
      pushB({ id: 'xe:g1:cr', name: 'G1重击暴击', kind: 'critRate', value: 10, categories: ['重击'] });
      actions = actions.map((a) =>
        a.actionType === '特殊重击'
          ? {
              ...a,
              components: [
                { name: '投枪', basis: 'ATK', ratio: a.baseMultiplierPct / a.hits, hits: a.hits, type: 'normal', element: '光', category: '重击', canCrit: true },
                { name: 'G1追击', basis: 'ATK', ratio: 200, hits: 1, type: 'normal', element: '光', category: '重击', canCrit: true },
              ],
            }
          : a
      );
    }
    if (grade >= 2) {
      if (mode === 'steady') pushB({ id: 'xe:g2:light', name: 'G2光伤', kind: 'element', element: '光', value: 10 });
      actions = actions.map((a) => (a.actionType === '特殊重击' ? { ...a, components: a.components.map((c) => ({ ...c, ratio: Number((c.ratio * 1.15).toFixed(6)) })) } : a));
    }
    if (grade >= 6) pushB({ id: 'xe:g6:brk', name: 'G6破韧伤', kind: 'damage', value: 20, requiresBroken: true });
  }

  const expandedActs = expandActs(actions);
  const stepBuffFn = mode !== 'cycle1' ? null : (sIdx) => {
    const step = expandedActs[sIdx].step;
    const sb = [];
    if (hid === '101010') {
      if (grade >= 1 && step >= 7) sb.push({ id: 'xy:g1:dmg', name: 'G1', kind: 'damage', value: 20 });
      if (grade >= 6 && step >= 2) sb.push({ id: 'xy:g6:oc', name: 'G6oc', kind: 'overloadCrit', value: 15 });
      if (grade >= 6 && step >= 7) sb.push({ id: 'xy:g6:od', name: 'G6od', kind: 'overloadDamage', value: 30 });
    }
    if (hid === '103002') {
      if (grade >= 1 && step >= 2) sb.push({ id: 'rb:g1:cd', name: 'G1', kind: 'critDamage', value: 20 });
      if (grade >= 2 && step >= 8) sb.push({ id: 'rb:g2:atk', name: 'G2', kind: 'statPercent', value: 10 });
      if (grade >= 4) {
        const stacks = step >= 7 ? 9 : 6;
        if (step >= 7) {
          sb.push({ id: 'rb:g4:rw_dmg', name: 'G4n', kind: 'damage', value: 12, categories: ['普攻'] });
          sb.push({ id: 'rb:g4:rw_cr', name: 'G4c', kind: 'critRate', value: 12 });
        }
        sb.push({ id: 'rb:g4:g_dmg', name: 'G4d', kind: 'damage', value: 2 * stacks });
      }
      if (grade >= 6) {
        const avgStacks = step <= 1 ? 0 : step === 2 ? 6.5 : step <= 4 ? 12 : step === 5 ? 18.5 : step <= 7 ? 24 : 30.5;
        if (avgStacks > 0) sb.push({ id: 'rb:g6:pen', name: 'G6p', kind: 'penetration', value: 0.6 * avgStacks });
      }
    }
    if (hid === '109001') {
      if (grade >= 2 && step >= 8) sb.push({ id: 'my:g2:ovp', name: 'G2', kind: 'overloadPercent', value: 20 });
      if (grade >= 4 && step >= 8) sb.push({ id: 'my:g4:el', name: 'G4e', kind: 'element', element: '雷', value: 20 });
      if (grade >= 4 && step >= 17) sb.push({ id: 'my:g4:wind', name: 'G4w', kind: 'element', element: '风', value: 20 });
      if (grade >= 6) {
        if (step >= 8) sb.push({ id: 'my:g6:oc', name: 'G6oc', kind: 'overloadCrit', value: 20 });
        const cuiStacks = step < 2 ? 0 : step < 8 ? 1 : step < 15 ? 2 : step <= 17 ? 3 : 1;
        if (cuiStacks > 0) sb.push({ id: 'my:g6:ovp', name: 'G6ovp', kind: 'overloadPercent', value: 10 * cuiStacks });
      }
    }
    if (hid === '107001') {
      if (grade >= 2 && step >= 5) sb.push({ id: 'sf:g2:ov', name: 'G2', kind: 'overload', value: 150 });
      if (grade >= 6 && step >= 5) {
        const stacks = step === 5 ? Math.min(4, Math.max(1, sIdx - 6 + 1)) : 4;
        sb.push({ id: 'sf:g6:oc', name: 'G6', kind: 'overloadCrit', value: 5 * stacks });
      }
    }
    if (hid === '108001') {
      if (grade >= 4 && step >= 3) sb.push({ id: 'tl:g4:pen', name: 'G4', kind: 'penetration', value: 20 });
      if (grade >= 6) {
        const stacks = step <= 2 ? 1 : step <= 4 ? 2 : 3;
        sb.push({ id: 'tl:g6:ovp', name: 'G6', kind: 'overloadPercent', value: 4 * stacks });
      }
    }
    if (hid === '101008') {
      if (grade >= 1 && step >= 2 && step <= 8) {
        sb.push({ id: 'pp:g1:def', name: 'G1d', kind: 'defenseReduction', value: 20, scope: 'enemy' });
        sb.push({ id: 'pp:g1:atk', name: 'G1a', kind: 'statPercent', value: 20 });
      }
      if (grade >= 2 && step <= 7) sb.push({ id: 'pp:g2:cr', name: 'G2', kind: 'critRate', value: 20 });
    }
    if (hid === '109002' && grade >= 2 && step >= 3) {
      sb.push({ id: 'xe:g2:light', name: 'G2', kind: 'element', element: '光', value: 10 });
    }
    return sb;
  };

  const initialMarks = {};
  for (const [el, cnt] of Object.entries(t.markClosure?.genPool || {})) initialMarks[el] = Math.min(5, cnt);
  for (const [el, cnt] of Object.entries(pbi.combinedExtraMarks || {})) initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  for (const [el, cnt] of Object.entries(extraInitialMarks)) initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  const genInRot = {};
  for (const a of actions) for (const [el, cnt] of Object.entries(a.marksGenerated || {})) genInRot[el] = (genInRot[el] || 0) + cnt;
  const uniqueElCount = new Set([...Object.keys(initialMarks).filter((k) => initialMarks[k] > 0), ...Object.keys(genInRot).filter((k) => genInRot[k] > 0)]).size;

  const runWin = (brokenFlag) => {
    const customBuffs = [...(pbi.combinedCustomBuffs || []).map((b) => ({ ...b, alwaysOn: true })), ...extraCustomBuffs];
    const dSeries = [...disabledSeries];
    const teamMembers = t.teammates.map((tm) => {
      const det = data.heroDetails[tm.heroId];
      const eqMap = { 1: { id: tm.weaponId, level: 15, star: 6, quality: 5 } };
      for (const aid of tm.armorSlotIds) eqMap[data.equipmentById.get(aid).slot] = { id: aid, level: 15, star: 6, quality: 5 };
      const sObj = data.soulsById.get(tm.soulId);
      const st = calculateBaseStats4874(det.numeric, data.loadout, {
        level: 100, rank: det.numeric.ranks.length, runeSlots: det.numeric.ranks.at(-1).runes.map((r) => r.slot),
        favorability: 5, grade: 0, soul: { id: tm.soulId, level: sObj.maxLevel, rank: 4, grade: 0 }, equipment: eqMap,
      });
      const byId = Object.fromEntries(st.rows.map((r) => [r.id, r]));
      const supportStats = { 1: byId['1']?.total || 0, 3: byId['3']?.total || 0, 5: byId['5']?.black || 0, 229: byId['229']?.black || 0, baseDefense: byId['3']?.black || 0 };
      const stacks = {};
      if (tm.heroId === '101014') stacks['101014:10101461:全队全属性增伤:all'] = 2;
      if (tm.heroId === '101007') stacks['101007:10100761:重击增伤:all'] = 2;
      if (tm.heroId === '107002') stacks['107002:10700261:种子对应增伤:木'] = 4;
      if (tm.heroId === '108003') stacks['108003:10800301:追猎:雷'] = 3;
      if (tm.heroId === '111001') stacks['111001:11100161:追击暴伤:all'] = 3;
      if (tm.heroId === '199008') stacks['199008:19900861:光木增伤:光'] = 3;
      if (tm.heroId === '101003') stacks['寒悠悠:灼灼:all'] = 2;
      if (tm.heroId === '112001' && !brokenFlag) dSeries.push('support-series:112001:11200113:破架势后全队攻击');
      if (tm.soulId === '10083') stacks['soul:10083:1'] = 4;
      if (tm.soulId === '10018') stacks['soul:10018:0'] = 5;
      if (tm.soulId === '10196') stacks['soul:10196:0'] = Math.min(9, Math.max(1, uniqueElCount));
      if (tm.soulId === '10241') {
        const genSum = Object.values(rotationsV1.heroes[tm.heroId]?.rotations?.[0]?.markEconomy?.generated || {}).reduce((a, b) => a + b, 0);
        stacks['soul:10241:0'] = Math.min(5, Math.max(1, genSum));
      }
      if (tm.soulId === '10238' && !brokenFlag) dSeries.push('soul:10238');
      if (brokenFlag) {
        const cb = getBreakerChaseBuff(tm.heroId);
        if (cb) customBuffs.push(cb);
      }
      return { heroId: tm.heroId, grade: 0, setId: String(tm.setId), setPieces: 4, soul: { id: tm.soulId, level: sObj.maxLevel, grade: 0 }, supportStats, effectStacks: stacks };
    });

    const rotRes = calcRotationDamage(data, {
      heroId: hid, ruleMode: '3217420', grade,
      actions: actions.map((a) => ({ ...a, broken: brokenFlag })),
      cycleDurationSec: dur, initialMarks, computeImpacts: false, customBuffs, disabledSeries: dSeries,
      loadoutConfig: {
        grade,
        equipment: [{ id: actLoad.weaponId, level: 15, star: 6, quality: 5 }, ...actLoad.armorSlotIds.map((id) => ({ id, level: 15, star: 6, quality: 5 }))],
        soul: { id: actLoad.soulId, level: data.soulsById.get(actLoad.soulId).maxLevel, grade: 0 },
        effectStacks: mainExtraStacks, teamMembers,
      },
    });
    const warnings = rotRes.rows.flatMap((r) => r.warnings || []);
    const blocked = rotRes.rows.filter((r) => r.blocked).length;
    return { exp: stepBuffFn ? stepReeval(rotRes, grade, stepBuffFn) : rotRes.totals.expected, warnings, blocked };
  };

  const rN = runWin(false);
  const rB = runWin(true);
  return {
    score7030: rN.exp * 0.7 + rB.exp * 0.3,
    warnings: [...rN.warnings, ...rB.warnings],
    blocked: rN.blocked + rB.blocked,
  };
}

let tierCount = 0;
let maxErrPct = 0;
for (const hid of MAIN_7) {
  const h = gradesJson.heroes[hid];
  assert(h && h.cycle1Tiers?.length === 7 && h.steadyTiers?.length === 7, `Missing 7 tiers for ${hid}`);
  const v2Score = rotationsV2.heroes[hid].v2Primary.metricsWithPets.score7030;
  assert(Math.abs(h.cycle1Tiers[0].score7030 - v2Score) / v2Score < 0.0001, `G0 mismatch vs rotations_v2 for ${hid}`);

  for (let g = 0; g <= 6; g++) {
    tierCount++;
    const tc1 = h.cycle1Tiers[g];
    const tst = h.steadyTiers[g];
    assert(tc1.warnings.length === 0 && tc1.blocked === 0, `Warnings/blocked on ${hid} G${g} cycle1`);
    assert(tst.warnings.length === 0 && tst.blocked === 0, `Warnings/blocked on ${hid} G${g} steady`);

    const rc1 = independentRecompute(hid, g, 'cycle1');
    const rst = independentRecompute(hid, g, 'steady');
    assert(rc1.warnings.length === 0 && rc1.blocked === 0, `Recompute warnings on ${hid} G${g} cycle1`);
    const errC1 = Math.abs(rc1.score7030 - tc1.score7030) / tc1.score7030;
    const errSt = Math.abs(rst.score7030 - tst.score7030) / tst.score7030;
    maxErrPct = Math.max(maxErrPct, errC1 * 100, errSt * 100);
    assert(errC1 < 0.001, `Cycle1 error >= 0.1% at ${hid} G${g}: ${rc1.score7030} vs ${tc1.score7030}`);
    assert(errSt < 0.001, `Steady error >= 0.1% at ${hid} G${g}: ${rst.score7030} vs ${tst.score7030}`);
  }
  console.log(`[STAGE4 VERIFY PASS] ${hid} ${h.heroName}: 7/7 tiers verified (G0=${Math.round(h.cycle1Tiers[0].score7030)} -> G6_C1=${Math.round(h.cycle1Tiers[6].score7030)}, G6_St=${Math.round(h.steadyTiers[6].score7030)}), 0 warnings`);
}

assert(tierCount === 49, `Expected 49 tiers, got ${tierCount}`);

// Verify Xiaoyu G6 长空2+行旅2 vs 长空4 exact cycle1
const xyC1_22 = independentRecompute('101010', 6, 'cycle1');
const xyC1_4pc = independentRecompute('101010', 6, 'cycle1', teamsBest.teams['101010'].soloRecommendedLoadout);
console.log(`[SENSITIVITY CHECK] 101010 G6 Cycle1 长空2+行旅2=${Math.round(xyC1_22.score7030)} vs 长空4=${Math.round(xyC1_4pc.score7030)} (diff=+${(((xyC1_22.score7030/xyC1_4pc.score7030)-1)*100).toFixed(2)}%)`);

// Step 3: Verify 06_定弦提升计算_猛攻爆发.md integrity & number alignment
const doc06 = fs.readFileSync(path.join(WORK_DIR, 'output/06_定弦提升计算_猛攻爆发.md'), 'utf8');
assert(doc06.length > 6000, `06 md too short: ${doc06.length}`);
assert(!/TODO|待补充|占位符|TBD/i.test(doc06), 'Found placeholder in 06 md');

const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
for (const hid of MAIN_7) {
  const h = gradesJson.heroes[hid];
  assert(doc06.includes(h.heroName), `06 md missing heroName ${h.heroName}`);
  for (let g = 0; g <= 6; g++) {
    const sC1 = fmtInt(h.cycle1Tiers[g].score7030);
    const sSt = fmtInt(h.steadyTiers[g].score7030);
    assert(doc06.includes(sC1), `06 md missing ${hid} G${g} cycle1 score ${sC1}`);
    assert(doc06.includes(sSt), `06 md missing ${hid} G${g} steady score ${sSt}`);
  }
}
assert(doc06.includes('14,614,657') && doc06.includes('6,854,568'), '06 md missing Ruby LanLu unlocked comparison');
assert(doc06.includes('12,188,708') && doc06.includes('8,096,245') && doc06.includes('13,103,728'), '06 md missing Peipei 藏锋4 swap numbers');
assert(doc06.includes('6,249,766') && doc06.includes('6,395,742'), '06 md missing Momo 5T2W numbers');

// Step 4: Verify 01~06 terminology hygiene & publication-grade compendium integrity
const mdList = [
  '01_全角色初版最优连招.md',
  '02_装备最优解_猛攻爆发破坏.md',
  '03_最佳配队与下位替代_猛攻爆发.md',
  '04_配队后连招二次优化.md',
  '05_全配队奇波搭配与下位替代.md',
  '06_定弦提升计算_猛攻爆发.md',
  '蓝色星原公测攻略总集.md',
];
for (const fname of mdList) {
  const txt = fs.readFileSync(path.join(WORK_DIR, 'output', fname), 'utf8');
  assert(!/TODO|待补充|占位符|TBD/i.test(txt), `Found placeholder in ${fname}`);
  assert(!/爆伤/.test(txt), `Found non-standard 爆伤 in ${fname}`);
  assert(!/门坎/.test(txt), `Found typo 门坎 in ${fname}`);
  const badQLines = txt.split(/\r?\n/).filter((l) => /(^|[^A-Za-z0-9_])Q([^A-Za-z0-9_]|$)/.test(l) && !/FAQ/.test(l));
  assert(badQLines.length === 0, `Found standalone Q in ${fname}: ${badQLines[0] || ''}`);
}

const compendium = fs.readFileSync(path.join(WORK_DIR, 'output/蓝色星原公测攻略总集.md'), 'utf8');
assert(compendium.length > 150000, `Compendium too short: ${compendium.length}`);
for (const hid of Object.keys(rotationsV1.heroes)) {
  const hName = rotationsV1.heroes[hid].heroName;
  assert(compendium.includes(hName), `Compendium missing hero ${hid} (${hName})`);
}
for (const hid of MAIN_7) {
  const h = gradesJson.heroes[hid];
  for (let g = 0; g <= 6; g++) {
    assert(compendium.includes(fmtInt(h.cycle1Tiers[g].score7030)), `Compendium missing ${hid} G${g} cycle1`);
    assert(compendium.includes(fmtInt(h.steadyTiers[g].score7030)), `Compendium missing ${hid} G${g} steady`);
  }
}
for (const token of ['14,614,657', '6,854,568', '12,188,708', '13,103,728', '6,249,766', '6,395,742', '2,423,456', '1,978,326', '2,383,765']) {
  assert(compendium.includes(token), `Compendium missing required figure ${token}`);
}
console.log(`[COMPENDIUM VERIFY PASS] 01~06 & 蓝色星原公测攻略总集.md verified (${compendium.length} chars, 23 heroes, 49 tiers, 0 terminology issues)`);

console.log(`\nALL STAGE 4 VERIFICATION CHECKS PASSED! (49/49 tiers, maxErr=${maxErrPct.toFixed(6)}%, 0 warnings, 0 blocked)`);
