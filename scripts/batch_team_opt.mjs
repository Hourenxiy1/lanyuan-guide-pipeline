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
const equipCand = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/equip_candidates.json'), 'utf8'));

const MAIN_7 = ['101010', '103002', '109001', '107001', '108001', '101008', '109002'];
const HEALER_IDS = new Set(['107002', '108002', '112002']); // 含稳定治疗能力且能触发愈伤的慈悲的队友(忒拉拉为主C普攻自疗不计为辅助位治疗)
const BREAKER_IDS = new Set(['107003', '111001', '112001', '199003']);
const cleanedHeroes = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/cleaned_heroes.json'), 'utf8'));
const STAR_4_IDS = new Set(
  Object.values(cleanedHeroes.heroes || {})
    .filter((h) => Array.isArray(h.tags) && h.tags.includes('4星'))
    .map((h) => String(h.id))
);
console.log(`Detected ${STAR_4_IDS.size} 4★ heroes:`, [...STAR_4_IDS].join(', '));

// 红宝石吃雷3弹匣变体轴
const RUBY_3MAG_ROTATION = {
  rotationId: '103002_entry_thunder_3mag',
  cycleDurationSec: 19.5,
  markEconomy: { generated: { '火': 2 }, consumed: { '火': 2, '雷': 2 }, requiresTeammateMarks: { '雷': 2 } },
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

// 5★ 装备按套装预归类（取每套最优默认4件：含主辅助常见单件）
const eq5 = data.loadout.equipment.filter((e) => e.rarityLabel === '5星');
const weapons5 = eq5.filter((e) => e.slot === 1);
const armorBySetSlot = {};
for (const e of eq5.filter((x) => x.slot >= 2)) {
  const sid = String(e.set?.id);
  if (!armorBySetSlot[sid]) armorBySetSlot[sid] = { 2: [], 3: [], 4: [], 5: [] };
  armorBySetSlot[sid][e.slot].push(e);
}

// 为辅助挑选默认功能 5★ 武器（优先能量回复% 或 对应主属性/生命防御）
function pickSupportWeapon(heroId) {
  const det = data.heroDetails[heroId];
  const hRot = rotationsData.heroes[heroId];
  const mainEl = hRot?.elements?.[0] || '无';
  const erWeapons = weapons5.filter((w) => (w.attributeNames || []).some((n) => n.includes('能量')));
  // 匹配自身主属性且带充能的武器优先
  const matchEr = erWeapons.find((w) => (w.attributeNames || []).some((n) => n.includes(mainEl)));
  if (matchEr) return matchEr;
  // 否则：高充能或暗/风/火充能武器
  if (heroId === '108005') return weapons5.find((w) => w.id === '1468211') || erWeapons[0]; // 卡塔露：峰折川断(地伤/高防词条)或充能
  if (heroId === '101014') return weapons5.find((w) => w.id === '1468911') || erWeapons[0]; // 兰香子：无光低语(超限强度+暗伤)
  if (heroId === '107002') return weapons5.find((w) => w.id === '1469011') || erWeapons[0]; // 米砂：古木之谕(充能+木伤)
  if (heroId === '108002') return weapons5.find((w) => w.id === '1469211') || erWeapons[0]; // 璐璐卡：潮汐圣典(充能+水伤)
  if (heroId === '112002') return weapons5.find((w) => w.id === '1469111') || erWeapons[0]; // 艾妮丝：辉光裂痕(充能+光伤)
  if (heroId === '108003') return weapons5.find((w) => w.id === '1468411') || erWeapons[0]; // 米蒂：迅霆断岳(充能+雷伤)
  if (heroId === '101003') return weapons5.find((w) => w.id === '1468711') || erWeapons[0]; // 寒悠悠：不熄的炎光(充能+火伤)
  if (heroId === '107003') return weapons5.find((w) => w.id === '1469211') || erWeapons[0]; // 阿比：潮汐圣典
  if (heroId === '111001') return weapons5.find((w) => w.id === '1468611') || erWeapons[0]; // 法兰塔：云啸风吟
  if (heroId === '112001') return weapons5.find((w) => w.id === '1468411') || erWeapons[0]; // 姬瑟贝露：迅霆断岳
  if (heroId === '199003') return weapons5.find((w) => w.id === '1468211') || erWeapons[0]; // 诺诺：峰折川断
  return erWeapons[0] || weapons5[0];
}

function pickSupport4pcPieces(setId, heroId) {
  const s = armorBySetSlot[setId];
  // 针对卡塔露(需防御)、治疗位(需生命)挑词条最佳单件，否则取默认第1件
  const pickBest = (arr) => {
    if (arr.length === 1) return arr[0];
    if (heroId === '108005') {
      return [...arr].sort((a, b) => (b.entries.some((e) => e.id === '1004') ? 1 : 0) - (a.entries.some((e) => e.id === '1004') ? 1 : 0))[0];
    }
    if (HEALER_IDS.has(heroId)) {
      return [...arr].sort((a, b) => (b.entries.some((e) => e.id === '1006' || e.id === '1005') ? 1 : 0) - (a.entries.some((e) => e.id === '1006' || e.id === '1005') ? 1 : 0))[0];
    }
    return arr[0];
  };
  return [pickBest(s[2]), pickBest(s[3]), pickBest(s[4]), pickBest(s[5])];
}

// 队友候选灵子列表（按职业+真实触发机制精确匹配）
function getCandidateSoulsForTeammate(heroId, mainHeroEls) {
  const hObj = data.loadout.heroes[heroId];
  const prof = hObj.professionName;
  const list = [];
  if (heroId === '101014') list.push('10083', '10241', '10196'); // 兰香子：一梦千约 / 夜栖鸮语 / 热火朝天
  else if (heroId === '101003') list.push('10149', '10241', '10196'); // 寒悠悠：失控飞行 / 夜栖鸮语 / 热火朝天
  else if (heroId === '101007') list.push('10011', '10241', '10196'); // 芃芃：功夫是这样的！ / 夜栖鸮语 / 热火朝天
  else if (heroId === '102001') list.push('10095', '10241', '10196'); // 莉莉：甜点时光 / 夜栖鸮语 / 热火朝天
  else if (heroId === '108003') {
    if (mainHeroEls.includes('雷')) list.push('10018'); // 飞行试验仅雷C有效
    list.push('10241', '10196');
  } else if (heroId === '199008') list.push('10241', '10196', '10252'); // 枫糖：夜栖鸮语 / 热火朝天 / 今日风平浪静
  else if (heroId === '199001' || heroId === '199002') list.push('10196', '10252', '10241');
  else if (heroId === '107002') list.push('10146', '10240', '10032', '10107'); // 米砂：新生 / 林间舞会 / 唤灵 / 药草大丰收
  else if (heroId === '108002') list.push('10032', '10240', '10107', '10175'); // 璐璐卡：唤灵 / 林间舞会 / 药草大丰收(无木风禁用新生)
  else if (heroId === '108005') list.push('10170', '10240', '10032', '10107'); // 卡塔露：攀高的幼崽 / 林间舞会 / 唤灵
  else if (heroId === '112002') list.push('10032', '10240', '10175', '10107'); // 艾妮丝：唤灵 / 林间舞会 / 一点都不痛 / 药草大丰收
  else if (heroId === '107003') list.push('10147', '10238', '10196'); // 阿比：充能时间 / 破坏大王 / 热火朝天
  else if (heroId === '111001') list.push('10076', '10238', '10196'); // 法兰塔：碧空之下 / 破坏大王 / 热火朝天
  else if (heroId === '112001') list.push('10255', '10238', '10196'); // 姬瑟贝露：彻底清理！ / 破坏大王 / 热火朝天
  else if (heroId === '199003') list.push('10238', '10252', '10196'); // 诺诺：破坏大王 / 今日风平浪静 / 热火朝天
  else list.push('10196', '10252'); // 猛攻/爆发副C客串队友

  return list.filter((sid) => {
    const s = data.soulsById.get(sid);
    return s && (s.profession === '0' || s.profession === hObj.profession);
  });
}

// 计算队友的真实面板（用于支持卡塔露/兰香子/米砂/璐璐卡/枫糖转化）
function computeTeammateSupportStats(heroId, weapon, armorPieces, soulId, soulGrade) {
  const det = data.heroDetails[heroId];
  const sObj = soulId ? data.soulsById.get(soulId) : null;
  const equipment = {};
  if (weapon) equipment[1] = { id: weapon.id, level: 15, star: 6, quality: 5 };
  for (const p of armorPieces) equipment[p.slot] = { id: p.id, level: 15, star: 6, quality: 5 };
  const st = calculateBaseStats4874(det.numeric, data.loadout, {
    level: 100,
    rank: det.numeric.ranks.length,
    runeSlots: det.numeric.ranks.at(-1).runes.map((r) => r.slot),
    favorability: 5,
    grade: 0,
    soul: sObj ? { id: sObj.id, level: sObj.maxLevel, rank: 4, grade: soulGrade } : { id: '', level: 1, rank: 1, grade: 0 },
    equipment,
  });
  const byId = Object.fromEntries(st.rows.map((r) => [r.id, r]));
  return {
    '1': byId['1']?.total || 0,
    '3': byId['3']?.total || 0,
    '5': byId['5']?.black || 0, // 缩放以黑字生命为基准
    '229': byId['229']?.black || 0, // 兰香子以黑字超限强度为基准
    baseDefense: byId['3']?.black || 0,
    panelSummary: {
      atkTotal: Math.round(byId['1']?.total || 0),
      defTotal: Math.round(byId['3']?.total || 0),
      defBlack: Math.round(byId['3']?.black || 0),
      hpBlack: Math.round(byId['5']?.black || 0),
      ovlBlack: Math.round(byId['229']?.black || 0),
    },
  };
}

// 获取队友自身可叠层 & 灵子层数（实事求是不虚高）
function getTeammateStacksAndDisables(heroId, soulId, grade, broken, uniqueTeamElementsCount) {
  const stacks = {};
  const disabledSeries = [];
  // 角色技能自身叠层
  if (heroId === '101014') stacks[`101014:10101461:全队全属性增伤:all`] = 2; // 稳态召唤+升级木棺约2层(上限3)
  if (heroId === '101007') stacks[`101007:10100761:重击增伤:all`] = 2; // 普攻4段稳态2层(上限3)
  if (heroId === '107002') stacks[`107002:10700261:种子对应增伤:木`] = 4; // R产6枚种子，拾取满4层
  if (heroId === '108003') stacks[`108003:10800301:追猎:雷`] = 3; // 普攻/重击叠满3层(+18%雷易伤)
  if (heroId === '111001') stacks[`111001:11100161:追击暴伤:all`] = 3; // 追击稳态约3层
  if (heroId === '199008') stacks[`199008:19900861:光木增伤:光`] = 3; // 满3层
  if (heroId === '101003') stacks[`寒悠悠:灼灼:all`] = 2; // 星携+重击爆焰火稳2层
  if (heroId === '112001' && !broken) {
    // 常态未破架势前，姬瑟贝露R后破架势才给32%攻击
    disabledSeries.push('support-series:112001:11200113:破架势后全队攻击');
  }
  if (grade >= 4 && heroId === '101007') {
    stacks[`101007:grade:4:火地易伤:火`] = 4;
    stacks[`101007:grade:4:火地易伤:地`] = 4;
  }
  if (grade >= 6 && heroId === '199003') {
    stacks[`199003:grade:6:全队攻击:all`] = 3;
  }
  // 灵子层数
  if (soulId === '10083') stacks['soul:10083:1'] = 4; // 一梦千约(2.8s CD)，轮切稳态约4层
  if (soulId === '10241') {
    const hRot = rotationsData.heroes[heroId]?.rotations?.[0];
    const genSum = Object.values(hRot?.markEconomy?.generated || {}).reduce((a, b) => a + b, 0);
    stacks['soul:10241:0'] = Math.min(5, Math.max(1, genSum));
  }
  if (soulId === '10018') stacks['soul:10018:0'] = 5; // 米蒂普攻重击叠满5层
  if (soulId === '10196') stacks['soul:10196:0'] = Math.min(9, Math.max(1, uniqueTeamElementsCount));
  if (soulId === '10238' && !broken) {
    // 破坏大王：破坏敌方架势槽后全队攻击+15%，常态窗口未破架势前暂按不生效！
    disabledSeries.push('soul:10238');
  }
  return { stacks, disabledSeries };
}

// 破坏位「趁胜追击」在破架势期间对非超限伤害的增益（每消耗1枚印记+10%，最高60%）
function getBreakerChaseBuff(heroId) {
  switch (heroId) {
    case '107003': return { id: 'chase:107003', name: '阿比·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '111001': return { id: 'chase:111001', name: '法兰塔·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    case '112001': return { id: 'chase:112001', name: '姬瑟贝露·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '199003': return { id: 'chase:199003', name: '诺诺·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    default: return null;
  }
}

// 计算3人队实际可用的队友供印记池（严禁无限印记假设）
function computeAvailableTeamMarks(mainId, mainRot, tm1Id, tm2Id) {
  const genPool = {};
  const addGen = (obj) => {
    for (const [el, cnt] of Object.entries(obj || {})) {
      if (cnt > 0 && !el.includes('动态')) genPool[el] = (genPool[el] || 0) + cnt;
    }
  };
  const tm1Rot = rotationsData.heroes[tm1Id]?.rotations?.[0];
  const tm2Rot = rotationsData.heroes[tm2Id]?.rotations?.[0];
  addGen(tm1Rot?.markEconomy?.generated);
  addGen(tm2Rot?.markEconomy?.generated);

  // 星临者女/男(199001/199002)：每轮可复制全队上次获得的印记(+2枚)
  // 若队内(含主C自身)有任何人产出某元素，星临者就可以在实战中复制该元素+2枚！
  const mainGen = mainRot.markEconomy?.generated || {};
  const reqMarks = mainRot.markEconomy?.requiresTeammateMarks || {};
  const allTeamProducedEls = new Set([
    ...Object.keys(genPool).filter((k) => genPool[k] > 0),
    ...Object.keys(mainGen).filter((k) => mainGen[k] > 0),
  ]);

  const hasProtagonist = ['199001', '199002'].includes(tm1Id) || ['199001', '199002'].includes(tm2Id);
  if (hasProtagonist) {
    // 优先把复制的2枚补给主C最缺且队内至少一人已产出的元素
    let targetEl = null;
    let maxDeficit = -1;
    for (const [reqKey, reqAmt] of Object.entries(reqMarks)) {
      const candidates = reqKey.includes('或') ? reqKey.split('或') : [reqKey];
      for (const el of candidates) {
        if (allTeamProducedEls.has(el)) {
          const cur = genPool[el] || 0;
          const deficit = reqAmt - cur;
          if (deficit > maxDeficit) { maxDeficit = deficit; targetEl = el; }
        }
      }
    }
    if (!targetEl && allTeamProducedEls.size > 0) targetEl = [...allTeamProducedEls][0];
    if (targetEl) genPool[targetEl] = (genPool[targetEl] || 0) + 2;
  }

  // 真实可带入主C轴的初始印记：等于队友真实供给量(上限5)；主C自产印记由主C actions 中的 marksGenerated 自动产！
  const initialMarks = {};
  for (const [el, cnt] of Object.entries(genPool)) {
    initialMarks[el] = Math.min(5, cnt);
  }
  const uniqueElCount = new Set([...allTeamProducedEls]).size;

  // 校验主C需求是否闭合
  let deficitTotal = 0;
  const markDetails = {};
  for (const [reqKey, reqAmt] of Object.entries(reqMarks)) {
    if (reqKey.includes('或')) {
      const els = reqKey.split('或');
      const avail = els.reduce((s, e) => s + (genPool[e] || 0), 0);
      markDetails[reqKey] = { needed: reqAmt, supplied: avail, closed: avail >= reqAmt };
      if (avail < reqAmt) deficitTotal += (reqAmt - avail);
    } else {
      const avail = genPool[reqKey] || 0;
      markDetails[reqKey] = { needed: reqAmt, supplied: avail, closed: avail >= reqAmt };
      if (avail < reqAmt) deficitTotal += (reqAmt - avail);
    }
  }

  return { genPool, initialMarks, uniqueElCount, markDetails, fullyClosed: deficitTotal === 0, deficitTotal };
}

// 读取主C在 equip_candidates.json 中产出的主推方案 + Top候选防具/灵子，用于进队复核
function getMainLoadoutOptions(heroId, isRuby3Mag = false) {
  const key = isRuby3Mag ? '103002_entry_thunder_3mag' : heroId;
  const cand = equipCand.heroes[key];
  const sel = cand.ruleA.selected;
  const opts = [];
  const seen = new Set();
  const pushOpt = (label, weaponId, armorIds, soulId, setLabel) => {
    const k = `${weaponId}|${armorIds.join(',')}|${soulId}`;
    if (!seen.has(k)) { seen.add(k); opts.push({ label, weaponId, armorIds, soulId, setLabel }); }
  };
  pushOpt('单人最优', sel.weaponId, sel.armorSlotIds, sel.soulId, sel.setLabel);
  // 备选 Top-2 4件套 / Top-2 2+2 / 备选 Top-2 灵子（含夏儿 10071 羽夜的思念）
  for (const t of cand.top4pcSets.slice(0, 3)) pushOpt(t.setLabel, t.weaponId, t.armorSlotIds, t.soulId, t.setLabel);
  for (const t of cand.top22Pairs.slice(0, 2)) pushOpt(t.setLabel, t.weaponId, t.armorSlotIds, t.soulId, t.setLabel);
  for (const s of cand.soulRankG0Top6.slice(0, 2)) pushOpt(`${sel.setLabel}+${s.soulName}`, sel.weaponId, sel.armorSlotIds, s.soulId, sel.setLabel);
  if (heroId === '109002' || heroId === '101008') {
    pushOpt(`${sel.setLabel}+羽夜的思念`, sel.weaponId, sel.armorSlotIds, '10071', sel.setLabel);
  }
  return opts;
}

// 队友可穿辅助套
function getAllowedSupportSets(heroId) {
  const base = ['11', '12', '13']; // 行旅磨锋, 陷阵勇志, 摧锋
  if (BREAKER_IDS.has(heroId)) return ['14', '13', '11', '12']; // 破坏位优先隙间锐影/摧锋，也可带行旅/陷阵
  if (HEALER_IDS.has(heroId)) return ['15', '11', '12', '13']; // 治疗位专属愈伤的慈悲
  return ['11', '12', '13', '16']; // 其他辅助
}

function getHeroSelfStacks(heroId) {
  switch (heroId) {
    case '101010': return { '101010:10101061:攻击提高:all': 4 };
    case '103002': return { 'auto:hero:103002:10300261:damage:ATK:all': 6, 'auto:hero:103002:10300261:critRate:ATK:all': 6 };
    case '101008': return { 'auto:hero:101008:10100861:penetration:ATK:all': 3 };
    default: return {};
  }
}

// 计算单组 3 人队（自动寻优两队友的互斥套装与各自最佳灵子，并支持 grade 覆盖与双窗口）
function evaluateTeamPair(mainId, tm1Id, tm2Id, options = {}) {
  const mainBaseRot = rotationsData.heroes[mainId].rotations[0];
  const mainEls = rotationsData.heroes[mainId].elements;
  // 先判断红宝石是否可启用 3 弹匣变体轴（需要队友产至少 1 雷以上）
  const rawMarkCheck = computeAvailableTeamMarks(mainId, mainBaseRot, tm1Id, tm2Id);
  const useRuby3Mag = mainId === '103002' && (rawMarkCheck.genPool['雷'] || 0) >= 1;
  const activeRot = useRuby3Mag ? RUBY_3MAG_ROTATION : mainBaseRot;
  const markInfo = useRuby3Mag ? computeAvailableTeamMarks(mainId, activeRot, tm1Id, tm2Id) : rawMarkCheck;

  const mainGrade = options.mainGrade ?? 0;
  const tm1Grade = options.tm1Grade ?? 0;
  const tm2Grade = options.tm2Grade ?? 0;
  const soulGrade = options.soulGrade ?? 0;

  const mainOpts = options.fixedMainLoadout ? [options.fixedMainLoadout] : [getMainLoadoutOptions(mainId, useRuby3Mag)[0]];
  const mainLoadout = mainOpts[0];

  // 主C灵子特殊禁制（与 Step 2 保持完全一致！）
  const mainDisabled = [];
  const mainExtraStacks = {};
  if (mainLoadout.soulId === '10122' && mainId === '103002') mainExtraStacks['soul:10122:0'] = 0;
  if (mainLoadout.soulId === '10154' && !['103002', '108001'].includes(mainId)) mainExtraStacks['soul:10154:0'] = 0;
  if (mainLoadout.soulId === '10021' && mainId === '109002') mainExtraStacks['soul:10021:0'] = 0;
  if (mainLoadout.soulId === '10071') {
    const waterSup = (markInfo.genPool['水'] || 0) + (mainId === '109002' ? 1 : 0);
    const lightSup = (markInfo.genPool['光'] || 0) + (mainId === '109002' ? 1 : 0);
    if (waterSup < 2 && lightSup < 2) {
      mainDisabled.push('soul:10071');
    }
  }
  if (mainLoadout.soulId === '10122') mainExtraStacks['soul:10122:1'] = 3;
  if (mainLoadout.soulId === '10154') mainExtraStacks['soul:10154:1'] = 5;
  if (mainLoadout.soulId === '10237') mainExtraStacks['soul:10237:0'] = 3;
  if (mainLoadout.soulId === '10218') mainExtraStacks['soul:10218:0'] = 5;
  if (mainLoadout.soulId === '10037') mainExtraStacks['soul:10037:0'] = 2;

  const w1 = pickSupportWeapon(tm1Id);
  const w2 = pickSupportWeapon(tm2Id);
  const sets1 = getAllowedSupportSets(tm1Id);
  const sets2 = getAllowedSupportSets(tm2Id);
  const souls1 = options.fixedTm1Soul ? [options.fixedTm1Soul] : getCandidateSoulsForTeammate(tm1Id, mainEls);
  const souls2 = options.fixedTm2Soul ? [options.fixedTm2Soul] : getCandidateSoulsForTeammate(tm2Id, mainEls);

  // 枚举合法互斥套装对 (s1 !== s2) 与 各自灵子（用常态快速评估定出最佳套装+灵子，再算破架势精确值）
  // 优化：先用默认灵子扫全部合法套装对(最多 4x4-重复 ≈ 12对)，再对最优套装对扫全部候选灵子组合(最多 3x3 = 9对)
  const validSetPairs = [];
  for (const s1 of sets1) {
    for (const s2 of sets2) {
      if (s1 === s2) continue;
      validSetPairs.push([s1, s2]);
    }
  }

  const runPairEval = (s1, s2, soul1, soul2, brokenFlag) => {
    const arm1 = pickSupport4pcPieces(s1, tm1Id);
    const arm2 = pickSupport4pcPieces(s2, tm2Id);
    const stats1 = computeTeammateSupportStats(tm1Id, w1, arm1, soul1, soulGrade);
    const stats2 = computeTeammateSupportStats(tm2Id, w2, arm2, soul2, soulGrade);
    const sd1 = getTeammateStacksAndDisables(tm1Id, soul1, tm1Grade, brokenFlag, markInfo.uniqueElCount);
    const sd2 = getTeammateStacksAndDisables(tm2Id, soul2, tm2Grade, brokenFlag, markInfo.uniqueElCount);

    const customBuffs = [];
    const c1 = brokenFlag ? getBreakerChaseBuff(tm1Id) : null;
    const c2 = brokenFlag ? getBreakerChaseBuff(tm2Id) : null;
    if (c1) customBuffs.push(c1);
    if (c2) customBuffs.push(c2);

    const res = calcRotationDamage(data, {
      heroId: mainId,
      ruleMode: '3217420',
      grade: mainGrade,
      actions: activeRot.actions.map((a) => ({ ...a, broken: brokenFlag })),
      cycleDurationSec: activeRot.cycleDurationSec,
      initialMarks: markInfo.initialMarks,
      computeImpacts: false,
      customBuffs,
      loadoutConfig: {
        equipment: [
          { id: mainLoadout.weaponId, level: 15, star: 6, quality: 5 },
          ...mainLoadout.armorIds.map((id) => ({ id, level: 15, star: 6, quality: 5 })),
        ],
        soul: { id: mainLoadout.soulId, level: data.soulsById.get(mainLoadout.soulId).maxLevel, grade: soulGrade },
        effectStacks: { ...getHeroSelfStacks(mainId), ...mainExtraStacks },
        disabledSeries: mainDisabled,
        teamMembers: [
          { heroId: tm1Id, grade: tm1Grade, setId: s1, setPieces: 4, soul: { id: soul1, level: data.soulsById.get(soul1).maxLevel, grade: soulGrade }, supportStats: stats1, effectStacks: sd1.stacks },
          { heroId: tm2Id, grade: tm2Grade, setId: s2, setPieces: 4, soul: { id: soul2, level: data.soulsById.get(soul2).maxLevel, grade: soulGrade }, supportStats: stats2, effectStacks: sd2.stacks },
        ],
      },
      disabledSeries: [...mainDisabled, ...sd1.disabledSeries, ...sd2.disabledSeries],
    });
    return { res, stats1, stats2, arm1, arm2 };
  };

  // Phase A: 扫套装对（使用首个候选灵子），按 70/30 综合评分挑最佳套装对
  let bestCombo = null;
  for (const [s1, s2] of validSetPairs) {
    const rN = runPairEval(s1, s2, souls1[0], souls2[0], false);
    const rB = runPairEval(s1, s2, souls1[0], souls2[0], true);
    const score7030 = 0.7 * rN.res.totals.expected + 0.3 * rB.res.totals.expected;
    if (!bestCombo || score7030 > bestCombo.score7030) {
      bestCombo = { s1, s2, soul1: souls1[0], soul2: souls2[0], score7030, rN, rB };
    }
  }

  // Phase B: 在最佳套装对上扫全部候选灵子对 (souls1 x souls2)
  for (const sl1 of souls1) {
    for (const sl2 of souls2) {
      if (sl1 === bestCombo.soul1 && sl2 === bestCombo.soul2) continue;
      const rN = runPairEval(bestCombo.s1, bestCombo.s2, sl1, sl2, false);
      const rB = runPairEval(bestCombo.s1, bestCombo.s2, sl1, sl2, true);
      const score7030 = 0.7 * rN.res.totals.expected + 0.3 * rB.res.totals.expected;
      if (score7030 > bestCombo.score7030) {
        bestCombo = { s1: bestCombo.s1, s2: bestCombo.s2, soul1: sl1, soul2: sl2, score7030, rN, rB };
      }
    }
  }

  // Phase C: 若灵子变化，用最优灵子对再复核一遍所有合法套装对，消除顺序偏差
  if (bestCombo.soul1 !== souls1[0] || bestCombo.soul2 !== souls2[0]) {
    for (const [s1, s2] of validSetPairs) {
      if (s1 === bestCombo.s1 && s2 === bestCombo.s2) continue;
      const rN = runPairEval(s1, s2, bestCombo.soul1, bestCombo.soul2, false);
      const rB = runPairEval(s1, s2, bestCombo.soul1, bestCombo.soul2, true);
      const score7030 = 0.7 * rN.res.totals.expected + 0.3 * rB.res.totals.expected;
      if (score7030 > bestCombo.score7030) {
        bestCombo = { s1, s2, soul1: bestCombo.soul1, soul2: bestCombo.soul2, score7030, rN, rB };
      }
    }
  }

  const expNormal = bestCombo.rN.res.totals.expected;
  const expBroken = bestCombo.rB.res.totals.expected;
  const dpsNormal = bestCombo.rN.res.dps;
  const dpsBroken = bestCombo.rB.res.dps;
  const score6040 = 0.6 * expNormal + 0.4 * expBroken;

  return {
    mainId,
    mainName: data.heroDetails[mainId].title,
    rotationUsed: activeRot.rotationId,
    useRuby3Mag,
    tm1: {
      heroId: tm1Id,
      heroName: data.heroDetails[tm1Id].title,
      grade: tm1Grade,
      is4Star: STAR_4_IDS.has(tm1Id),
      weaponId: w1.id,
      weaponName: w1.name,
      setId: bestCombo.s1,
      setName: data.setsById.get(bestCombo.s1).name,
      armorSlotIds: bestCombo.rN.arm1.map((x) => x.id),
      armorSlotNames: bestCombo.rN.arm1.map((x) => x.name),
      soulId: bestCombo.soul1,
      soulName: data.soulsById.get(bestCombo.soul1).name,
      supportStatsSummary: bestCombo.rN.stats1.panelSummary,
    },
    tm2: {
      heroId: tm2Id,
      heroName: data.heroDetails[tm2Id].title,
      grade: tm2Grade,
      is4Star: STAR_4_IDS.has(tm2Id),
      weaponId: w2.id,
      weaponName: w2.name,
      setId: bestCombo.s2,
      setName: data.setsById.get(bestCombo.s2).name,
      armorSlotIds: bestCombo.rN.arm2.map((x) => x.id),
      armorSlotNames: bestCombo.rN.arm2.map((x) => x.name),
      soulId: bestCombo.soul2,
      soulName: data.soulsById.get(bestCombo.soul2).name,
      supportStatsSummary: bestCombo.rN.stats2.panelSummary,
    },
    mainLoadoutLabel: mainLoadout.label,
    mainLoadout,
    markInfo,
    expNormal,
    expBroken,
    dpsNormal,
    dpsBroken,
    score7030: bestCombo.score7030,
    score6040,
    consumedInSim: bestCombo.rN.res.overloadSummary.totalConsumedMarksByElement,
  };
}

const t0 = Date.now();
const allHeroIds = Object.keys(data.loadout.heroes);
const teamResults = {};

for (const mainId of MAIN_7) {
  const mainName = data.heroDetails[mainId].title;
  console.log(`\nOptimizing 3-person team for ${mainId} ${mainName}...`);
  const others = allHeroIds.filter((id) => id !== mainId);
  const pairs = [];
  for (let i = 0; i < others.length; i++) {
    for (let j = i + 1; j < others.length; j++) {
      pairs.push(evaluateTeamPair(mainId, others[i], others[j]));
    }
  }
  pairs.sort((a, b) => b.score7030 - a.score7030);
  const top10 = pairs.slice(0, 10);
  const topByNormal = [...pairs].sort((a, b) => b.expNormal - a.expNormal).slice(0, 5);

  // 对 Top-5 候选配队，复核主C进队后是否应更换套装或灵子
  const top1 = top10[0];
  const mainCandOpts = getMainLoadoutOptions(mainId, top1.useRuby3Mag);
  const mainReeval = mainCandOpts.map((opt) =>
    evaluateTeamPair(mainId, top1.tm1.heroId, top1.tm2.heroId, {
      fixedMainLoadout: opt,
      fixedTm1Soul: top1.tm1.soulId,
      fixedTm2Soul: top1.tm2.soulId,
    })
  ).sort((a, b) => b.score7030 - a.score7030);

  // 若主C进队后有更优装备，以该装备重新校验前10强配队顺序
  const bestMainInTeam = mainReeval[0];
  const swappedInTeam = bestMainInTeam.mainLoadout.label !== '单人最优' &&
    bestMainInTeam.score7030 > top1.score7030 * 1.001;

  // 0精 vs 满精(grade=4) 灵子对 Top-5 的排名稳定性检查
  const g4Top5 = top10.slice(0, 5).map((p) => {
    const r4 = evaluateTeamPair(mainId, p.tm1.heroId, p.tm2.heroId, {
      soulGrade: 4,
      fixedMainLoadout: bestMainInTeam.mainLoadout,
    });
    return {
      pair: `${p.tm1.heroName}+${p.tm2.heroName}`,
      score7030_G0: Math.round(p.score7030),
      score7030_G4: Math.round(r4.score7030),
      tm1SoulG4: r4.tm1.soulName,
      tm2SoulG4: r4.tm2.soulName,
    };
  }).sort((a, b) => b.score7030_G4 - a.score7030_G4);

  // 分槽位下位替代：锁定最佳队伍的队友2，遍历其余20人替队友1；锁定队友1，遍历其余20人替队友2
  const slot1Subs = others
    .filter((id) => id !== top1.tm1.heroId && id !== top1.tm2.heroId)
    .map((id) => {
      const r = evaluateTeamPair(mainId, id, top1.tm2.heroId, { fixedMainLoadout: bestMainInTeam.mainLoadout });
      return {
        heroId: id,
        heroName: data.heroDetails[id].title,
        is4Star: STAR_4_IDS.has(id),
        setName: r.tm1.setName,
        soulName: r.tm1.soulName,
        weaponName: r.tm1.weaponName,
        score7030: Math.round(r.score7030),
        expNormal: Math.round(r.expNormal),
        expBroken: Math.round(r.expBroken),
        retainPct: Number(((r.score7030 / bestMainInTeam.score7030) * 100).toFixed(2)),
        marksClosed: r.markInfo.fullyClosed,
        markDeficit: r.markInfo.deficitTotal,
      };
    })
    .sort((a, b) => b.score7030 - a.score7030);

  const slot2Subs = others
    .filter((id) => id !== top1.tm1.heroId && id !== top1.tm2.heroId)
    .map((id) => {
      const r = evaluateTeamPair(mainId, top1.tm1.heroId, id, { fixedMainLoadout: bestMainInTeam.mainLoadout });
      return {
        heroId: id,
        heroName: data.heroDetails[id].title,
        is4Star: STAR_4_IDS.has(id),
        setName: r.tm2.setName,
        soulName: r.tm2.soulName,
        weaponName: r.tm2.weaponName,
        score7030: Math.round(r.score7030),
        expNormal: Math.round(r.expNormal),
        expBroken: Math.round(r.expBroken),
        retainPct: Number(((r.score7030 / bestMainInTeam.score7030) * 100).toFixed(2)),
        marksClosed: r.markInfo.fullyClosed,
        markDeficit: r.markInfo.deficitTotal,
      };
    })
    .sort((a, b) => b.score7030 - a.score7030);

  // 4★ 队友满弦（6弦）质变扫盘（全231组中含4★队友的前80名，重点覆盖寒悠悠/芃芃/莉莉/米蒂/星临者/卡塔露/艾妮丝/枫糖/诺诺）
  const star4Checks = [];
  const cand4StarPairs = pairs.filter((p) => p.tm1.is4Star || p.tm2.is4Star).slice(0, 80);
  for (const p of cand4StarPairs) {
    const r6 = evaluateTeamPair(mainId, p.tm1.heroId, p.tm2.heroId, {
      tm1Grade: p.tm1.is4Star ? 6 : 0,
      tm2Grade: p.tm2.is4Star ? 6 : 0,
      fixedMainLoadout: bestMainInTeam.mainLoadout,
    });
    star4Checks.push({
      pair: `${p.tm1.heroName}${p.tm1.is4Star ? '(4★满弦)' : '(5★0弦)'}+${p.tm2.heroName}${p.tm2.is4Star ? '(4★满弦)' : '(5★0弦)'}`,
      tm1Id: p.tm1.heroId,
      tm2Id: p.tm2.heroId,
      score7030_0g: Math.round(p.score7030),
      score7030_4star6g: Math.round(r6.score7030),
      vsBest0gPct: Number((((r6.score7030 - bestMainInTeam.score7030) / bestMainInTeam.score7030) * 100).toFixed(2)),
      gainFrom6gPct: Number((((r6.score7030 - p.score7030) / p.score7030) * 100).toFixed(2)),
    });
  }
  star4Checks.sort((a, b) => b.score7030_4star6g - a.score7030_4star6g);

  teamResults[mainId] = {
    heroId: mainId,
    heroName: mainName,
    bestTeam0g: top1,
    mainInTeamGearAudit: {
      swapped: swappedInTeam,
      soloOptLabel: top1.mainLoadoutLabel,
      teamOptLabel: bestMainInTeam.mainLoadoutLabel,
      teamOptGear: bestMainInTeam.mainLoadout,
      gainPct: Number((((bestMainInTeam.score7030 - top1.score7030) / top1.score7030) * 100).toFixed(2)),
      candidates: mainReeval.map((x) => ({
        label: x.mainLoadoutLabel,
        setLabel: x.mainLoadout.setLabel,
        soulId: x.mainLoadout.soulId,
        soulName: data.soulsById.get(x.mainLoadout.soulId).name,
        score7030: Math.round(x.score7030),
        expNormal: Math.round(x.expNormal),
        expBroken: Math.round(x.expBroken),
      })),
    },
    top10Pairs7030: top10,
    top5PairsPureNormal: topByNormal,
    g4SoulRankTop5: g4Top5,
    slot1Substitutes: slot1Subs.slice(0, 6),
    slot2Substitutes: slot2Subs.slice(0, 6),
    star4MaxGradeTop6: star4Checks.slice(0, 6),
    star4OutperformsBest0g: star4Checks.filter((x) => x.vsBest0gPct > 0),
  };

  console.log(
    `  Best 0g: ${top1.tm1.heroName}(${top1.tm1.setName}+${top1.tm1.soulName}) + ${top1.tm2.heroName}(${top1.tm2.setName}+${top1.tm2.soulName}) | 70/30=${Math.round(top1.score7030)} (Norm=${Math.round(top1.expNormal)}, Brk=${Math.round(top1.expBroken)}) | closed=${top1.markInfo.fullyClosed}`
  );
  if (swappedInTeam) {
    console.log(`  ↳ Main gear swap in team: ${top1.mainLoadoutLabel} -> ${bestMainInTeam.mainLoadoutLabel} (+${teamResults[mainId].mainInTeamGearAudit.gainPct}%)`);
  }
  if (teamResults[mainId].star4OutperformsBest0g.length) {
    console.log(`  ↳ 4★6弦反超0弦Top1: ${teamResults[mainId].star4OutperformsBest0g.slice(0, 2).map((x) => `${x.pair} (+${x.vsBest0gPct}%)`).join('; ')}`);
  }
}

const outData = {
  generatedAt: new Date().toISOString(),
  ruleMode: '3217420',
  baseline: '全员Lv.100 0弦为主口径 | 灵子0精为主(附满精对照) | 4★队友6弦单列质变对照 | 常态70%+破架势30%综合评分(附纯常态与60/40敏感性)',
  elapsedMs: Date.now() - t0,
  heroes: teamResults,
};

const outPath = path.join(WORK_DIR, 'data/team_candidates.json');
fs.writeFileSync(outPath, JSON.stringify(outData, null, 2), 'utf8');
console.log(`\nAll 7 teams done in ${outData.elapsedMs} ms! Saved to ${outPath}`);
