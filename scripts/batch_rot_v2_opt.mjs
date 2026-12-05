import fs from 'node:fs';
import path from 'node:path';
import { loadWikiData, calcRotationDamage, calculateBaseStats4874 } from './calc_engine.mjs';
import { WORK_DIR } from './paths.mjs';
const data = loadWikiData();
const teamsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/teams_best.json'), 'utf8'));
const rotationsV1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const petCandidates = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pet_candidates.json'), 'utf8'));
const petCatalog = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/pet_buff_catalog.json'), 'utf8')).pets;
const teamCandidates = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/team_candidates.json'), 'utf8'));

const petById = Object.fromEntries(petCatalog.map((p) => [p.id, p]));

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

function getBreakerChaseBuff(heroId) {
  switch (heroId) {
    case '107003': return { id: 'chase:107003', name: '阿比·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '111001': return { id: 'chase:111001', name: '法兰塔·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    case '112001': return { id: 'chase:112001', name: '姬瑟贝露·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '199003': return { id: 'chase:199003', name: '诺诺·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    default: return null;
  }
}

function getHeroElements(heroId) {
  return (data.heroDetails[heroId]?.subtitle || '').split(/[、,，\s]+/).filter(Boolean);
}

function resolveTeamPetsEffects(heroId, petIds) {
  const heroEls = new Set(getHeroElements(heroId));
  const customBuffs = [];
  const extraMarks = {};
  const slotNames = ['mainC', 'teammate1', 'teammate2'];
  petIds.forEach((pid, idx) => {
    if (!pid) return;
    const pc = petById[pid];
    if (!pc) return;
    for (const [el, cnt] of Object.entries(pc.marksGenerated)) {
      extraMarks[el] = (extraMarks[el] || 0) + cnt;
    }
    for (const b of pc.buffsSSS) {
      if (b.slotRestriction === 'mainOnly' && idx !== 0) continue;
      if (b.slotRestriction === 'teammateOnly' && idx === 0) continue;
      if (b.requiredHeroElement && !heroEls.has(b.requiredHeroElement)) continue;
      customBuffs.push({ ...b, slotSource: slotNames[idx], petId: pid, petName: pc.name });
    }
  });
  return { customBuffs, extraMarks };
}

function evalRotation(heroId, teamObj, petIds, actions, cycleDurationSec, overrideMainLoadout = null, extraInitialMarks = {}) {
  const actLoad = overrideMainLoadout || teamObj.activeLoadout;
  const { customBuffs: petBuffs, extraMarks } = resolveTeamPetsEffects(heroId, petIds);

  const initialMarks = {};
  for (const [el, cnt] of Object.entries(teamObj.markClosure?.genPool || {})) {
    initialMarks[el] = Math.min(5, cnt);
  }
  for (const [el, cnt] of Object.entries(extraMarks)) {
    initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  }
  for (const [el, cnt] of Object.entries(extraInitialMarks)) {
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
    const customBuffs = [...petBuffs];
    const disabledSeries = [];
    const teamMembers = teamObj.teammates.map((tm) => {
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
  const expNormal = rN.totals.expected;
  const expBroken = rB.totals.expected;
  const score7030 = expNormal * 0.7 + expBroken * 0.3;
  const dpsNormal = expNormal / cycleDurationSec;
  const dpsBroken = expBroken / cycleDurationSec;
  const dps7030 = score7030 / cycleDurationSec;
  return {
    dur: cycleDurationSec,
    expNormal: Number(expNormal.toFixed(2)),
    expBroken: Number(expBroken.toFixed(2)),
    score7030: Number(score7030.toFixed(2)),
    dpsNormal: Number(dpsNormal.toFixed(2)),
    dpsBroken: Number(dpsBroken.toFixed(2)),
    dps7030: Number(dps7030.toFixed(2)),
    overloadSharePct: Number(rN.totals.overloadDamageSharePct.toFixed(2)),
    consumedMarks: rN.overloadSummary.totalConsumedMarksByElement,
    warnings: rN.rows.flatMap((r) => r.warnings || []),
    stepsSummary: rN.rows.map((r) => ({ step: r.stepIndex + 1, time: r.time, name: r.name, expected: Number(r.expected.toFixed(0)), consumed: r.consumedMarks })),
  };
}

const report = {};

// ==========================================
// 1. 101010 涂山小玉
// ==========================================
{
  const hid = '101010';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [岚音花, 绒心布里尼, 驮驮龙]
  const v1 = rotationsV1.heroes[hid].rotations[0];

  // v1 solo vs v1+team+pets
  const rV1Team = evalRotation(hid, t, [null, null, null], v1.actions, v1.cycleDurationSec);
  const rV1Pets = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec);

  // Test v2a: Move Step 9 星决技 earlier? No, wait: if Step 2 E consumes 1 光 (leaving 2 光 for R), what if we SKIP consuming 光 on E? No, E automatically consumes 1 光 if available.
  // Test v2b: What if Step 1 星携技 consumes 1 风, Step 3 特殊重击 consumes 1 风? In v1, step1 & step3 had cons={}, while step5=1风, step8=1风, step9=3风3光 (total 5风). Wait: can Step 1 星携技 consume 1风 instead of wasting/skipping? Wait: initial 风=2, A3~5=+1, 重击=+2 -> total 5 风. Step1+Step3+Step5+Step8+Step9 already consumes 5 风 if step1=0, step3=0, step5=1, step8=1, step9=3!
  // What if we reorder to get 结缘 earlier or extend/cut? Wait: Step 1 星携(1.2) -> Step 2 星鸣(1.2) -> Step 3 特殊重击(0.9, +40缘) -> Step 4 A3~5(1.8) -> Step 5 特殊重击(0.9, +40缘) -> Step 6 重击(1.1, +20=100缘, 结缘10s!) -> Step 7-8 结缘A3+强特重 -> Step 9 R(刷新结缘10s!) -> Step 10 强特重 -> Step 11-12 结缘A3+强特重.
  // What if Step 9 R is cast at Step 7 (BEFORE 结缘A3+强特重) so 结缘A3+强特重 don't waste 缘结刷新, or what if we add a 3rd 结缘A3+强特重 (16.2 -> 18.7s) inside the refreshed 10s 结缘 window?!
  const v2_ext = [
    ...v1.actions,
    { step: 13, timeRangeSec: [16.2, 17.6], actionType: '普攻', skillId: '10101001', segmentLabel: '结缘·普攻3段(第3轮)', baseMultiplierPct: 798, element: '风', hits: 1, repeat: 1, xiaoyuBonded: true, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 14, timeRangeSec: [17.6, 18.7], actionType: '强化重击', skillId: '10101001', segmentLabel: '结缘·强化派生重击(第3轮收尾)', baseMultiplierPct: 454, element: '风', hits: 1, repeat: 1, xiaoyuBonded: true, overloadMarksConsumed: {}, marksGenerated: {} },
  ];
  const rV2ExtPets = evalRotation(hid, t, bestPets, v2_ext, 18.7);

  // Also test 4-piece 长空 vs 长空2+行旅2 with bestPets (since光超限 unlocked!)
  const soloLoad = t.soloRecommendedLoadout; // 长空4!
  const rV1Pets_Set4 = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec, soloLoad);

  // Also test 4-光 pet combo [晶晶萤, 绒心布里尼, 驮驮龙] on v1
  const rV1Pets_4Light = evalRotation(hid, t, ['500367', '500313', '500206'], v1.actions, v1.cycleDurationSec);

  report[hid] = {
    heroName: t.heroName,
    v1_teamNoPet: rV1Team,
    v1_teamWithBestPets: rV1Pets,
    v2_extWithBestPets: rV2ExtPets,
    check_Set4Changkong_WithBestPets: rV1Pets_Set4,
    check_4LightPets: rV1Pets_4Light,
  };
}

// ==========================================
// 2. 103002 红宝石
// ==========================================
{
  const hid = '103002';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [燎焰炽龙, 柯瑞夏, 流光烬灭星喵]
  const v1Base = rotationsV1.heroes[hid].rotations[0]; // 2-mag 19.7s

  const rV1_2mag_NoPet = evalRotation(hid, t, [null, null, null], v1Base.actions, v1Base.cycleDurationSec);
  const rV1_3mag_NoPet = evalRotation(hid, t, [null, null, null], RUBY_3MAG_ACTIONS, 19.5);
  const rV2_3mag_BestPets = evalRotation(hid, t, bestPets, RUBY_3MAG_ACTIONS, 19.5);

  // Test 3-mag with Thunder pet closing R's 1雷 (e.g. 燎焰炽龙 + 柯瑞夏 + 霆羽兽 or 电锯螳)
  const rV2_3mag_ClosedThunder = evalRotation(hid, t, ['500766', '500537', '500168'], RUBY_3MAG_ACTIONS, 19.5);

  // Test 4-mag with Thunder pet (since R consumes 1火1雷 -> 10s infinite ammo -> fits extra 4th wave 12-hit enhanced normal!)
  const ruby4MagActions = [
    ...RUBY_3MAG_ACTIONS,
    { step: 9, timeRangeSec: [19.5, 22.6], actionType: '普攻', skillId: '10300201', segmentLabel: '第4波强化普攻8~12连段(10s无限弹药尾窗)', baseMultiplierPct: 1932, element: '火', hits: 1, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  ];
  const rV2_4mag_ClosedThunder = evalRotation(hid, t, ['500766', '500537', '500168'], ruby4MagActions, 23.9);

  // Also test Ruby Alt Team #2: 兰香子 + 璐璐卡 + 霆羽兽 (unlocking 3-mag!)
  const lanLuPair = teamCandidates.heroes['103002'].top5PairsPureNormal[0];
  const pseudoLanLu = {
    ...t,
    teammates: [
      { ...lanLuPair.tm1, grade: 0 },
      { ...lanLuPair.tm2, grade: 0 },
    ],
    markClosure: { genPool: lanLuPair.markInfo.genPool },
  };
  const rLanLu_3mag_WithThunderPet = evalRotation(hid, pseudoLanLu, ['500766', '500537', '500168'], RUBY_3MAG_ACTIONS, 19.5);
  const rLanLu_3mag_With2ThunderPets = evalRotation(hid, pseudoLanLu, ['500766', '500070', '500168'], RUBY_3MAG_ACTIONS, 19.5);

  report[hid] = {
    heroName: t.heroName,
    v1_2mag_NoPet: rV1_2mag_NoPet,
    v1_3mag_NoPet: rV1_3mag_NoPet,
    v2_3mag_BestPets: rV2_3mag_BestPets,
    v2_3mag_ClosedThunderPet: rV2_3mag_ClosedThunder,
    v2_4mag_ClosedThunderPet: rV2_4mag_ClosedThunder,
    altTeam_LanLu_3mag_1ThunderPet: rLanLu_3mag_WithThunderPet,
    altTeam_LanLu_3mag_2ThunderPets: rLanLu_3mag_With2ThunderPets,
  };
}

// ==========================================
// 3. 109001 末音
// ==========================================
{
  const hid = '109001';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [电锯螳, 柯瑞夏, 流光烬灭星喵]
  const v1 = rotationsV1.heroes[hid].rotations[0];

  const rV1Team = evalRotation(hid, t, [null, null, null], v1.actions, v1.cycleDurationSec);
  const rV1Pets = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec);

  // Notice! With 电锯螳 (+1 雷 in initialMarks), step 2 星携·追击 CAN consume 1 雷 (in v1 step 2 had cons={})!
  // Let's trace marks if step 2 consumes 1 雷:
  // initial: 雷=1 (电锯螳), 风=2 (米砂).
  // s2 星携追击: cons 1雷 -> 雷=0. s5 A5: gen 1雷 -> 雷=1. s8 E1追击: cons 1雷 -> 雷=0. s11 A5: gen 1雷 -> 雷=1.
  // s15 E2追击: cons 1雷 -> 雷=0. s16 A4~5: gen 1雷 -> 雷=1. s17 R: cons 2雷2风 -> actually only 1雷 left unless s18 consumes after or we keep A5 before R!
  // Wait: in v1, s2 cons={}, s8 cons 1雷, s15 cons 1雷, s17 R cons 2雷2风 -> total 4 雷 consumed! With 电锯螳 (+1 雷) + 4 self-gen = 5 雷 total!
  // So s2 (1雷) + s8 (1雷) + s15 (1雷) + s17 R (2雷)! Let's verify: 1(init) - 1(s2) + 1(s5) - 1(s8) + 1(s11) - 1(s15) + 1(s16) = 1 at s17! Wait: where is the 5th? s18!
  // What if s18 is BEFORE R, or s18 consumes 1雷 after R? Wait: s18 is `星鸣技(R刷新)+追击+A4~5收尾` which ALREADY gives +1 雷 for NEXT rotation, OR in v2 we split s18 cleanly into `s18 星鸣技(R刷新)+追击 (cons 1 雷 if available)` + `s19 A4~5收尾 (gen 1 雷)`, AND test putting s2 cons 1雷 + skipping s13重击 or compressing A4~5!
  const v2_s2Cons = v1.actions.map((a) => {
    if (a.step === 2) return { ...a, overloadMarksConsumed: { '雷': 1 }, segmentLabel: '星携技·普攻追击(消电锯螳1雷→获璀璨)' };
    return a;
  });
  // What if we also put an A5 or reorder so R gets 2雷2风 AND s2 gets 1雷? Wait: s18 in v1 had mult=1308.3% (E+追击+A4~5) and gen={雷:1}. If we swap s17 R and s16? No, s16 generates 1雷 for R. If s2 consumes 1雷, R gets 1雷2风, and total 雷 consumed is STILL 4 (s2=1, s8=1, s15=1, s17=1) PLUS s18's E追击 after A4~5? Let's test splitting s18 into A4~5(741.3%, gen 1雷) -> E+追击(567%, cons 1雷), vs original s18!
  const v2_split18 = [
    ...v2_s2Cons.slice(0, 17),
    { step: 18, timeRangeSec: [15.4, 16.4], actionType: '星鸣技', skillId: '10900112', segmentLabel: '星鸣技(R刷新)+追击(消余雷)', baseMultiplierPct: 567, element: '雷', hits: 7, repeat: 1, overloadMarksConsumed: { '雷': 1 }, marksGenerated: {} },
    { step: 19, timeRangeSec: [16.4, 18.6], actionType: '普攻', skillId: '10900101', segmentLabel: '普攻第4~5段收尾(+1雷蓄入下轮)', baseMultiplierPct: 741.3, element: '雷', hits: 17, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '雷': 1 } },
  ];
  // Wait: if R consumes 2雷2风 at s17, 雷=0 at s18! If s18 only has 1雷 at s17 (because s2 took 1雷), R takes 1雷2风 (雷=0), so s18 has 0雷. What if s18 puts A4~5 BEFORE E追击? Then A4~5 generates 1雷, and E追击 consumes 1雷 (total 5雷 consumed!!):
  // V2 steady-state (from rotation 2+): keeps 100% legal order s18 E(R刷新)+追击 -> s19 派生A4~5 (+1雷 carryover),
  // so initial thunder = 1(电锯螳) + 1(carryover from prev s19) = 2 thunder!
  // Then s2(1) + s8(1) + s15(1) + s17 R(2) consumes ALL 5 thunder + 2 wind legally with 0 warnings!
  const v2_steady5thunder = [
    ...v2_s2Cons.slice(0, 17),
    { step: 18, timeRangeSec: [15.4, 16.4], actionType: '星鸣技', skillId: '10900112', segmentLabel: '星鸣技(R刷新)+追击(获璀璨)', baseMultiplierPct: 567, element: '雷', hits: 7, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 19, timeRangeSec: [16.4, 18.6], actionType: '普攻', skillId: '10900101', segmentLabel: '派生普攻4~5段(+1雷留入下轮稳态)', baseMultiplierPct: 741.3, element: '雷', hits: 17, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '雷': 1 } },
  ];

  report[hid] = {
    heroName: t.heroName,
    v1_teamNoPet: rV1Team,
    v1_teamWithBestPets: rV1Pets,
    v2Primary_NoPet: rV1Team,
    v2Primary_Pets: rV1Pets,
    v2_s2Cons: evalRotation(hid, t, bestPets, v2_s2Cons, v1.cycleDurationSec),
    v2_steady5thunder_18_6s: evalRotation(hid, t, bestPets, v2_steady5thunder, v1.cycleDurationSec, null, { '雷': 1 }),
  };
}

// ==========================================
// 4. 107001 西芙莉雅
// ==========================================
{
  const hid = '107001';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [岚音花, 莱朵斯, 柯瑞夏]
  const v1 = rotationsV1.heroes[hid].rotations[0]; // 14s
  const v1Quick = rotationsV1.heroes[hid].rotations[1]; // 4.8s

  const rV1Team = evalRotation(hid, t, [null, null, null], v1.actions, v1.cycleDurationSec);
  const rV1Pets = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec);
  const rV1QuickPets = evalRotation(hid, t, bestPets, v1Quick.actions, v1Quick.cycleDurationSec);

  // Test v2: In 14s axis, she casts 普攻 x3 (4.2s) just to stack 10 风语 -> 风息 (+18% 超限伤 & +1风). Wait: 3 normals only give 258.2% * 3 = 774.6% in 4.2s (184%/s), while 4x重击 takes 4.4s + 绽放 0.6s = 5.0s!
  // What if she casts R AFTER 重击4层绽放 (same as v1) vs dropping 1 normal? No, she needs 风语10层 for 风息 (+18% overload & 绽放 trigger). Wait: what if she casts R right after E+A3 (if marks already 2木2风 from 莱朵斯+米砂!) vs after 绽放? No, 绽放 consumes 1风 so she needs A3's +1风 before 绽放+R!
  // What about testing adding a fast E/重击 or cutting idle frames? Let's check v1 vs v1Quick DPS!
  report[hid] = {
    heroName: t.heroName,
    v1_teamNoPet: rV1Team,
    v1_teamWithBestPets: rV1Pets,
    v1Quick_WithBestPets: rV1QuickPets,
  };
}

// ==========================================
// 5. 108001 忒拉拉
// ==========================================
{
  const hid = '108001';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [岚音花, 柯瑞夏, 炎晶甲]
  const v1 = rotationsV1.heroes[hid].rotations[0]; // 20.2s

  const rV1Team = evalRotation(hid, t, [null, null, null], v1.actions, v1.cycleDurationSec);
  const rV1Pets = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec);

  // V2a: Utilize ALL excess fire marks from 寒悠悠(+5) + 炎晶甲(+1) + 忒拉拉(+2)!
  // In v1: s2(1火), s6(1火), s7(2火2风) = only 4 火 consumed!
  // Actually: s3 普攻5段 ALSO consumes 1火, s4 派生重击② ALSO consumes 1火, s9 派生重击④ ALSO consumes 1火!
  // Let's trace carefully: initial 火=5 (capped from 5+1=6).
  // s1 星携 (+1火, capped 5) -> s2 派生① (cons 1火 -> 4) -> s3 普攻1~5 (cons 1火 -> 3) -> s4 派生② (cons 1火 -> 2) -> s5 星鸣 (+1火 -> 3) -> s6 派生③ (cons 1火 -> 2) -> s7 星决 (cons 2火2风 -> 0)!
  // That consumes 6 火 + 2 风 = 8 marks! (All 6 fire marks are inside 寒悠悠5 + 忒拉拉2, 100% legit!)
  const v2_6fire = v1.actions.map((a) => {
    if (a.step === 3) return { ...a, overloadMarksConsumed: { '火': 1 }, segmentLabel: '普攻1~5段(第5段消1火超限)' };
    if (a.step === 4) return { ...a, overloadMarksConsumed: { '火': 1 }, segmentLabel: '派生重击②(消1火超限)' };
    return a;
  });

  // V2_legal_cutAtR_17_4s: drop step 9 (un-marked 派生④) from v2_6fire -> 100% legal, zero 炽腾 overwrite!
  const v2_6fire_cutAtR = v2_6fire.slice(0, 8);

  report[hid] = {
    heroName: t.heroName,
    v1_teamNoPet: rV1Team,
    v1_teamWithBestPets: rV1Pets,
    v2Primary_NoPet: evalRotation(hid, t, [null, null, null], v2_6fire_cutAtR, 17.4),
    v2_6fire_cutAtR_17_4s_Pets: evalRotation(hid, t, bestPets, v2_6fire_cutAtR, 17.4),
    v2_6fire_20_2s_NoPet: evalRotation(hid, t, [null, null, null], v2_6fire, 20.2),
    v2_6fire_20_2s_Pets: evalRotation(hid, t, bestPets, v2_6fire, 20.2),
  };
}

// ==========================================
// 6. 101008 佩佩
// ==========================================
{
  const hid = '101008';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [黄羽阿尔比, 黑白无安, 柯瑞夏]
  const v1 = rotationsV1.heroes[hid].rotations[0]; // 10.0s

  const rV1Team = evalRotation(hid, t, [null, null, null], v1.actions, v1.cycleDurationSec);
  const rV1Pets = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec);

  // V2: Add 2nd 强化重击1~4段 after 星决技 (since 星决技 gives 15s 阴阳聚气 & 3层天赋穿透+24% & all team/pet buffs last 15~30s!)
  const v2_doubleCharged = [
    ...v1.actions,
    { step: 8, timeRangeSec: [10.0, 12.5], actionType: '强化重击', skillId: '10100801', segmentLabel: '第2轮强化重击1~4段·地段（1838%地）', baseMultiplierPct: 1838, element: '地', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 9, timeRangeSec: [12.5, 14.2], actionType: '强化重击', skillId: '10100801', segmentLabel: '第2轮强化重击1~4段·光段（1197%光）', baseMultiplierPct: 1197, element: '光', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  ];
  // V2b: Cast E again at 12s CD? Wait: 14.2s finishes right inside 15s 阴阳聚气 and 16s 黄羽/黑白无安!
  // Also test 2nd E + 3rd 强化重击 (19.6s) to compare DPS vs 14.2s vs 10.0s!
  const v2_triple = [
    ...v2_doubleCharged,
    { step: 10, timeRangeSec: [14.2, 14.9], actionType: '星鸣技', skillId: '10100812', segmentLabel: '星鸣技②·地段（CD12s转好）', baseMultiplierPct: 378, element: '地', hits: 5, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '地': 1 } },
    { step: 11, timeRangeSec: [14.9, 15.6], actionType: '星鸣技', skillId: '10100812', segmentLabel: '星鸣技②·光段', baseMultiplierPct: 378, element: '光', hits: 6, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 12, timeRangeSec: [15.6, 18.1], actionType: '强化重击', skillId: '10100801', segmentLabel: '第3轮强化重击1~4段·地段', baseMultiplierPct: 1838, element: '地', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
    { step: 13, timeRangeSec: [18.1, 19.8], actionType: '强化重击', skillId: '10100801', segmentLabel: '第3轮强化重击1~4段·光段', baseMultiplierPct: 1197, element: '光', hits: 9, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  ];

  report[hid] = {
    heroName: t.heroName,
    v1_teamNoPet: rV1Team,
    v1_teamWithBestPets: rV1Pets,
    v2Primary_NoPet: evalRotation(hid, t, [null, null, null], v2_doubleCharged, 14.2),
    v2_doubleCharged_14_2s: evalRotation(hid, t, bestPets, v2_doubleCharged, 14.2),
    v2_triple_19_8s: evalRotation(hid, t, bestPets, v2_triple, 19.8),
  };
}

// ==========================================
// 7. 109002 夏儿
// ==========================================
{
  const hid = '109002';
  const t = teamsBest.teams[hid];
  const bestPets = petCandidates.results[hid].bestCombo.petIds; // [黄羽阿尔比, 黑白无安, 阿玛尔蒂亚]
  const v1 = rotationsV1.heroes[hid].rotations[0]; // 12.0s

  const rV1Team = evalRotation(hid, t, [null, null, null], v1.actions, v1.cycleDurationSec);
  const rV1Pets = evalRotation(hid, t, bestPets, v1.actions, v1.cycleDurationSec);

  // Notice! In v1 (12.0s), s1 星携(2s) -> s2 跳段普攻5-6(1.3s, +1水, 获勇毅) -> s3 E(1.6s, +20%攻16s, 刷新勇毅) -> s4 投枪(1.8s, 1365%) -> s5 R(3.5s, +1光, 勇毅) -> s6 投枪(1.8s, 1365%)!
  // WAIT A SECOND! Look closely at s2 vs s3!
  // Why did v1 do s2 (A5-6, 420%水, 1.3s) BEFORE s3 (星鸣技 E, 966%光, +20%攻击16s, ALSO grants 勇毅 8s)??
  // Because solo she needed 2 水/光 marks (s2 gave 1 水, and if teammate gives 0, she couldn't get 1365% on s4!).
  // NOW in team with 璐璐卡 (gives 1 水 in initialMarks!!), 夏儿 ALREADY enters with 1 水 (plus 黑白无安 gives 1 暗, 阿玛尔蒂亚 gives 0, total 水=1), wait: 投枪 requires `2枚水印记或2枚光印记`! So she STILL needs 1 more 水 or 1 more 光 before s4 投枪 (unless she drops s2 and does R before first 投枪: s1星携[2s] -> s2 E[1.6s, +20%攻] -> s3 R[3.5s, +1光, wait: 1水+1光 is NOT 2水 or 2光!!])!
  // Good catch! Let's check: 投枪 requires `2枚水印记或2枚光印记`! With 璐璐卡(1水), 夏儿 needs A5-6(+1水 -> 2水) OR needs 2光 (`星携`+`E` don't give 光, only `R` gives 1光)!
  // So s2 A5-6 (+1水 -> 2水) IS mandatory before E+投枪, UNLESS we put E BEFORE A5-6 so A5-6 eats E's +20% ATK (wait: E ends -> 普攻直接跳5段!! Read 10900201: `技能结束后施放普攻，可直接施放普攻第五段`!):
  // Look! `星携(2s) -> E(1.6s, +20%攻击16s) -> 跳段普攻5-6(1.3s, +1水凑齐2水!) -> 投枪(1.8s, 1365%) -> R(3.5s) -> 投枪(1.8s, 1365%)`!
  // Even better: in that order, A5-6 ALSO eats 天赋 +20% ATK, AND what if after s6 投枪 (12.0s) she does 1 more quick A5-6 -> 投枪? No, E is on 16s CD and R costs 100 energy, so 12.0s is ultra tight! Wait: what about testing `E before A5-6` AND testing a `0-extra-normal` double-投枪 if she enters with 2 水 (e.g. substituting 汐灵偶/猎燃狂鲨? Let's test!).
  const v2_E_before_A56 = [
    v1.actions[0], // s1 星携 (0-2)
    { ...v1.actions[2], step: 2, timeRangeSec: [2.0, 3.6] }, // s2 E (2.0-3.6, +20%攻!)
    { ...v1.actions[1], step: 3, timeRangeSec: [3.6, 4.9] }, // s3 A5-6 (3.6-4.9, 吃+20%攻, +1水凑2水!)
    v1.actions[3], // s4 投枪 (4.9-6.7)
    v1.actions[4], // s5 R (6.7-10.2)
    v1.actions[5], // s6 投枪 (10.2-12.0)
  ];

  // Also test if she does 2nd 投枪 -> A5-6 -> 3rd 投枪 (15.1s)? No, 投枪 requires 8s after E/R (`施放星鸣技或星决技后8秒内...`), and 勇毅 from A5-6 allows 735% 投枪 (1365% if still within 8s of R!). Wait: R ends at 10.2s, 1st R-投枪 ends at 12.0s (only 1.8s elapsed of 8s!). A5-6 (1.3s -> 13.3s) + 投枪 (1.8s -> 15.1s) IS STILL INSIDE 8s of R AND INSIDE 16s of E(+20%攻) AND INSIDE 16s of pets!! Let's test that 15.1s extended burst!
  const v2_ext15s = [
    ...v2_E_before_A56,
    { step: 7, timeRangeSec: [12.0, 13.3], actionType: '普攻', skillId: '10900201', segmentLabel: '跳段普攻5~6段(续勇毅)', baseMultiplierPct: 420, element: '水', hits: 11, repeat: 1, overloadMarksConsumed: {}, marksGenerated: { '水': 1 } },
    { step: 8, timeRangeSec: [13.3, 15.1], actionType: '特殊重击', skillId: '10900201', segmentLabel: '第3发满蓄投枪(仍在R后8s增伤窗内!)', baseMultiplierPct: 1365, element: '光', hits: 6, repeat: 1, overloadMarksConsumed: {}, marksGenerated: {} },
  ];

  report[hid] = {
    heroName: t.heroName,
    v1_teamNoPet: rV1Team,
    v1_teamWithBestPets: rV1Pets,
    v2_E_before_A56_12s: evalRotation(hid, t, bestPets, v2_E_before_A56, 12.0),
    v2_ext15_1s: evalRotation(hid, t, bestPets, v2_ext15s, 15.1),
  };
}

fs.writeFileSync(path.join(WORK_DIR, 'data/rot_v2_candidates.json'), JSON.stringify({
  version: 'stage3-rot-v2-candidates-v1',
  generatedAt: new Date().toISOString(),
  ruleMode: '3217420',
  heroes: report,
}, null, 2), 'utf8');

console.log('=== ROTATION V2 OPTIMIZATION SUMMARY ===');
for (const [hid, r] of Object.entries(report)) {
  console.log(`\n[${hid} ${r.heroName}]`);
  for (const [k, v] of Object.entries(r)) {
    if (k === 'heroName' || !v || typeof v !== 'object') continue;
    console.log(`  ${k}: dur=${v.dur}s | 70/30=${Math.round(v.score7030)} (DPS=${Math.round(v.dps7030)}) | Norm=${Math.round(v.expNormal)} (${Math.round(v.dpsNormal)}/s) | Brk=${Math.round(v.expBroken)} (${Math.round(v.dpsBroken)}/s) | marks=${JSON.stringify(v.consumedMarks)}`);
  }
}
