import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  loadWikiData,
  calcRotationDamage,
  calcSinglePartDamage,
  calculateBaseStats4874,
  createStandardEnemy,
} from './calc_engine.mjs';
import { WORK_DIR } from './paths.mjs';
const data = loadWikiData();
const teamsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/teams_best.json'), 'utf8'));
const petsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pets_best.json'), 'utf8'));
const rotationsV2 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v2.json'), 'utf8'));
const rotationsV1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const teamCandidates = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/team_candidates.json'), 'utf8'));
const petCatalog = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pet_buff_catalog.json'), 'utf8')).pets;

const petCatById = Object.fromEntries(petCatalog.map((p) => [String(p.id), p]));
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

function buildHeldMarkBuffs(marks) {
  return MARK_PASSIVE_RULES.filter(([el]) => (marks[el] || 0) > 0).map(([el, kind, val]) => ({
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
}

function getBreakerChaseBuff(heroId) {
  switch (heroId) {
    case '107003': return { id: 'chase:107003', name: '阿比·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '111001': return { id: 'chase:111001', name: '法兰塔·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    case '112001': return { id: 'chase:112001', name: '姬瑟贝露·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '199003': return { id: 'chase:199003', name: '诺诺·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    default: return null;
  }
}

function expandActions(actions) {
  const out = [];
  for (const a of actions) {
    const rep = Math.max(1, Math.floor(a.repeat ?? 1));
    for (let r = 0; r < rep; r++) out.push(a);
  }
  return out;
}

function evalWithStepExact(rotRes, grade, stepBuffFn) {
  const target = createStandardEnemy();
  const attacker = { raw: rotRes.state.combatRaw, level: rotRes.state.level, heroId: rotRes.state.heroId, grade };
  const wl = [...rotRes.state.buffSourceWhitelist, 'marks'];
  let burstBuffs = [];
  let totalExp = 0;
  let totalBase = 0;
  let totalOverload = 0;
  let totalTrue = 0;

  for (let sIdx = 0; sIdx < rotRes.rows.length; sIdx++) {
    const row = rotRes.rows[sIdx];
    burstBuffs = burstBuffs.filter((b) => b.expires > row.time);
    const beforeMarks = row.beforeMarks || {};
    const consumed = row.consumedMarks || {};
    const workingMarks = { ...beforeMarks };
    for (const [el, c] of Object.entries(consumed)) {
      workingMarks[el] = Math.max(0, (workingMarks[el] || 0) - c);
    }

    const markBuffs = [...buildHeldMarkBuffs(beforeMarks), ...burstBuffs.map((b) => b.buff)].map((b, idx) => ({
      ...b,
      id: `${row.id}:${b.id}:${idx}`,
    }));
    const extraMarkBuffs = [...buildHeldMarkBuffs(workingMarks), ...burstBuffs.map((b) => b.buff)].map((b, idx) => ({
      ...b,
      id: `${row.id}:extra:${b.id}:${idx}`,
    }));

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

    const extraStepBuffs = (stepBuffFn ? stepBuffFn(sIdx, row) : []).map((b) => ({
      source: 'manual',
      basis: 'ATK',
      stacks: 1,
      maxStacks: 1,
      scope: 'self',
      owner: rotRes.heroId,
      ...b,
    }));
    const fullPool = [...rotRes.state.availableBuffs, ...markBuffs, ...extraMarkBuffs, ...extraStepBuffs];
    for (let k = 0; k < row.subgroups.length; k++) {
      const sub = row.subgroups[k];
      const subWithStep = { ...sub, buffs: [...sub.buffs, ...extraStepBuffs.map((b) => b.id)] };
      const pRes = calcSinglePartDamage(subWithStep, attacker, fullPool, wl, target);
      totalExp += pRes.expected;
      if (!sub.isGenerated) totalBase += pRes.expected;
      if (sub.type === 'overload') totalOverload += pRes.expected;
      if (sub.type === 'true') totalTrue += pRes.expected;
    }
  }
  return {
    exp: totalExp,
    baseExpected: totalBase,
    overloadExpected: totalOverload,
    trueExpected: totalTrue,
    overloadSharePct: totalExp > 0 ? ((totalOverload + totalTrue) / totalExp) * 100 : 0,
  };
}

export function runHeroGrade(hid, grade, mode = 'cycle1', opts = {}) {
  const t = opts.teamOverride || teamsBest.teams[hid];
  const actLoad = opts.loadoutOverride || t.activeLoadout;
  const pbi = opts.petOverride || petsBest.teams[hid];
  const rv = opts.rotOverride || rotationsV2.heroes[hid].v2Primary;
  let actions = rv.actions.map((a) => ({ ...a }));
  const dur = opts.durationOverride ?? rv.cycleDurationSec;
  const extraInitialMarks = { ...(opts.extraInitialMarks || {}) };
  const disabledSeries = [];
  const extraCustomBuffs = [];
  const mainExtraStacks = {};

  const soulGrade = opts.soulGrade ?? 0;
  if (actLoad.soulId === '10122') {
    mainExtraStacks['soul:10122:1'] = 3;
    if (hid === '103002') mainExtraStacks['soul:10122:0'] = 0;
  }
  if (actLoad.soulId === '10154') mainExtraStacks['soul:10154:1'] = 5;
  if (actLoad.soulId === '10237') mainExtraStacks['soul:10237:0'] = 3;

  const addCustom = (b) =>
    extraCustomBuffs.push({
      source: 'manual',
      basis: 'ATK',
      stacks: 1,
      maxStacks: 1,
      scope: 'self',
      owner: hid,
      alwaysOn: true,
      ...b,
    });

  if (hid === '101010') {
    mainExtraStacks['101010:10101061:攻击提高:all'] = 4;
    if (grade >= 1 && mode === 'cycle1') {
      disabledSeries.push('support-series:101010:grade:1:与君结缘增伤');
    }
    if (grade >= 2) {
      addCustom({ id: 'xy:g2:atk', name: 'G2天赋12%×4补差(+32%攻击)', kind: 'statPercent', value: 32 });
      actions = actions.map((a) => (a.step === 1 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 } } : a));
      if (grade <= 5) {
        actions = actions.map((a) => (a.step === 1 ? { ...a, overloadMarksConsumed: { 风: 1 } } : a));
      }
    }
    if (grade >= 4 && mode === 'steady') {
      extraInitialMarks['光'] = 1;
    }
    if (grade >= 6) {
      if (mode === 'cycle1') {
        disabledSeries.push('support-series:101010:grade:6:与君结缘超限增伤');
        disabledSeries.push('support-series:101010:grade:6:超限会心');
      }
      actions = actions.map((a) =>
        a.step === 3 || a.step === 5 || a.step === 8
          ? {
              ...a,
              overloadMarksConsumed: { 风: 2 },
              marksGenerated: { ...(a.marksGenerated || {}), 风: 1 },
              consumeOptions: [{ element: '风', max: 2 }],
            }
          : a
      );
    }
  }

  if (hid === '103002') {
    mainExtraStacks['auto:hero:103002:10300261:damage:ATK:all'] = 6;
    mainExtraStacks['auto:hero:103002:10300261:critRate:ATK:all'] = 6;
    if (grade >= 1) {
      actions = actions.map((a) =>
        a.skillId === '10300201' && a.actionType === '普攻' && !a.keepBaseMult ? { ...a, baseMultiplierPct: 2352 } : a
      );
      if (mode === 'cycle1') disabledSeries.push('auto-series:grade:103002:1');
    }
    if (grade >= 2 && mode === 'cycle1') {
      disabledSeries.push('auto-series:grade:103002:2');
    }
    if (grade >= 4) {
      disabledSeries.push('auto-series:grade:103002:4');
      if (mode === 'steady') {
        mainExtraStacks['auto:hero:103002:10300261:damage:ATK:all'] = 9;
        mainExtraStacks['auto:hero:103002:10300261:critRate:ATK:all'] = 9;
        addCustom({ id: 'rb:g4:dmg', name: 'G4红温9层增伤(+18%)', kind: 'damage', value: 18 });
      }
    }
    if (grade >= 6) {
      if (!opts.strictPendingOnly) {
        actions = actions.map((a) =>
          a.skillId === '10300201' && a.actionType === '普攻'
            ? { ...a, baseMultiplierPct: Number((a.baseMultiplierPct * 1.15).toFixed(4)) }
            : a
        );
      }
      disabledSeries.push('auto-series:grade:103002:6');
      if (mode === 'steady') {
        addCustom({ id: 'rb:g6:pen', name: 'G6满50层防御穿透(+30%)', kind: 'penetration', value: 30 });
      }
    }
  }

  if (hid === '109001') {
    if (grade >= 2 && mode === 'cycle1') disabledSeries.push('auto-series:grade:109001:2');
    if (grade >= 4 && mode === 'steady') {
      addCustom({ id: 'my:g4:el', name: 'G4消雷+20%雷伤', kind: 'element', element: '雷', value: 20 });
      addCustom({ id: 'my:g4:wind', name: 'G4消风+20%风伤', kind: 'element', element: '风', value: 20 });
    }
    if (grade >= 6) {
      disabledSeries.push('auto-series:grade:109001:6');
      if (mode === 'steady') {
        addCustom({ id: 'my:g6:oc', name: 'G6消雷超限会心+20%', kind: 'overloadCrit', value: 20 });
        addCustom({ id: 'my:g6:ovp', name: 'G6璀璨3层超限强度+30%', kind: 'overloadPercent', value: 30 });
      }
    }
  }

  if (hid === '107001') {
    if (grade >= 1) {
      addCustom({ id: 'sf:g1:od', name: 'G1超限伤害+12%', kind: 'overloadDamage', value: 12 });
      actions = actions.map((a) => (a.step === 2 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 } } : a));
    }
    if (grade >= 2 && mode === 'steady') {
      addCustom({ id: 'sf:g2:ov', name: 'G2风息超限强度+150点', kind: 'overload', value: 150 });
    }
    if (grade >= 4) {
      actions = actions.map((a) => (a.step === 7 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 木: 1 } } : a));
      actions.push({
        step: 8,
        timeRangeSec: [dur, dur],
        actionType: '星决技',
        skillId: '10700113',
        segmentLabel: 'G4·光隙透影额外范围木超限',
        baseMultiplierPct: 0,
        element: '木',
        hits: 0,
        repeat: 1,
        overloadMarksConsumed: { 木: 1 },
        marksGenerated: {},
      });
    }
    if (grade >= 6) {
      disabledSeries.push('auto-series:grade:107001:6');
      if (mode === 'steady') {
        addCustom({ id: 'sf:g6:oc', name: 'G6风语低唱4层超限会心+20%', kind: 'overloadCrit', value: 20 });
      }
    }
  }

  if (hid === '108001') {
    if (grade >= 2) {
      actions = actions.map((a) => (a.step === 5 ? { ...a, marksGenerated: { ...(a.marksGenerated || {}), 风: 1 } } : a));
    }
    if (grade >= 4 && mode === 'cycle1') disabledSeries.push('auto-series:grade:108001:4');
    if (grade >= 6) {
      disabledSeries.push('auto-series:grade:108001:6');
      if (mode === 'steady') {
        addCustom({ id: 'tl:g6:ovp', name: 'G6炽腾3层超限强度+12%', kind: 'overloadPercent', value: 12 });
      }
    }
  }

  if (hid === '101008') {
    mainExtraStacks['auto:hero:101008:10100861:penetration:ATK:all'] = 3;
    if (grade >= 1 && mode === 'cycle1') {
      disabledSeries.push('support-series:101008:grade:1:减防');
      disabledSeries.push('support-series:101008:grade:1:自身攻击');
    }
    if (grade >= 2 && mode === 'cycle1') {
      disabledSeries.push('auto-series:grade:101008:2');
    }
    if (grade >= 6 && !opts.strictPendingOnly) {
      actions = actions.map((a) =>
        a.actionType === '强化重击' ? { ...a, baseMultiplierPct: Number((a.baseMultiplierPct * 1.35).toFixed(4)) } : a
      );
    }
  }

  if (hid === '109002') {
    if (grade >= 1) {
      disabledSeries.push('auto-series:grade:109002:1');
      addCustom({ id: 'xe:g1:cr', name: 'G1重击暴击率+10%', kind: 'critRate', value: 10, categories: ['重击'] });
      actions = actions.map((a) =>
        a.actionType === '特殊重击'
          ? {
              ...a,
              components: [
                {
                  name: '重击第二型·满蓄投枪',
                  basis: 'ATK',
                  ratio: a.baseMultiplierPct / a.hits,
                  hits: a.hits,
                  type: 'normal',
                  element: '光',
                  category: '重击',
                  canCrit: true,
                },
                {
                  name: 'G1·追加连击',
                  basis: 'ATK',
                  ratio: 200,
                  hits: 1,
                  type: 'normal',
                  element: '光',
                  category: '重击',
                  canCrit: true,
                },
              ],
            }
          : a
      );
    }
    if (grade >= 2) {
      if (mode === 'steady') {
        addCustom({ id: 'xe:g2:light', name: 'G2勇毅光伤+10%', kind: 'element', element: '光', value: 10 });
      }
      if (!opts.strictPendingOnly) {
        actions = actions.map((a) =>
          a.actionType === '特殊重击'
            ? { ...a, components: a.components.map((c) => ({ ...c, ratio: Number((c.ratio * 1.15).toFixed(6)) })) }
            : a
        );
      }
    }
    if (grade >= 6) {
      addCustom({ id: 'xe:g6:brk', name: 'G6破架势额外增伤+20%', kind: 'damage', value: 20, requiresBroken: true });
    }
  }

  const expandedActs = expandActions(actions);
  const stepBuffFn =
    mode !== 'cycle1'
      ? null
      : (sIdx) => {
          const act = expandedActs[sIdx];
          const step = act.step;
          const sb = [];
          if (hid === '101010') {
            if (grade >= 1 && step >= 7) sb.push({ id: 'xy:g1:dmg', name: 'G1结缘增伤+20%', kind: 'damage', value: 20 });
            if (grade >= 6 && step >= 2) sb.push({ id: 'xy:g6:oc', name: 'G6超限会心+15%', kind: 'overloadCrit', value: 15 });
            if (grade >= 6 && step >= 7) sb.push({ id: 'xy:g6:od', name: 'G6结缘超限+30%', kind: 'overloadDamage', value: 30 });
          }
          if (hid === '103002') {
            if (grade >= 1 && step >= 2) sb.push({ id: 'rb:g1:cd', name: 'G1消印暴伤+20%', kind: 'critDamage', value: 20 });
            if (grade >= 2 && step >= 8) sb.push({ id: 'rb:g2:atk', name: 'G2星决后ATK+10%', kind: 'statPercent', value: 10 });
            if (grade >= 4) {
              const stacks = step >= 7 ? 9 : 6;
              if (step >= 7) {
                sb.push({ id: 'rb:g4:rw_dmg', name: 'G4红温额外3层普攻伤', kind: 'damage', value: 12, categories: ['普攻'] });
                sb.push({ id: 'rb:g4:rw_cr', name: 'G4红温额外3层暴击', kind: 'critRate', value: 12 });
              }
              sb.push({ id: 'rb:g4:g_dmg', name: 'G4每层+2%伤', kind: 'damage', value: 2 * stacks });
            }
            if (grade >= 6) {
              const avgStacks =
                step <= 1 ? 0 : step === 2 ? 6.5 : step <= 4 ? 12 : step === 5 ? 18.5 : step <= 7 ? 24 : step === 8 ? 30.5 : 40;
              if (avgStacks > 0) sb.push({ id: 'rb:g6:pen', name: 'G6强化普攻穿透', kind: 'penetration', value: 0.6 * avgStacks });
            }
          }
          if (hid === '109001') {
            const startCons = opts.isSteady109001 ? 2 : 8;
            if (grade >= 2 && step >= startCons) sb.push({ id: 'my:g2:ovp', name: 'G2超限后+20%超强', kind: 'overloadPercent', value: 20 });
            if (grade >= 4 && step >= startCons) sb.push({ id: 'my:g4:el', name: 'G4消雷+20%雷伤', kind: 'element', element: '雷', value: 20 });
            if (grade >= 4 && step >= 17) sb.push({ id: 'my:g4:wind', name: 'G4消风+20%风伤', kind: 'element', element: '风', value: 20 });
            if (grade >= 6) {
              if (step >= startCons) sb.push({ id: 'my:g6:oc', name: 'G6消雷+20%超限会心', kind: 'overloadCrit', value: 20 });
              const cuiStacks = step < 2 ? 0 : step < 8 ? 1 : step < 15 ? 2 : step <= 17 ? 3 : 1;
              if (cuiStacks > 0) sb.push({ id: 'my:g6:ovp', name: 'G6璀璨超强', kind: 'overloadPercent', value: 10 * cuiStacks });
            }
          }
          if (hid === '107001') {
            if (grade >= 2 && step >= 5) sb.push({ id: 'sf:g2:ov', name: 'G2风息+150点超强', kind: 'overload', value: 150 });
            if (grade >= 6 && step >= 5) {
              const heavyStartSIdx = opts.heavyStartSIdx ?? 6;
              const stacks = step === 5 ? Math.min(4, Math.max(1, sIdx - heavyStartSIdx + 1)) : 4;
              sb.push({ id: 'sf:g6:oc', name: 'G6风语低唱超限会心', kind: 'overloadCrit', value: 5 * stacks });
            }
          }
          if (hid === '108001') {
            if (grade >= 4 && step >= 3) sb.push({ id: 'tl:g4:pen', name: 'G4派生末段+20%穿防', kind: 'penetration', value: 20 });
            if (grade >= 6) {
              const stacks = step <= 2 ? 1 : step <= 4 ? 2 : 3;
              sb.push({ id: 'tl:g6:ovp', name: 'G6炽腾超强', kind: 'overloadPercent', value: 4 * stacks });
            }
          }
          if (hid === '101008') {
            if (grade >= 1 && step >= 2 && step <= 8) {
              sb.push({ id: 'pp:g1:def', name: 'G1 E后减防20%', kind: 'defenseReduction', value: 20, scope: 'enemy' });
              sb.push({ id: 'pp:g1:atk', name: 'G1 E后加攻20%', kind: 'statPercent', value: 20 });
            }
            if (grade >= 2 && step <= 7) sb.push({ id: 'pp:g2:cr', name: 'G2星携暴击+20%', kind: 'critRate', value: 20 });
          }
          if (hid === '109002') {
            if (grade >= 2 && step >= 3) sb.push({ id: 'xe:g2:light', name: 'G2勇毅光伤+10%', kind: 'element', element: '光', value: 10 });
          }
          return sb;
        };

  const initialMarks = {};
  for (const [el, cnt] of Object.entries(t.markClosure?.genPool || {})) initialMarks[el] = Math.min(5, cnt);
  for (const [el, cnt] of Object.entries(pbi.combinedExtraMarks || {})) initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  for (const [el, cnt] of Object.entries(extraInitialMarks)) initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  const genInRot = {};
  for (const a of actions) for (const [el, cnt] of Object.entries(a.marksGenerated || {})) genInRot[el] = (genInRot[el] || 0) + cnt;
  const uniqueElCount = new Set([
    ...Object.keys(initialMarks).filter((k) => initialMarks[k] > 0),
    ...Object.keys(genInRot).filter((k) => genInRot[k] > 0),
  ]).size;

  const runWin = (brokenFlag) => {
    const customBuffs = [
      ...(pbi.combinedCustomBuffs || []).map((b) => ({ ...b, alwaysOn: true })),
      ...extraCustomBuffs,
    ];
    const dSeries = [...disabledSeries];
    const teamMembers = t.teammates.map((tm) => {
      const det = data.heroDetails[tm.heroId];
      const eqMap = { 1: { id: tm.weaponId, level: 15, star: 6, quality: 5 } };
      for (const aid of tm.armorSlotIds) eqMap[data.equipmentById.get(aid).slot] = { id: aid, level: 15, star: 6, quality: 5 };
      const sObj = data.soulsById.get(tm.soulId);
      const st = calculateBaseStats4874(det.numeric, data.loadout, {
        level: 100,
        rank: det.numeric.ranks.length,
        runeSlots: det.numeric.ranks.at(-1).runes.map((r) => r.slot),
        favorability: 5,
        grade: 0,
        soul: { id: tm.soulId, level: sObj.maxLevel, rank: 4, grade: 0 },
        equipment: eqMap,
      });
      const byId = Object.fromEntries(st.rows.map((r) => [r.id, r]));
      const supportStats = {
        1: byId['1']?.total || 0,
        3: byId['3']?.total || 0,
        5: byId['5']?.black || 0,
        229: byId['229']?.black || 0,
        baseDefense: byId['3']?.black || 0,
      };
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
        const genSum = Object.values(rotationsV1.heroes[tm.heroId]?.rotations?.[0]?.markEconomy?.generated || {}).reduce(
          (a, b) => a + b,
          0
        );
        stacks['soul:10241:0'] = Math.min(5, Math.max(1, genSum));
      }
      if (tm.soulId === '10238' && !brokenFlag) dSeries.push('soul:10238');
      if (brokenFlag) {
        const cb = getBreakerChaseBuff(tm.heroId);
        if (cb) customBuffs.push(cb);
      }
      return {
        heroId: tm.heroId,
        grade: 0,
        setId: String(tm.setId),
        setPieces: 4,
        soul: { id: tm.soulId, level: sObj.maxLevel, grade: 0 },
        supportStats,
        effectStacks: stacks,
      };
    });

    const rotRes = calcRotationDamage(data, {
      heroId: hid,
      ruleMode: '3217420',
      grade,
      actions: actions.map((a) => ({ ...a, broken: brokenFlag })),
      cycleDurationSec: dur,
      initialMarks,
      computeImpacts: false,
      customBuffs,
      disabledSeries: dSeries,
      loadoutConfig: {
        grade,
        equipment: [
          { id: actLoad.weaponId, level: 15, star: 6, quality: 5 },
          ...actLoad.armorSlotIds.map((id) => ({ id, level: 15, star: 6, quality: 5 })),
        ],
        soul: { id: actLoad.soulId, level: data.soulsById.get(actLoad.soulId).maxLevel, grade: soulGrade },
        effectStacks: mainExtraStacks,
        teamMembers,
      },
    });

    const warnings = rotRes.rows.flatMap((r) => r.warnings || []);
    const blocked = rotRes.rows.filter((r) => r.blocked).length;
    const consumedMarks = rotRes.overloadSummary.totalConsumedMarksByElement;
    if (!stepBuffFn) {
      return {
        exp: rotRes.totals.expected,
        overloadSharePct: rotRes.totals.overloadDamageSharePct,
        warnings,
        blocked,
        consumedMarks,
        panel: rotRes.state.panel,
      };
    }
    const stepEval = evalWithStepExact(rotRes, grade, stepBuffFn);
    return {
      exp: stepEval.exp,
      overloadSharePct: stepEval.overloadSharePct,
      warnings,
      blocked,
      consumedMarks,
      panel: rotRes.state.panel,
    };
  };

  const rN = runWin(false);
  const rB = runWin(true);
  const score7030 = rN.exp * 0.7 + rB.exp * 0.3;
  return {
    grade,
    durationSec: dur,
    expNormal: Number(rN.exp.toFixed(2)),
    expBroken: Number(rB.exp.toFixed(2)),
    score7030: Number(score7030.toFixed(2)),
    dpsNormal: Number((rN.exp / dur).toFixed(2)),
    dpsBroken: Number((rB.exp / dur).toFixed(2)),
    dps7030: Number((score7030 / dur).toFixed(2)),
    overloadSharePct: Number(rN.overloadSharePct.toFixed(2)),
    consumedMarks: rN.consumedMarks,
    panel: {
      atk: Number(rN.panel.atk.toFixed(2)),
      critRatePct: Number(rN.panel.critRatePct.toFixed(2)),
      critDamagePct: Number(rN.panel.critDamagePct.toFixed(2)),
      overload: Number(rN.panel.overload.toFixed(2)),
      overloadCritRatePct: Number(rN.panel.overloadCritRatePct.toFixed(2)),
      penetrationPct: Number(rN.panel.penetrationPct.toFixed(2)),
    },
    warnings: [...rN.warnings, ...rB.warnings],
    blocked: rN.blocked + rB.blocked,
  };
}

function buildCurve(hid, mode, opts = {}) {
  const tiers = [];
  for (let g = 0; g <= 6; g++) {
    const r = runHeroGrade(hid, g, mode, opts);
    const prev = tiers[g - 1];
    const g0 = tiers[0] || r;
    tiers.push({
      ...r,
      stepGainPct: g === 0 ? 0 : Number((((r.score7030 / prev.score7030) - 1) * 100).toFixed(2)),
      cumGainPct: g === 0 ? 0 : Number((((r.score7030 / g0.score7030) - 1) * 100).toFixed(2)),
      stepNormalGainPct: g === 0 ? 0 : Number((((r.expNormal / prev.expNormal) - 1) * 100).toFixed(2)),
      cumNormalGainPct: g === 0 ? 0 : Number((((r.expNormal / g0.expNormal) - 1) * 100).toFixed(2)),
    });
  }
  return tiers;
}

if (import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const output = {
    version: 'stage4-grades-0to6-v1',
    generatedAt: new Date().toISOString(),
    ruleMode: '3217420',
    baseline: {
      character: 'Lv.100 满临阶 满技能 满好感 (主C 0→6弦, 队友锁定 0弦)',
      equipment: 'Lv.15 6★ 传奇 (teams_best.json activeLoadout)',
      soul: 'Lv.100 满突破 0精为主口径',
      pets: 'Lv.100 SSS潜能 (pets_best.json combinedCustomBuffs + combinedExtraMarks)',
      enemy: 'Lv.100 标准木桩 DEF=1000',
      scoringWeight: '常态 70% + 破架势 30%',
    },
    heroes: {},
    sensitivityComparisons: {},
  };

  for (const hid of MAIN_7) {
    const t = teamsBest.teams[hid];
    const rv = rotationsV2.heroes[hid].v2Primary;
    const pbi = petsBest.teams[hid];
    const c1 = buildCurve(hid, 'cycle1');
    const st = buildCurve(hid, 'steady');
    const gradeMeta = (data.loadout.heroes[hid].grades || []).map((g) => ({
      grade: g.grade,
      name: g.name,
      description: g.description,
      attributes: g.attributes,
    }));

    output.heroes[hid] = {
      heroId: hid,
      heroName: t.heroName,
      profession: t.profession,
      rotationId: rv.rotationId,
      cycleDurationSec: rv.cycleDurationSec,
      teammates: t.teammates.map((m) => ({ heroId: m.heroId, heroName: m.heroName, setName: m.setName, soulName: m.soulName })),
      pets: pbi.slots.map((s) => ({ slotIdx: s.slotIdx, petId: s.petId, petName: s.petName })),
      activeLoadout: t.activeLoadout,
      gradeDescriptions: gradeMeta,
      cycle1Tiers: c1,
      steadyTiers: st,
    };
  }

  // Sensitivity 1: Ruby 跃迁阵 (兰香子 + 璐璐卡 + 燎焰炽龙 + 柯瑞夏 + 霆羽兽) 0→6
  const lanLu = teamCandidates.heroes['103002'].top5PairsPureNormal[0];
  const rubyLanLuTeam = {
    ...teamsBest.teams['103002'],
    teammates: [{ ...lanLu.tm1, grade: 0 }, { ...lanLu.tm2, grade: 0 }],
    markClosure: { genPool: lanLu.markInfo.genPool },
  };
  const rubyLanLuPets = {
    combinedCustomBuffs: ['500766', '500537', '500168'].flatMap((pid, idx) => {
      const p = petCatById[pid];
      return p.buffsSSS
        .filter((b) => !(b.slotRestriction === 'mainOnly' && idx !== 0) && !(b.slotRestriction === 'teammateOnly' && idx === 0))
        .map((b) => ({ ...b }));
    }),
    combinedExtraMarks: { 雷: 1 },
  };
  output.sensitivityComparisons.rubyLanLuUnlocked = {
    label: '红宝石奇波解锁跃迁阵（兰香子+璐璐卡 / 燎焰炽龙+柯瑞夏+霆羽兽）',
    cycle1Tiers: buildCurve('103002', 'cycle1', { teamOverride: rubyLanLuTeam, petOverride: rubyLanLuPets }),
    steadyTiers: buildCurve('103002', 'steady', { teamOverride: rubyLanLuTeam, petOverride: rubyLanLuPets }),
  };

  // Sensitivity 2: Ruby G2 7s infinite-ammo 21.7s variant (18 shots in Wave 3) on main team
  const rubyV2 = rotationsV2.heroes['103002'].v2Primary;
  const rubyExtActions = [
    ...rubyV2.actions,
    {
      step: 9,
      timeRangeSec: [19.5, 21.7],
      actionType: '普攻',
      skillId: '10300201',
      segmentLabel: 'G2延长弹药·第3波追加6连段(1176%火)',
      baseMultiplierPct: 1176,
      keepBaseMult: true,
      element: '火',
      hits: 1,
      repeat: 1,
      overloadMarksConsumed: {},
      marksGenerated: {},
    },
  ];
  output.sensitivityComparisons.rubyG2Extended21_7s = {
    label: '红宝石主队 G2 7s 无限弹药延展（21.7s 第3波18连射）',
    g2_c1: runHeroGrade('103002', 2, 'cycle1', { rotOverride: { ...rubyV2, actions: rubyExtActions, cycleDurationSec: 21.7 }, durationOverride: 21.7 }),
    g6_steady: runHeroGrade('103002', 6, 'steady', {
      rotOverride: {
        ...rubyV2,
        actions: rubyExtActions.map((a) => (a.step === 9 ? { ...a, baseMultiplierPct: 1176 * 1.15 } : a)),
        cycleDurationSec: 21.7,
      },
      durationOverride: 21.7,
    }),
  };

  // Sensitivity 3: 末音第2轮稳态 5雷2风轴 (18.6s) 0→6
  const momoV2Actions = rotationsV2.heroes['109001'].v2Primary.actions;
  const momoSteadyActions = [
    ...momoV2Actions.slice(0, 17).map((a) =>
      a.step === 2 ? { ...a, overloadMarksConsumed: { 雷: 1 }, segmentLabel: '星携技·普攻追击(消上轮结余1雷→获璀璨)' } : a
    ),
    {
      step: 18,
      timeRangeSec: [15.4, 16.4],
      actionType: '星鸣技',
      skillId: '10900112',
      segmentLabel: '星鸣技(R刷新)+追击(获璀璨)',
      baseMultiplierPct: 567,
      element: '雷',
      hits: 7,
      repeat: 1,
      overloadMarksConsumed: {},
      marksGenerated: {},
    },
    {
      step: 19,
      timeRangeSec: [16.4, 18.6],
      actionType: '普攻',
      skillId: '10900101',
      segmentLabel: '派生普攻4~5段(+1雷留入下轮稳态)',
      baseMultiplierPct: 741.3,
      element: '雷',
      hits: 17,
      repeat: 1,
      overloadMarksConsumed: {},
      marksGenerated: { 雷: 1 },
    },
  ];
  output.sensitivityComparisons.momoSteady5Thunder = {
    label: '末音第2轮起合法稳态 5雷2风轴（18.6s）',
    cycle1Tiers: buildCurve('109001', 'cycle1', {
      rotOverride: { ...rotationsV2.heroes['109001'].v2Primary, actions: momoSteadyActions },
      extraInitialMarks: { 雷: 1 },
      isSteady109001: true,
    }),
    steadyTiers: buildCurve('109001', 'steady', {
      rotOverride: { ...rotationsV2.heroes['109001'].v2Primary, actions: momoSteadyActions },
      extraInitialMarks: { 雷: 1 },
      isSteady109001: true,
    }),
  };

  // Sensitivity 4: 西芙莉雅 G2 减A 2普攻速叠风息变体 (12.6s)
  const sfV2 = rotationsV2.heroes['107001'].v2Primary;
  const sfFastActions = sfV2.actions.map((a) => (a.step === 4 ? { ...a, repeat: 2, segmentLabel: '普攻3段+露米×2(G2移动射击速叠10风语)' } : a));
  output.sensitivityComparisons.sifuliyaG2FastStack12_6s = {
    label: '西芙莉雅 G2 移动射击加速叠风息（2普攻 12.6s 变体）',
    g2_c1: runHeroGrade('107001', 2, 'cycle1', {
      rotOverride: { ...sfV2, actions: sfFastActions, cycleDurationSec: 12.6 },
      durationOverride: 12.6,
      heavyStartSIdx: 5,
    }),
    g6_c1: runHeroGrade('107001', 6, 'cycle1', {
      rotOverride: { ...sfV2, actions: sfFastActions, cycleDurationSec: 12.6 },
      durationOverride: 12.6,
      heavyStartSIdx: 5,
    }),
  };

  // Sensitivity 5: 佩佩 G0~G6 藏锋破势(4) vs 藏锋(2)+昂扬(2)
  const peiZf4Load = {
    ...teamsBest.teams['101008'].activeLoadout,
    armorSlotIds: ['1461711', '1461811', '1461911', '1462211'],
    setLabel: '藏锋破势(4)',
  };
  output.sensitivityComparisons.peipeiSet4AtHighGrade = {
    label: '佩佩 G2+ 暴击溢出换装对照：藏锋破势(4) vs 藏锋(2)+昂扬(2)',
    cycle1TiersZf4: buildCurve('101008', 'cycle1', { loadoutOverride: peiZf4Load }),
    steadyTiersZf4: buildCurve('101008', 'steady', { loadoutOverride: peiZf4Load }),
  };

  // Sensitivity 6: 8963 待核倍率不计入对照 (红宝石 G6 +15%, 佩佩 G6 +35%, 夏儿 G2 +15%)
  output.sensitivityComparisons.strict8963PendingExcluded = {
    rubyG6_noPending15: runHeroGrade('103002', 6, 'cycle1', { strictPendingOnly: true }),
    peipeiG6_noPending35: runHeroGrade('101008', 6, 'cycle1', { strictPendingOnly: true }),
    xiarG2_noPending15: runHeroGrade('109002', 2, 'cycle1', { strictPendingOnly: true }),
    xiarG6_noPending15: runHeroGrade('109002', 6, 'cycle1', { strictPendingOnly: true }),
  };

  // Sensitivity 7: 4精满精炼灵子 G0 & G6 增幅对比
  output.sensitivityComparisons.soulGrade4Check = Object.fromEntries(
    MAIN_7.map((hid) => [
      hid,
      {
        g0_soul4: runHeroGrade(hid, 0, 'cycle1', { soulGrade: 4 }).score7030,
        g6_soul4: runHeroGrade(hid, 6, 'cycle1', { soulGrade: 4 }).score7030,
      },
    ])
  );

  const outPath = path.join(WORK_DIR, 'data/grades_0to6.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
  console.log('grades_0to6.json written successfully!');
  for (const hid of MAIN_7) {
    const h = output.heroes[hid];
    const g0 = h.cycle1Tiers[0];
    const g6 = h.cycle1Tiers[6];
    const g6s = h.steadyTiers[6];
    console.log(
      `[${hid} ${h.heroName}] G0=${Math.round(g0.score7030)} -> G6_C1=${Math.round(g6.score7030)} (+${g6.cumGainPct}%) | G6_Steady=${Math.round(g6s.score7030)} (+${g6s.cumGainPct}%) | warn=${g6.warnings.length} blk=${g6.blocked}`
    );
  }
}
