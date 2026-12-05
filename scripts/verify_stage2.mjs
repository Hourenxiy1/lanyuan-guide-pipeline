import fs from 'node:fs';
import path from 'node:path';
import { loadWikiData, calcRotationDamage, calculateBaseStats4874 } from './calc_engine.mjs';
import { WORK_DIR } from './paths.mjs';
const data = loadWikiData();
const rotationsData = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const teamsBestPath = path.join(WORK_DIR, 'data/teams_best.json');
const doc02Path = path.join(WORK_DIR, 'output/02_装备最优解_猛攻爆发破坏.md');
const doc03Path = path.join(WORK_DIR, 'output/03_最佳配队与下位替代_猛攻爆发.md');

const RUBY_3MAG_ACTIONS = [
  { step: 1, timeRangeSec: [0, 1.4], actionType: '星携技', skillId: '10300221', segmentLabel: '星携技·入场(消1雷→实测获12发弹药)', baseMultiplierPct: 504, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: { '雷': 1 }, marksGenerated: {} },
  { step: 2, timeRangeSec: [1.4, 5.8], actionType: '普攻', skillId: '10300201', segmentLabel: '第1波强化普攻12连段', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  { step: 3, timeRangeSec: [5.8, 6.4], actionType: '重击', skillId: '10300201', segmentLabel: '重击(装弹+产1火印记)', baseMultiplierPct: 0, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '火': 1 } },
  { step: 4, timeRangeSec: [6.4, 7.6], actionType: '星鸣技', skillId: '10300212', segmentLabel: '星鸣技(消1火→+12弹)', baseMultiplierPct: 300.3, element: '火', hits: 7, repeat: 1, overloadMarksConsumed: { '火': 1 }, marksGenerated: {} },
  { step: 5, timeRangeSec: [7.6, 12.0], actionType: '普攻', skillId: '10300201', segmentLabel: '第2波强化普攻12连段', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  { step: 6, timeRangeSec: [12.0, 12.6], actionType: '重击', skillId: '10300201', segmentLabel: '重击(第2次产1火印记)', baseMultiplierPct: 0, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '火': 1 } },
  { step: 7, timeRangeSec: [12.6, 15.1], actionType: '星决技', skillId: '10300213', segmentLabel: '星决技(消1火1雷→无限弹药满红温)', baseMultiplierPct: 2545, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: { '火': 1, '雷': 1 }, marksGenerated: {} },
  { step: 8, timeRangeSec: [15.1, 19.5], actionType: '普攻', skillId: '10300201', segmentLabel: '第3波强化普攻12连段(无限弹药)', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
];

function assert(cond, msg) {
  if (!cond) throw new Error(`[ASSERT FAIL] ${msg}`);
}

const tb = JSON.parse(fs.readFileSync(teamsBestPath, 'utf8'));
assert(tb.ruleMode === '3217420', `Expected ruleMode 3217420, got ${tb.ruleMode}`);

const MAIN_7 = ['101010', '103002', '109001', '107001', '108001', '101008', '109002'];
const TARGET_11 = [...MAIN_7, '107003', '111001', '112001', '199003'];

// 1. Check equipReviews (11 heroes)
for (const hid of TARGET_11) {
  const eqRev = tb.equipReviews?.[hid];
  assert(eqRev, `Missing equipReviews for ${hid}`);
  assert(data.equipmentById.get(eqRev.weaponId), `Invalid weaponId ${eqRev.weaponId} for ${hid}`);
  assert(Array.isArray(eqRev.armorSlotIds) && eqRev.armorSlotIds.length === 4, `Invalid armorSlotIds for ${hid}`);
  for (const aid of eqRev.armorSlotIds) {
    assert(data.equipmentById.get(aid), `Invalid armorId ${aid} for ${hid}`);
  }
  const soul = data.soulsById.get(eqRev.soulId);
  assert(soul, `Invalid soulId ${eqRev.soulId} for ${hid}`);
  const heroProf = data.loadout.heroes[hid].profession;
  assert(soul.profession === '0' || soul.profession === heroProf, `Soul ${eqRev.soulId} profession mismatch for ${hid}`);
}

// 2. Check 7 teams (21 slots + engine re-verification)
const HEALER_IDS = new Set(['107002', '108002', '112002']);
const BREAKER_IDS = new Set(['107003', '111001', '112001', '199003']);

function getBreakerChaseBuff(heroId) {
  switch (heroId) {
    case '107003': return { id: 'chase:107003', name: '阿比·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '111001': return { id: 'chase:111001', name: '法兰塔·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    case '112001': return { id: 'chase:112001', name: '姬瑟贝露·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '199003': return { id: 'chase:199003', name: '诺诺·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    default: return null;
  }
}

for (const hid of MAIN_7) {
  const t = tb.teams?.[hid];
  assert(t, `Missing team for ${hid}`);
  assert(Array.isArray(t.teammates) && t.teammates.length === 2, `Expected 2 teammates for ${hid}`);
  const [tm1, tm2] = t.teammates;
  assert(tm1.heroId !== hid && tm2.heroId !== hid && tm1.heroId !== tm2.heroId, `Duplicate hero in team for ${hid}`);
  assert(tm1.setId !== tm2.setId, `Duplicate 4pc support set ${tm1.setId} in team for ${hid}`);

  for (const tm of [tm1, tm2]) {
    assert(data.heroDetails[tm.heroId], `Invalid teammate heroId ${tm.heroId}`);
    assert(data.equipmentById.get(tm.weaponId), `Invalid teammate weaponId ${tm.weaponId}`);
    assert(data.setsById.get(String(tm.setId)), `Invalid teammate setId ${tm.setId}`);
    assert(Array.isArray(tm.armorSlotIds) && tm.armorSlotIds.length === 4, `Teammate armorSlotIds must have 4 slots for ${tm.heroId}`);
    for (const aid of tm.armorSlotIds) {
      const aObj = data.equipmentById.get(aid);
      assert(aObj && String(aObj.set?.id) === String(tm.setId), `Armor ${aid} set mismatch (expected ${tm.setId}, got ${aObj?.set?.id})`);
    }
    const sObj = data.soulsById.get(tm.soulId);
    assert(sObj && (sObj.profession === '0' || sObj.profession === data.loadout.heroes[tm.heroId].profession), `Teammate soul ${tm.soulId} invalid/mismatched for ${tm.heroId}`);
    if (String(tm.setId) === '15') assert(HEALER_IDS.has(tm.heroId), `Set 15 (愈伤的慈悲) assigned to non-healer ${tm.heroId}`);
  }

  // Re-run engine to verify expNormal and expBroken match within <0.1%
  const actLoad = t.activeLoadout;
  assert(actLoad && actLoad.weaponId && actLoad.armorSlotIds?.length === 4 && actLoad.soulId, `Incomplete activeLoadout for ${hid}`);
  const use3Mag = hid === '103002' && t.rotationUsed === '103002_entry_thunder_3mag';
  const baseRot = rotationsData.heroes[hid].rotations[0];
  const actions = use3Mag ? RUBY_3MAG_ACTIONS : baseRot.actions;
  const dur = use3Mag ? 19.5 : baseRot.cycleDurationSec;

  const initialMarks = {};
  for (const [el, cnt] of Object.entries(t.markClosure?.genPool || {})) {
    initialMarks[el] = Math.min(5, cnt);
  }
  const uniqueElCount = new Set([
    ...Object.keys(t.markClosure?.genPool || {}).filter((k) => t.markClosure.genPool[k] > 0),
    ...Object.keys((use3Mag ? { '火': 2 } : baseRot.markEconomy?.generated) || {}),
  ]).size;

  const mainExtraStacks = {};
  if (hid === '101010') mainExtraStacks['101010:10101061:攻击提高:all'] = 4;
  if (hid === '103002') {
    mainExtraStacks['auto:hero:103002:10300261:damage:ATK:all'] = 6;
    mainExtraStacks['auto:hero:103002:10300261:critRate:ATK:all'] = 6;
  }
  if (hid === '101008') mainExtraStacks['auto:hero:101008:10100861:penetration:ATK:all'] = 3;
  if (actLoad.soulId === '10122') {
    mainExtraStacks['soul:10122:1'] = 3;
    if (hid === '103002') mainExtraStacks['soul:10122:0'] = 0;
  }
  if (actLoad.soulId === '10154') mainExtraStacks['soul:10154:1'] = 5;
  if (actLoad.soulId === '10237') mainExtraStacks['soul:10237:0'] = 3;

  const runWindow = (brokenFlag) => {
    const customBuffs = [];
    const disabledSeries = [];
    const teamMembers = [tm1, tm2].map((tm) => {
      const det = data.heroDetails[tm.heroId];
      const eqMap = { 1: { id: tm.weaponId, level: 15, star: 6, quality: 5 } };
      for (const aid of tm.armorSlotIds) {
        const aObj = data.equipmentById.get(aid);
        eqMap[aObj.slot] = { id: aid, level: 15, star: 6, quality: 5 };
      }
      const sObj = data.soulsById.get(tm.soulId);
      const st = calculateBaseStats4874(det.numeric, data.loadout, {
        level: 100, rank: det.numeric.ranks.length, runeSlots: det.numeric.ranks.at(-1).runes.map((r) => r.slot),
        favorability: 5, grade: tm.grade || 0,
        soul: { id: tm.soulId, level: sObj.maxLevel, rank: 4, grade: 0 },
        equipment: eqMap,
      });
      const byId = Object.fromEntries(st.rows.map((r) => [r.id, r]));
      const supportStats = { '1': byId['1']?.total || 0, '3': byId['3']?.total || 0, '5': byId['5']?.black || 0, '229': byId['229']?.black || 0, baseDefense: byId['3']?.black || 0 };
      const stacks = {};
      if (tm.heroId === '101014') stacks['101014:10101461:全队全属性增伤:all'] = 2;
      if (tm.heroId === '101007') stacks['101007:10100761:重击增伤:all'] = 2;
      if (tm.heroId === '107002') stacks['107002:10700261:种子对应增伤:木'] = 4;
      if (tm.heroId === '108003') stacks['108003:10800301:追猎:雷'] = 3;
      if (tm.heroId === '111001') stacks['111001:11100161:追击暴伤:all'] = 3;
      if (tm.heroId === '199008') stacks['199008:19900861:光木增伤:光'] = 3;
      if (tm.heroId === '101003') stacks['寒悠悠:灼灼:all'] = 2;
      if (tm.heroId === '112001' && !brokenFlag) disabledSeries.push('support-series:112001:11200113:破架势后全队攻击');
      if (tm.soulId === '10083') stacks['soul:10083:1'] = 4;
      if (tm.soulId === '10018') stacks['soul:10018:0'] = 5;
      if (tm.soulId === '10196') stacks['soul:10196:0'] = Math.min(9, Math.max(1, uniqueElCount));
      if (tm.soulId === '10241') {
        const genSum = Object.values(rotationsData.heroes[tm.heroId]?.rotations?.[0]?.markEconomy?.generated || {}).reduce((a, b) => a + b, 0);
        stacks['soul:10241:0'] = Math.min(5, Math.max(1, genSum));
      }
      if (tm.soulId === '10238' && !brokenFlag) disabledSeries.push('soul:10238');
      if (brokenFlag) {
        const cb = getBreakerChaseBuff(tm.heroId);
        if (cb) customBuffs.push(cb);
      }
      return {
        heroId: tm.heroId, grade: tm.grade || 0, setId: String(tm.setId), setPieces: 4,
        soul: { id: tm.soulId, level: sObj.maxLevel, grade: 0 }, supportStats, effectStacks: stacks,
      };
    });

    return calcRotationDamage(data, {
      heroId: hid, ruleMode: '3217420', grade: 0,
      actions: actions.map((a) => ({ ...a, broken: brokenFlag })),
      cycleDurationSec: dur,
      initialMarks,
      computeImpacts: false,
      customBuffs,
      disabledSeries,
      loadoutConfig: {
        equipment: [{ id: actLoad.weaponId, level: 15, star: 6, quality: 5 }, ...actLoad.armorSlotIds.map((id) => ({ id, level: 15, star: 6, quality: 5 }))],
        soul: { id: actLoad.soulId, level: data.soulsById.get(actLoad.soulId).maxLevel, grade: 0 },
        effectStacks: mainExtraStacks,
        teamMembers,
      },
    });
  };

  const rN = runWindow(false);
  const rB = runWindow(true);
  const errN = Math.abs(rN.totals.expected - t.metrics.expNormal) / t.metrics.expNormal;
  const errB = Math.abs(rB.totals.expected - t.metrics.expBroken) / t.metrics.expBroken;
  console.log(`[VERIFY] ${hid} ${t.heroName}: Norm=${Math.round(rN.totals.expected)} vs ${Math.round(t.metrics.expNormal)} (err=${(errN*100).toFixed(4)}%) | Brk=${Math.round(rB.totals.expected)} vs ${Math.round(t.metrics.expBroken)} (err=${(errB*100).toFixed(4)}%)`);
  assert(errN < 0.001, `Normal expected mismatch >= 0.1% for ${hid}`);
  assert(errB < 0.001, `Broken expected mismatch >= 0.1% for ${hid}`);
}

// 3. Check markdown reports existence and completeness
const md02 = fs.readFileSync(doc02Path, 'utf8');
const md03 = fs.readFileSync(doc03Path, 'utf8');
assert(md02.length > 5000, '02_装备最优解_猛攻爆发破坏.md too short');
assert(md03.length > 5000, '03_最佳配队与下位替代_猛攻爆发.md too short');
assert(!/TODO|待补充|占位符|TBD/i.test(md02) && !/TODO|待补充|占位符|TBD/i.test(md03), 'Found placeholder in markdown reports');
for (const hid of TARGET_11) {
  assert(md02.includes(data.heroDetails[hid].title), `02 md missing hero ${hid}`);
}
for (const hid of MAIN_7) {
  assert(md03.includes(data.heroDetails[hid].title), `03 md missing hero ${hid}`);
}
assert(md02.includes('12 发弹药') || md02.includes('12发弹药'), '02 md missing Ruby 12 ammo note');
assert(md03.includes('12 发弹药') || md03.includes('12发弹药'), '03 md missing Ruby 12 ammo note');

console.log('ALL STAGE 2 VERIFICATION CHECKS PASSED!');
