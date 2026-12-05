import fs from 'node:fs';
import path from 'node:path';
import { loadWikiData, calcRotationDamage, calculateBaseStats4874 } from './calc_engine.mjs';
import { WORK_DIR } from './paths.mjs';
const data = loadWikiData();

const teamsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/teams_best.json'), 'utf8'));
const rotationsV1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const rotationsV2 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v2.json'), 'utf8'));
const petsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pets_best.json'), 'utf8'));
const petsEndgame = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/cleaned_pets_endgame.json'), 'utf8')).pets;
const petCatalog = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pet_buff_catalog.json'), 'utf8')).pets;

const petEndgameById = Object.fromEntries(petsEndgame.map((p) => [String(p.id), p]));
const petCatById = Object.fromEntries(petCatalog.map((p) => [String(p.id), p]));

const MAIN_7 = ['101010', '103002', '109001', '107001', '108001', '101008', '109002'];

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
  if (!cond) throw new Error(`[STAGE3 VERIFY FAIL] ${msg}`);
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

function runIndependentEngine(heroId, teamObj, actions, cycleDurationSec, customPetBuffs, extraMarks, extraInitialMarks = {}) {
  const actLoad = teamObj.activeLoadout;
  const initialMarks = {};
  for (const [el, cnt] of Object.entries(teamObj.markClosure?.genPool || {})) {
    initialMarks[el] = Math.min(5, cnt);
  }
  for (const [el, cnt] of Object.entries(extraMarks || {})) {
    initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  }
  for (const [el, cnt] of Object.entries(extraInitialMarks || {})) {
    initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  }
  const genInRot = {};
  for (const a of actions) {
    for (const [el, cnt] of Object.entries(a.marksGenerated || {})) {
      genInRot[el] = (genInRot[el] || 0) + cnt;
    }
  }
  const uniqueElCount = new Set([
    ...Object.keys(initialMarks).filter((k) => initialMarks[k] > 0),
    ...Object.keys(genInRot).filter((k) => genInRot[k] > 0),
  ]).size;

  const mainExtraStacks = {};
  if (heroId === '101010') mainExtraStacks['101010:10101061:攻击提高:all'] = 4;
  if (heroId === '103002') {
    mainExtraStacks['auto:hero:103002:10300261:damage:ATK:all'] = 6;
    mainExtraStacks['auto:hero:103002:10300261:critRate:ATK:all'] = 6;
  }
  if (heroId === '101008') mainExtraStacks['auto:hero:101008:10100861:penetration:ATK:all'] = 3;
  if (actLoad.soulId === '10122') {
    mainExtraStacks['soul:10122:1'] = 3;
    if (heroId === '103002') mainExtraStacks['soul:10122:0'] = 0;
  }
  if (actLoad.soulId === '10154') mainExtraStacks['soul:10154:1'] = 5;
  if (actLoad.soulId === '10237') mainExtraStacks['soul:10237:0'] = 3;

  const runWindow = (brokenFlag) => {
    const customBuffs = (customPetBuffs || []).map((b) => ({ ...b, alwaysOn: true }));
    const disabledSeries = [];
    const teamMembers = teamObj.teammates.map((tm) => {
      const det = data.heroDetails[tm.heroId];
      const eqMap = { 1: { id: tm.weaponId, level: 15, star: 6, quality: 5 } };
      for (const aid of tm.armorSlotIds) {
        eqMap[data.equipmentById.get(aid).slot] = { id: aid, level: 15, star: 6, quality: 5 };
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
        const genSum = Object.values(rotationsV1.heroes[tm.heroId]?.rotations?.[0]?.markEconomy?.generated || {}).reduce((a, b) => a + b, 0);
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
      heroId, ruleMode: '3217420', grade: 0,
      actions: actions.map((a) => ({ ...a, broken: brokenFlag })),
      cycleDurationSec,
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
  const warnings = [...rN.rows.flatMap((r) => r.warnings || []), ...rB.rows.flatMap((r) => r.warnings || [])];
  const blockedCount = rN.rows.filter((r) => r.blocked).length + rB.rows.filter((r) => r.blocked).length;
  return {
    expNormal: rN.totals.expected,
    expBroken: rB.totals.expected,
    score7030: rN.totals.expected * 0.7 + rB.totals.expected * 0.3,
    warnings,
    blockedCount,
  };
}

assert(rotationsV2.ruleMode === '3217420', `rotations_v2 ruleMode mismatch: ${rotationsV2.ruleMode}`);
assert(petsBest.ruleMode === '3217420', `pets_best ruleMode mismatch: ${petsBest.ruleMode}`);

let slotTotal = 0;
for (const hid of MAIN_7) {
  const t = teamsBest.teams[hid];
  const pb = petsBest.teams[hid];
  const rv = rotationsV2.heroes[hid];
  assert(pb, `Missing pets_best for ${hid}`);
  assert(rv, `Missing rotations_v2 for ${hid}`);

  // 1. Validate 3 pet slots
  assert(Array.isArray(pb.slots) && pb.slots.length === 3, `Expected 3 slots for ${hid}`);
  const slotPetIds = pb.slots.map((s) => String(s.petId));
  assert(new Set(slotPetIds).size === 3, `Duplicate pets in team ${hid}: ${slotPetIds.join(',')}`);
  assert(!(slotPetIds.includes('500024') && slotPetIds.includes('500298')), `Duplicate 菜鸡 500024+500298 in team ${hid}`);

  for (const s of pb.slots) {
    slotTotal++;
    const pObj = petEndgameById[String(s.petId)];
    const catObj = petCatById[String(s.petId)];
    assert(pObj && catObj, `Invalid petId ${s.petId} in ${hid}`);
    assert(Array.isArray(s.substitutes) && s.substitutes.length >= 3, `Slot ${s.slotIdx} of ${hid} has <3 substitutes`);
    for (const sub of s.substitutes) {
      assert(petEndgameById[String(sub.petId)], `Invalid sub petId ${sub.petId} in ${hid}`);
    }
    // Scope validation against pet_buff_catalog.json
    const catBuffByKey = Object.fromEntries(catObj.buffsSSS.map((b) => [b.kind + ':' + (b.element || ''), b]));
    for (const ab of s.appliedCustomBuffs || []) {
      assert(ab.kind && ab.value !== undefined, `Malformed appliedCustomBuff in ${hid} slot ${s.slotIdx}`);
      const matched = catObj.buffsSSS.find((b) => b.kind === ab.kind && (b.element || undefined) === (ab.element || undefined));
      assert(matched, `Buff ${ab.name} (${ab.kind}) does not exist on pet ${s.petId} in catalog!`);
      if (matched.slotRestriction === 'mainOnly') {
        assert(s.slotIdx === 0, `Scope violation: mainOnly buff ${ab.name} placed in teammate slot ${s.slotIdx} for ${hid}`);
      }
      if (matched.slotRestriction === 'teammateOnly') {
        assert(s.slotIdx !== 0, `Scope violation: teammateOnly buff ${ab.name} placed in mainC slot 0 for ${hid}`);
      }
    }
  }

  // 2. Recompute pets_best on teams_best baseline rotation (without pets & with pets)
  const use3Mag = hid === '103002' && t.rotationUsed === '103002_entry_thunder_3mag';
  const baseRot = rotationsV1.heroes[hid].rotations[0];
  const baseActions = use3Mag ? RUBY_3MAG_ACTIONS : baseRot.actions;
  const baseDur = use3Mag ? 19.5 : baseRot.cycleDurationSec;

  const rBaseNoPet = runIndependentEngine(hid, t, baseActions, baseDur, [], {});
  const errBaseNoPet = Math.abs(rBaseNoPet.score7030 - pb.metricsWithoutPets.score7030) / pb.metricsWithoutPets.score7030;
  assert(errBaseNoPet < 0.001, `pets_best metricsWithoutPets mismatch for ${hid}: ${rBaseNoPet.score7030} vs ${pb.metricsWithoutPets.score7030}`);

  const rBaseWithPet = runIndependentEngine(hid, t, baseActions, baseDur, pb.combinedCustomBuffs, pb.combinedExtraMarks);
  const errBaseWithPet = Math.abs(rBaseWithPet.score7030 - pb.metricsWithPets.score7030) / pb.metricsWithPets.score7030;
  assert(errBaseWithPet < 0.001, `pets_best metricsWithPets mismatch for ${hid}: ${rBaseWithPet.score7030} vs ${pb.metricsWithPets.score7030}`);

  // 3. Recompute rotations_v2 v2Primary (noPet & withPets)
  const v2p = rv.v2Primary;
  assert(Array.isArray(v2p.actions) && v2p.actions.length > 0, `Empty v2Primary actions for ${hid}`);
  assert(v2p.cycleDurationSec > 0, `Invalid cycleDurationSec for ${hid}`);

  const rV2NoPet = runIndependentEngine(hid, t, v2p.actions, v2p.cycleDurationSec, [], {});
  assert(rV2NoPet.blockedCount === 0 && rV2NoPet.warnings.length === 0, `Engine warnings/blocked on v2Primary (noPet) for ${hid}: ${rV2NoPet.warnings.join('; ')}`);
  const errV2NoPet = Math.abs(rV2NoPet.score7030 - v2p.metricsNoPet.score7030) / v2p.metricsNoPet.score7030;
  assert(errV2NoPet < 0.001, `rotations_v2 v2Primary metricsNoPet mismatch for ${hid}: ${rV2NoPet.score7030} vs ${v2p.metricsNoPet.score7030}`);

  const rV2WithPet = runIndependentEngine(hid, t, v2p.actions, v2p.cycleDurationSec, pb.combinedCustomBuffs, pb.combinedExtraMarks);
  assert(rV2WithPet.blockedCount === 0 && rV2WithPet.warnings.length === 0, `Engine warnings/blocked on v2Primary (withPets) for ${hid}: ${rV2WithPet.warnings.join('; ')}`);
  const errV2WithPet = Math.abs(rV2WithPet.score7030 - v2p.metricsWithPets.score7030) / v2p.metricsWithPets.score7030;
  assert(errV2WithPet < 0.001, `rotations_v2 v2Primary metricsWithPets mismatch for ${hid}: ${rV2WithPet.score7030} vs ${v2p.metricsWithPets.score7030}`);

  console.log(`[VERIFY PASS] ${hid} ${rv.heroName}: PetsBase=${Math.round(rBaseWithPet.score7030)} (err=${(errBaseWithPet*100).toFixed(4)}%) | v2Primary=${Math.round(rV2WithPet.score7030)} (err=${(errV2WithPet*100).toFixed(4)}%) | 0 warnings`);
}

assert(slotTotal === 21, `Expected 21 slots total, got ${slotTotal}`);

// 4. Verify Markdown reports
const doc04 = fs.readFileSync(path.join(WORK_DIR, 'output/04_配队后连招二次优化.md'), 'utf8');
const doc05 = fs.readFileSync(path.join(WORK_DIR, 'output/05_全配队奇波搭配与下位替代.md'), 'utf8');
assert(doc04.length > 8000, `04 md too short: ${doc04.length}`);
assert(doc05.length > 8000, `05 md too short: ${doc05.length}`);
assert(!/TODO|待补充|占位符|TBD/i.test(doc04), 'Found placeholder in 04 md');
assert(!/TODO|待补充|占位符|TBD/i.test(doc05), 'Found placeholder in 05 md');

const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
for (const hid of MAIN_7) {
  const rv = rotationsV2.heroes[hid];
  const pb = petsBest.teams[hid];
  assert(doc04.includes(rv.heroName) && doc04.includes(fmtInt(rv.v2Primary.metricsWithPets.score7030)), `04 md missing hero or score for ${hid}`);
  assert(doc05.includes(pb.heroName) && doc05.includes(fmtInt(pb.metricsWithPets.score7030)), `05 md missing hero or score for ${hid}`);
  for (const s of pb.slots) {
    assert(doc05.includes(s.petName), `05 md missing pet ${s.petName} for ${hid}`);
  }
}
assert(doc04.includes('6,854,568') && doc05.includes('6,854,568'), 'Missing Ruby unlocked Lan+Lu+ThunderPet score 6,854,568 in reports');
assert(doc05.includes('雷雷云') && doc05.includes('99.97%'), 'Missing 雷雷云 double-element insight in 05 md');
assert(doc05.includes('开朗·卓越') && doc05.includes('开心果·卓越'), 'Missing innateFactors section in 05 md');

console.log('ALL STAGE 3 VERIFICATION CHECKS PASSED! (21/21 slots, 7/7 heroes, 0 warnings, <0.1% error)');
