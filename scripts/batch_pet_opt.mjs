import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadWikiData, calcRotationDamage, calculateBaseStats4874 } from './calc_engine.mjs';
import { WORK_DIR, resolveWikiRoot } from './paths.mjs';

const WIKI_ROOT = path.join(resolveWikiRoot(), 'content', 'v2');

const data = loadWikiData();
const teamsBest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/teams_best.json'), 'utf8'));
const rotationsV1 = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/rotations_v1.json'), 'utf8'));
const petsEndgame = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/cleaned_pets_endgame.json'), 'utf8')).pets;
const petAttrModels = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/cleaned_pet_attribute_models.json'), 'utf8')).models;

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

function getBreakerChaseBuff(heroId) {
  switch (heroId) {
    case '107003': return { id: 'chase:107003', name: '阿比·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '111001': return { id: 'chase:111001', name: '法兰塔·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    case '112001': return { id: 'chase:112001', name: '姬瑟贝露·趁胜追击(2层)', kind: 'breakVulnerability', value: 20, scope: 'enemy', requiresBroken: true };
    case '199003': return { id: 'chase:199003', name: '诺诺·趁胜追击(4层)', kind: 'breakVulnerability', value: 40, scope: 'enemy', requiresBroken: true };
    default: return null;
  }
}

function readRawPet(petId) {
  const full = path.join(WIKI_ROOT, `details/pet/${petId}.json.gz`);
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(full)).toString('utf8'));
}

function computePetStats(pet, rawPet, talentLevel) {
  const model = petAttrModels[pet.attrModelKey];
  const baseLv100 = {};
  for (const a of model?.preciseBaseAttributes || []) {
    baseLv100[String(a.id)] = Number(a.values[a.values.length - 1] || 0);
  }
  const talentsByAttr = {};
  for (const a of rawPet.numeric?.attributes || []) {
    const t = (a.talents || []).find((x) => x.level === talentLevel);
    if (t) talentsByAttr[String(a.id)] = t.interA;
  }
  const scale = (attrId, isCrit = false) => {
    const v = baseLv100[attrId] || 0;
    const interA = talentsByAttr[attrId];
    if (interA === undefined) return v;
    return isCrit ? v + interA : (v * interA) / 100;
  };
  return {
    hp: scale('5'),
    atk: scale('1'),
    def: scale('3'),
    critRatePct: scale('7', true) / 100, // e.g., 49.76 means 49.76%
    ovl: scale('229'),
    brk: scale('230'),
  };
}

function calcScalingValue(base, step, inc, cap, statVal) {
  const tiers = Math.floor(Math.max(0, statVal) / step);
  return Math.min(cap, Number((base + tiers * inc).toFixed(4)));
}

function pickStatVal(stats, statText) {
  if (statText.includes('生命')) return stats.hp;
  if (statText.includes('超限强度')) return stats.ovl;
  if (statText.includes('防御')) return stats.def;
  if (statText.includes('暴击率')) return stats.critRatePct;
  if (statText.includes('破韧')) return stats.brk;
  if (statText.includes('攻击')) return stats.atk;
  return 0;
}

/**
 * Parse a pet's traits and Lv.5 battleSkills[特技] into structured buffs/marks/utility.
 * Strictly follows 3217420 variants[0] and distinguishes slotRestriction:
 * - 'mainOnly': 仅自身与搭档 / 自身及搭档
 * - 'teammateOnly': 自身外友方 (e.g. 500166 电音花)
 * - 'any': 友方全体 / 队伍 / X属性友方 / 领域内友方 / 敌方Debuff
 */
function parsePetMechanics(pet, rawPet, statsSSS, statsS) {
  const ult = (pet.battleSkills || []).find((s) => s.category === '特技');
  const ultDesc = (ult?.variants?.[0]?.description || '').replace(/\n/g, ' ');
  const ultLv5 = rawPet.petSkills?.battle?.find((s) => s.category === '特技')?.variants?.[0]?.levels?.at(-1);
  const ultPower = ult?.variants?.[0]?.power ?? null;
  const ultCd = ult?.cooldownSeconds ?? null;
  const traits = pet.traits || [];

  const marksGenerated = {};
  const addMark = (el, cnt) => {
    marksGenerated[el] = (marksGenerated[el] || 0) + cnt;
  };
  for (const m of ultDesc.matchAll(/(?:友方全体获得|为队伍添加)(\d+)枚([火水木风雷地光暗冰])印记/g)) {
    addMark(m[2], Number(m[1]));
  }

  const buffsSSS = [];
  const buffsS = [];
  const pushDual = (mkBuff) => {
    buffsSSS.push(mkBuff(statsSSS, 'SSS'));
    buffsS.push(mkBuff(statsS, 'S'));
  };

  // Helper to register trait/ult buffs cleanly with accurate conservative stacks & slot scopes
  const addBuffDef = (def) => {
    pushDual((stats, tier) => {
      const val = typeof def.valueFn === 'function' ? def.valueFn(stats) : def.value;
      return {
        id: `pet:${pet.id}:${def.key}:${tier}`,
        group: def.sharedGroup || `pet:${pet.id}:${def.key}`,
        series: def.sharedGroup || `pet:${pet.id}:${def.key}`,
        name: `${pet.name}·${def.label}`,
        kind: def.kind,
        value: Number(val.toFixed(4)),
        basis: def.basis || 'ATK',
        element: def.element || undefined,
        scope: def.scope || 'team',
        slotRestriction: def.slotRestriction || 'any', // 'mainOnly' | 'teammateOnly' | 'any'
        requiredHeroElement: def.requiredHeroElement || undefined, // checks if main DPS has this element
        requiresBroken: def.requiresBroken || false,
        alwaysOn: true,
        note: def.note || '',
      };
    });
  };

  // --- Explicit, verified rules for EVERY endgame pet with team/partner/enemy effect ---
  // Check pattern-based + pet-specific exact overrides to ensure 0 misses and 0 mis-parsings!
  const id = String(pet.id);

  // 1. Scaling buffs in ult ("每有X点基础Y，额外提高Z%，上限不超过C%")
  // Note: some pets have custom stacks or special traits, handled cleanly below.
  switch (id) {
    case '500260': // 萝冠灵狐
      addBuffDef({ key: 't_cd', label: '华贵皮毛(暴伤)', kind: 'critDamage', value: 6.5, sharedGroup: 'pet-trait:华贵皮毛' });
      addBuffDef({ key: 't_oc', label: '华贵皮毛(超限会心)', kind: 'overloadCrit', value: 6.5, sharedGroup: 'pet-trait:华贵皮毛:oc' });
      addBuffDef({ key: 'u_cr', label: '萝冠之息(全队暴击)', kind: 'critRate', valueFn: (st) => calcScalingValue(0.9, 10, 1.2, 9, st.critRatePct) });
      break;
    case '500751': // 莱朵斯
      addBuffDef({ key: 't_cd', label: '华贵皮毛(暴伤)', kind: 'critDamage', value: 6.5, sharedGroup: 'pet-trait:华贵皮毛' });
      addBuffDef({ key: 't_oc', label: '华贵皮毛(超限会心)', kind: 'overloadCrit', value: 6.5, sharedGroup: 'pet-trait:华贵皮毛:oc' });
      addBuffDef({ key: 'u_wood', label: '特技(全队木伤)', kind: 'element', element: '木', valueFn: (st) => calcScalingValue(1.5, 100, 0.9, 15, st.ovl) });
      break;
    case '500246': // 烈焰角牛
      addBuffDef({ key: 'u_atk', label: '烈焰冲击(搭档攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(0.9, 100, 0.3, 9, st.atk), slotRestriction: 'mainOnly' });
      break;
    case '500748': // 糖啾啾
      addBuffDef({ key: 'u_fvuln', label: '呼朋引伴(受火伤+4.5%)', kind: 'elementVulnerability', element: '火', value: 4.5, scope: 'enemy', sharedGroup: 'pet-status:受火属性伤害提高·小' });
      break;
    case '500818': // 辣鸡
      addBuffDef({ key: 'u_fvuln', label: '燃尽了(敌受火伤)', kind: 'elementVulnerability', element: '火', valueFn: (st) => calcScalingValue(1.5, 100, 0.9, 15, st.ovl), scope: 'enemy' });
      break;
    case '500897': // 蒜鸟
      addBuffDef({ key: 'u_vuln', label: '充分入味(烟雾敌受全伤+2%)', kind: 'vulnerability', value: 2, scope: 'enemy' });
      break;
    case '500213': // 菇噜噜
      addBuffDef({ key: 't_dark', label: '幽暗氛围(搭档暗伤)', kind: 'element', element: '暗', value: 14, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:幽暗氛围' });
      addBuffDef({ key: 'u_dvuln', label: '菇噜噜噜(敌受暗伤)', kind: 'elementVulnerability', element: '暗', valueFn: (st) => calcScalingValue(1.5, 100, 0.5, 15, st.atk), scope: 'enemy' });
      break;
    case '500007': // 焰灵偶
      addBuffDef({ key: 'u_fire', label: '特技(全队火伤)', kind: 'element', element: '火', valueFn: (st) => calcScalingValue(1.5, 100, 0.9, 15, st.ovl) });
      break;
    case '500116': // 霜灵偶
      addBuffDef({ key: 'u_ivuln', label: '霜灵寒域(敌受冰伤+4.5%)', kind: 'elementVulnerability', element: '冰', value: 4.5, scope: 'enemy', sharedGroup: 'pet-status:受冰属性伤害提高·小' });
      break;
    case '500125': // 岚音花
      addBuffDef({ key: 't_ovl', label: '花灵(搭档超限强度+13%)', kind: 'overloadPercent', value: 13, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:花灵' });
      addBuffDef({ key: 'u_wind', label: '风场(风伤3层)', kind: 'element', element: '风', valueFn: (st) => calcScalingValue(0.5, 100, 0.3, 5, st.ovl) * 3, note: '风场8s内每2s叠1层，满3层' });
      break;
    case '500166': // 电音花
      addBuffDef({ key: 't_ovl', label: '花灵(搭档超限强度+13%)', kind: 'overloadPercent', value: 13, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:花灵' });
      addBuffDef({ key: 'u_elec', label: '雷音乐章(自身外友方雷伤)', kind: 'element', element: '雷', valueFn: (st) => calcScalingValue(1.5, 100, 0.9, 15, st.ovl), slotRestriction: 'teammateOnly', note: '技能明写“自身外友方”，仅装在队友位时对主C生效' });
      break;
    case '500209': // 森境鹿
      addBuffDef({ key: 't_oc', label: '森林祝福(木友超限会心+7%)', kind: 'overloadCrit', element: '木', value: 7, note: '获得木印记触发，20s' });
      addBuffDef({ key: 'u_watk', label: '特技(木友攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(0.9, 100, 0.3, 9, st.atk), requiredHeroElement: '木' });
      break;
    case '500206': // 驮驮龙
      addBuffDef({ key: 't_lovl', label: '折光表皮(全队光超限+22%)', kind: 'overloadDamage', element: '光', value: 22 });
      addBuffDef({ key: 'u_atk', label: '特技(全队攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(0.9, 1000, 0.2, 9, st.hp) });
      break;
    case '500096': // 雾球蛙
      addBuffDef({ key: 'u_dvuln', label: '特技(敌受暗伤)', kind: 'elementVulnerability', element: '暗', valueFn: (st) => calcScalingValue(1.5, 100, 0.5, 15, st.atk), scope: 'enemy' });
      break;
    case '500370': // 音霸蛙
      addBuffDef({ key: 't_atk', label: '演奏家(全队攻1层保守)', kind: 'statPercent', basis: 'ATK', value: 2, note: '单轮1层+2%，长线叠2层+4%' });
      break;
    case '500820': // 雷雷云
      addBuffDef({ key: 't_cd', label: '蓄变电芯(雷友暴伤+22%)', kind: 'critDamage', value: 22, requiredHeroElement: '雷', note: '雷属性友方暴伤+22%' });
      addBuffDef({ key: 'u_evuln', label: '特技(敌受雷伤)', kind: 'elementVulnerability', element: '雷', valueFn: (st) => calcScalingValue(1.5, 100, 0.5, 15, st.atk), scope: 'enemy' });
      break;
    case '500356': // 乌尔·狼神降临
      addBuffDef({ key: 'u_ice', label: '特技(搭档冰伤+4.5%)', kind: 'element', element: '冰', value: 4.5, slotRestriction: 'mainOnly', sharedGroup: 'pet-status:冰属性伤害提升·小' });
      break;
    case '500371': // 摩空球
      addBuffDef({ key: 't_wind', label: '风压(搭档风伤+9%)', kind: 'element', element: '风', value: 9, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:风压' });
      addBuffDef({ key: 'u_ovl', label: '特技(全队超限强度%)', kind: 'overloadPercent', valueFn: (st) => calcScalingValue(1.5, 100, 0.9, 15, st.ovl) });
      break;
    case '500470': // 秋日守望者
      addBuffDef({ key: 'u_gvuln', label: '特技(敌受地伤+4.5%)', kind: 'elementVulnerability', element: '地', value: 4.5, scope: 'enemy', sharedGroup: 'pet-status:受地属性伤害提高·小' });
      break;
    case '500137': // 磐甲兽
      addBuffDef({ key: 't_flat', label: '磐岩护甲(30%防转地友攻)', kind: 'statFlat', basis: 'ATK', valueFn: (st) => st.def * 0.3, requiredHeroElement: '地' });
      break;
    case '500140': // 炎晶甲
      addBuffDef({ key: 't_ovl', label: '蓄能结晶(全队超强4层保守)', kind: 'overloadPercent', value: 5.2, sharedGroup: 'pet-trait:蓄能结晶', note: '单轮保守4层+5.2%，长线满10层+13%' });
      addBuffDef({ key: 'u_fovl', label: '特技(火友超强%)', kind: 'overloadPercent', valueFn: (st) => calcScalingValue(1.5, 1000, 0.4, 15, st.hp), requiredHeroElement: '火' });
      break;
    case '500715': // 蓝晶刺
      addBuffDef({ key: 't_ovl', label: '蓄能结晶(全队超强4层保守)', kind: 'overloadPercent', value: 5.2, sharedGroup: 'pet-trait:蓄能结晶', note: '单轮保守4层+5.2%，长线满10层+13%' });
      break;
    case '500753': // 流光烬灭星喵
      addBuffDef({ key: 'u_def', label: '烬灭(单轮6层保守-9.6%防)', kind: 'defenseReduction', value: 9.6, scope: 'enemy', note: '起手6弹=6层(-9.6%防)；20s+暖机12弹=满10层(-16%防)' });
      break;
    case '500355': // 夜猫鸮
      addBuffDef({ key: 'u_dvuln', label: '特技(敌受暗伤)', kind: 'elementVulnerability', element: '暗', valueFn: (st) => calcScalingValue(1.5, 100, 0.9, 15, st.ovl), scope: 'enemy' });
      break;
    case '500181': // 笑面蝠
      addBuffDef({ key: 'u_datk', label: '特技(暗友攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(0.9, 100, 0.3, 9, st.atk), requiredHeroElement: '暗' });
      break;
    case '500558': // 黑白无安
      addBuffDef({ key: 't_cr', label: '幽火(全队暴击+9.5%)', kind: 'critRate', value: 9.5 });
      addBuffDef({ key: 'u_cd', label: '特技(全队暴伤)', kind: 'critDamage', valueFn: (st) => calcScalingValue(1.5, 10, 1.9, 15, st.critRatePct) });
      break;
    case '500752': // 盖娅
      addBuffDef({ key: 't_wat', label: '水花四溅(全队水伤1层)', kind: 'element', element: '水', value: 2.9, sharedGroup: 'pet-trait:水花四溅', note: '单轮1层+2.9%，长线叠10层+29%' });
      break;
    case '500187': // 蓝羽西格尼
      addBuffDef({ key: 't_wat', label: '水花四溅(全队水伤1层)', kind: 'element', element: '水', value: 2.9, sharedGroup: 'pet-trait:水花四溅', note: '单轮1层+2.9%，长线叠10层+29%' });
      break;
    case '500933': // 黄羽阿尔比
      addBuffDef({ key: 'u_light', label: '灵光狂闪(搭档光伤+15%)', kind: 'element', element: '光', value: 15, slotRestriction: 'mainOnly' });
      addBuffDef({ key: 'u_cd', label: '灵光狂闪(搭档暴伤+15%)', kind: 'critDamage', value: 15, slotRestriction: 'mainOnly' });
      break;
    case '500421': // 粒粒大王
      addBuffDef({ key: 't_cr', label: '振奋谷粒(搭档暴击+4%)', kind: 'critRate', value: 4, slotRestriction: 'mainOnly', note: '持续5s' });
      break;
    case '500025': // 拉加野猪
      addBuffDef({ key: 'u_elec', label: '特技(全队雷伤)', kind: 'element', element: '雷', valueFn: (st) => calcScalingValue(2.1, 100, 1.3, 21, st.ovl) });
      break;
    case '500231': // 铁鬃霸主
      addBuffDef({ key: 'u_elec', label: '霸主奔袭(全队雷伤)', kind: 'element', element: '雷', valueFn: (st) => calcScalingValue(2.1, 100, 1.3, 21, st.ovl) });
      break;
    case '500321': // 狱鬼面
      addBuffDef({ key: 't_df', label: '暗焰侵蚀(10层敌受暗火伤+4%)', kind: 'elementVulnerability', element: '火', value: 4, scope: 'enemy', note: '需自身攻击叠10层' });
      addBuffDef({ key: 't_da', label: '暗焰侵蚀(10层敌受暗伤+4%)', kind: 'elementVulnerability', element: '暗', value: 4, scope: 'enemy' });
      break;
    case '500042': // 角斗蜥
      addBuffDef({ key: 'u_atk', label: '角斗重锤(地搭档攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(1.5, 100, 0.5, 15, st.atk), slotRestriction: 'mainOnly', requiredHeroElement: '地' });
      break;
    case '500309': // 洛伊莱
      addBuffDef({ key: 't_lvuln', label: '神圣惩戒(10层敌受光伤+14%)', kind: 'elementVulnerability', element: '光', value: 14, scope: 'enemy', note: '多道贯穿光束叠满10层' });
      break;
    case '500168': // 霆羽兽
      addBuffDef({ key: 'u_vuln', label: '特技(敌受全伤+4%)', kind: 'vulnerability', value: 4, scope: 'enemy', sharedGroup: 'pet-status:受到伤害提高·大' });
      break;
    case '500045': // 幻蝶
      addBuffDef({ key: 't_atk', label: '活性磷粉(搭档攻1层保守)', kind: 'statPercent', basis: 'ATK', value: 1.7, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:活性磷粉' });
      addBuffDef({ key: 'u_ovl', label: '特技(风搭档超限强度%)', kind: 'overloadPercent', valueFn: (st) => calcScalingValue(2.1, 100, 1.3, 21, st.ovl), slotRestriction: 'mainOnly', requiredHeroElement: '风' });
      break;
    case '500185': // 森彩灵蝶
      addBuffDef({ key: 't_atk', label: '活性磷粉(搭档攻1层保守)', kind: 'statPercent', basis: 'ATK', value: 1.7, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:活性磷粉' });
      addBuffDef({ key: 'u_ovl', label: '幻惑之风(风搭档超限强度%)', kind: 'overloadPercent', valueFn: (st) => calcScalingValue(2.7, 100, 1.6, 27, st.ovl), slotRestriction: 'mainOnly', requiredHeroElement: '风' });
      break;
    case '500360': // 怯影之翼
      addBuffDef({ key: 'u_cr', label: '暗影爪袭(暗搭档暴击%)', kind: 'critRate', valueFn: (st) => calcScalingValue(1.5, 100, 0.5, 15, st.atk), slotRestriction: 'mainOnly', requiredHeroElement: '暗' });
      break;
    case '500070': // 电锯螳
      addBuffDef({ key: 't_elec', label: '导电体(雷友雷伤+14%)', kind: 'element', element: '雷', value: 14, requiredHeroElement: '雷' });
      addBuffDef({ key: 'u_oc', label: '特技(雷搭档超限会心%)', kind: 'overloadCrit', valueFn: (st) => calcScalingValue(1.5, 100, 1.1, 18, st.ovl), slotRestriction: 'mainOnly', requiredHeroElement: '雷' });
      break;
    case '500611': // 梦华九尾
      addBuffDef({ key: 'u_fire', label: '缘(全队火伤4层保守)', kind: 'element', element: '火', valueFn: (st) => calcScalingValue(0.3, 100, 0.2, 3, st.ovl) * 4, note: '单轮特技3层+1技能=4层；长线9层触发缘聚额外+5%火伤' });
      break;
    case '500056': // 风翼狮鹫
      addBuffDef({ key: 't_wind', label: '风压(搭档风伤+9%)', kind: 'element', element: '风', value: 9, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:风压' });
      addBuffDef({ key: 'u_cr', label: '特技(搭档暴击+5%)', kind: 'critRate', value: 5, slotRestriction: 'mainOnly', sharedGroup: 'pet-status:暴击率提高·大' });
      break;
    case '500766': // 燎焰炽龙
      addBuffDef({ key: 'u_cr', label: '燎焰(火搭档暴击+16%)', kind: 'critRate', value: 16, slotRestriction: 'mainOnly', requiredHeroElement: '火' });
      addBuffDef({ key: 'u_cd', label: '燎焰(火搭档暴伤+30%)', kind: 'critDamage', value: 30, slotRestriction: 'mainOnly', requiredHeroElement: '火' });
      break;
    case '500537': // 柯瑞夏
      addBuffDef({ key: 'u_atk', label: '丰收领域(领域友方攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(1.5, 1000, 0.4, 15, st.hp), note: '领域持续7.5s' });
      break;
    case '500364': // 阿玛尔蒂亚
      addBuffDef({ key: 't_w', label: '层浪(水友增伤5层保守+3.5%)', kind: 'element', element: '水', value: 3.5, requiredHeroElement: '水', note: '单轮保守5层+3.5%，上限10层+7%' });
      addBuffDef({ key: 't_l', label: '层浪(光友增伤5层保守+3.5%)', kind: 'element', element: '光', value: 3.5, requiredHeroElement: '光' });
      addBuffDef({ key: 'u_w', label: '辉光甘泉(全队水伤%)', kind: 'element', element: '水', valueFn: (st) => calcScalingValue(2.7, 1000, 0.7, 27, st.hp) });
      addBuffDef({ key: 'u_l', label: '辉光甘泉(全队光伤%)', kind: 'element', element: '光', valueFn: (st) => calcScalingValue(2.7, 1000, 0.7, 27, st.hp) });
      break;
    case '500871': // 玉鳞玄龙
      addBuffDef({ key: 't_ivuln', label: '极寒王威(5层敌受冰伤)', kind: 'elementVulnerability', element: '冰', valueFn: (st) => calcScalingValue(0.5, 100, 0.2, 2.7, st.ovl) * 5, scope: 'enemy' });
      break;
    case '500220': // 星云伊欧
      addBuffDef({ key: 't_dark', label: '幽暗氛围(搭档暗伤+14%)', kind: 'element', element: '暗', value: 14, slotRestriction: 'mainOnly', sharedGroup: 'pet-trait:幽暗氛围' });
      addBuffDef({ key: 'u_datk', label: '特技(暗友攻%)', kind: 'statPercent', basis: 'ATK', valueFn: (st) => calcScalingValue(1.5, 100, 0.5, 15, st.atk), requiredHeroElement: '暗' });
      addBuffDef({ key: 'u_dvuln', label: '黑暗星云(敌受暗伤)', kind: 'elementVulnerability', element: '暗', value: 16, scope: 'enemy', note: '若按10层满' });
      break;
    default:
      break;
  }

  // Utility tags
  const allTxt = traits.map((t) => `${t.title}:${t.body}`).join(' ') + ' ' + ultDesc;
  const utilityTags = [];
  if (/恢复.*生命|治疗/.test(allTxt)) utilityTags.push('治疗');
  if (/护盾/.test(allTxt)) utilityTags.push('护盾');
  if (/架势.*破坏|架势被破坏效率/.test(allTxt)) utilityTags.push('破架势');
  if (/能量|蓄能/.test(allTxt)) utilityTags.push('回能');
  if (/重整状态/.test(allTxt)) utilityTags.push('复活兜底');
  if (/解除.*持续伤害|移除.*持续伤害|免疫「裂伤」/.test(allTxt)) utilityTags.push('驱散/免疫');
  if (/牵引/.test(allTxt)) utilityTags.push('聚怪');
  if (Object.keys(marksGenerated).length > 0) utilityTags.push('产印记');

  return {
    id,
    name: pet.name,
    element: pet.element,
    stage: pet.stage,
    ultTitle: ult?.title || '',
    ultCooldownSec: ultCd,
    ultPower,
    traits: traits.map((t) => ({ title: t.title, body: t.body })),
    ultDescription: ultDesc,
    statsSSS,
    statsS,
    marksGenerated,
    buffsSSS,
    buffsS,
    utilityTags,
    isDuplicateModelOf: id === '500298' ? '500024' : id === '500024' ? '500298' : null,
  };
}

// Build full catalog
const catalog = petsEndgame.map((p) => {
  const raw = readRawPet(p.id);
  const sss = computePetStats(p, raw, 9);
  const s = computePetStats(p, raw, 7);
  return parsePetMechanics(p, raw, sss, s);
});

const catalogById = Object.fromEntries(catalog.map((c) => [c.id, c]));

// Audit: check if any pet outside our switch has team/partner/enemy numeric buff
for (const p of petsEndgame) {
  const c = catalogById[p.id];
  if (!c.buffsSSS.length && !Object.keys(c.marksGenerated).length) {
    const txt = (p.traits || []).map((t) => t.body).join(' ') + ' ' + c.ultDescription;
    if (/(友方|全体|搭档|队伍|敌方受到|防御力降低)/.test(txt) && !/(恢复.*生命|护盾|受治疗|移动速度|攻击力降低|免疫|移除)/.test(txt)) {
      console.warn(`[AUDIT WARN] Potential unparsed buff on ${p.id} ${p.name}: ${txt}`);
    }
  }
}

fs.writeFileSync(path.join(WORK_DIR, 'data/pet_buff_catalog.json'), JSON.stringify({
  version: 'stage3-pet-catalog-v1',
  generatedAt: new Date().toISOString(),
  count: catalog.length,
  uniqueEffectiveCount: catalog.filter((c) => c.id !== '500298').length,
  pets: catalog,
}, null, 2), 'utf8');
console.log(`Catalog built: ${catalog.length} pets (${catalog.filter((c) => c.buffsSSS.length || Object.keys(c.marksGenerated).length).length} with combat buffs or marks).`);

// Helper: Get hero elements from heroDetails
function getHeroElements(heroId) {
  const d = data.heroDetails[heroId];
  const sub = d?.subtitle || '';
  return sub.split(/[、,，\s]+/).filter(Boolean);
}

// Helper: Collect valid buffs & marks for a 3-pet assignment [petMain, petT1, petT2]
function resolveTeamPetsEffects(heroId, petIds, tier = 'SSS') {
  const heroEls = new Set(getHeroElements(heroId));
  const customBuffs = [];
  const extraMarks = {};
  const [pMainId, pT1Id, pT2Id] = petIds;
  const slots = [
    { slotName: 'mainC', petId: pMainId, isMain: true },
    { slotName: 'teammate1', petId: pT1Id, isMain: false },
    { slotName: 'teammate2', petId: pT2Id, isMain: false },
  ];
  for (const s of slots) {
    if (!s.petId) continue;
    const pc = catalogById[s.petId];
    if (!pc) continue;
    for (const [el, cnt] of Object.entries(pc.marksGenerated)) {
      extraMarks[el] = (extraMarks[el] || 0) + cnt;
    }
    const rawBuffs = tier === 'SSS' ? pc.buffsSSS : pc.buffsS;
    for (const b of rawBuffs) {
      if (b.slotRestriction === 'mainOnly' && !s.isMain) continue;
      if (b.slotRestriction === 'teammateOnly' && s.isMain) continue;
      if (b.requiredHeroElement && !heroEls.has(b.requiredHeroElement)) continue;
      customBuffs.push({
        ...b,
        slotSource: s.slotName,
        petId: s.petId,
        petName: pc.name,
      });
    }
  }
  return { customBuffs, extraMarks };
}

// Team evaluator using exact verify_stage2.mjs logic + pet effects
function evalTeam(heroId, teamObj, petIds, tier = 'SSS', overrideRotation = null) {
  const actLoad = teamObj.activeLoadout;
  const use3Mag = !overrideRotation && heroId === '103002' && teamObj.rotationUsed === '103002_entry_thunder_3mag';
  const baseRot = rotationsV1.heroes[heroId].rotations[0];
  const actions = overrideRotation ? overrideRotation.actions : (use3Mag ? RUBY_3MAG_ACTIONS : baseRot.actions);
  const dur = overrideRotation ? overrideRotation.cycleDurationSec : (use3Mag ? 19.5 : baseRot.cycleDurationSec);

  const { customBuffs: petBuffs, extraMarks } = resolveTeamPetsEffects(heroId, petIds, tier);

  const initialMarks = {};
  for (const [el, cnt] of Object.entries(teamObj.markClosure?.genPool || {})) {
    initialMarks[el] = Math.min(5, cnt);
  }
  for (const [el, cnt] of Object.entries(extraMarks)) {
    initialMarks[el] = Math.min(5, (initialMarks[el] || 0) + cnt);
  }

  const uniqueElCount = new Set([
    ...Object.keys(initialMarks).filter((k) => initialMarks[k] > 0),
    ...Object.keys((use3Mag ? { '火': 2 } : (overrideRotation?.markEconomy?.generated || baseRot.markEconomy?.generated)) || {}),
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
  const expNormal = rN.totals.expected;
  const expBroken = rB.totals.expected;
  const score7030 = expNormal * 0.7 + expBroken * 0.3;
  return {
    expNormal,
    expBroken,
    dpsNormal: expNormal / dur,
    dpsBroken: expBroken / dur,
    score7030,
    dur,
    consumedNormal: rN.overloadSummary.totalConsumedMarksByElement,
    petBuffsApplied: petBuffs.map((b) => ({ id: b.id, group: b.group, name: b.name, kind: b.kind, value: b.value, element: b.element, scope: b.scope, slotSource: b.slotSource, petId: b.petId, petName: b.petName })),
    extraMarks,
  };
}

// 1. Verify zero-pet baselines & sanity test customBuff injection
console.log('=== BASELINE CHECK (NO PETS) ===');
for (const hid of MAIN_7) {
  const t = teamsBest.teams[hid];
  const base = evalTeam(hid, t, [null, null, null], 'SSS');
  const err = Math.abs(base.score7030 - t.metrics.score7030) / t.metrics.score7030;
  console.log(`${hid} ${t.heroName}: ${base.score7030.toFixed(2)} vs ${t.metrics.score7030.toFixed(2)} (err=${(err * 100).toFixed(5)}%)`);
  if (err > 0.0001) throw new Error(`Baseline mismatch on ${hid}`);
}

// Sanity test: inject 500558 黑白无安 (+9.5% critRate, +7.2% critDmg) on 101008 佩佩
const test558 = evalTeam('101008', teamsBest.teams['101008'], ['500558', null, null], 'SSS');
const base1008 = evalTeam('101008', teamsBest.teams['101008'], [null, null, null], 'SSS');
console.log(`Sanity test 500558 on 101008: ${base1008.score7030.toFixed(0)} -> ${test558.score7030.toFixed(0)} (+${(((test558.score7030 / base1008.score7030) - 1) * 100).toFixed(2)}%)`);
if (test558.score7030 <= base1008.score7030 * 1.02) throw new Error('Sanity test failed: customBuff did not increase damage as expected!');

// Deduplicate 500298 (duplicate of 500024 菜鸡) from search pool
const searchPool = catalog.filter((c) => c.id !== '500298' && (c.buffsSSS.length > 0 || Object.keys(c.marksGenerated).length > 0));
console.log(`Active search pool size: ${searchPool.length} pets`);

const results = {};

for (const hid of MAIN_7) {
  const t = teamsBest.teams[hid];
  const heroEls = new Set(getHeroElements(hid));
  const base = evalTeam(hid, t, [null, null, null], 'SSS');

  // Single-pet marginal ranking at mainC slot and teammate slot
  const singleMain = [];
  const singleTm = [];
  for (const pc of searchPool) {
    const rM = evalTeam(hid, t, [pc.id, null, null], 'SSS');
    const gainM = ((rM.score7030 / base.score7030) - 1) * 100;
    singleMain.push({ petId: pc.id, petName: pc.name, element: pc.element, stage: pc.stage, gainPct: Number(gainM.toFixed(3)), score7030: Number(rM.score7030.toFixed(2)), marks: pc.marksGenerated, buffsCount: rM.petBuffsApplied.length });

    const rT = evalTeam(hid, t, [null, pc.id, null], 'SSS');
    const gainT = ((rT.score7030 / base.score7030) - 1) * 100;
    singleTm.push({ petId: pc.id, petName: pc.name, element: pc.element, stage: pc.stage, gainPct: Number(gainT.toFixed(3)), score7030: Number(rT.score7030.toFixed(2)), marks: pc.marksGenerated, buffsCount: rT.petBuffsApplied.length });
  }
  singleMain.sort((a, b) => b.score7030 - a.score7030);
  singleTm.sort((a, b) => b.score7030 - a.score7030);

  // Build candidate pool for 3-pet exhaustive combo:
  // Top 14 mainC + Top 18 teammate + all pets generating any element needed by main DPS + all 8 ultra pets in searchPool
  const rotNeedEls = Object.keys(rotationsV1.heroes[hid].rotations[0].markEconomy?.consumed || {});
  const poolMainSet = new Set([
    ...singleMain.filter((x) => x.gainPct > 0).slice(0, 14).map((x) => x.petId),
    ...searchPool.filter((c) => rotNeedEls.some((el) => c.marksGenerated[el])).map((c) => c.id),
    ...searchPool.filter((c) => c.stage === '超限体' && (c.buffsSSS.some((b) => !b.requiredHeroElement || heroEls.has(b.requiredHeroElement)) || rotNeedEls.some((el) => c.marksGenerated[el]))).map((c) => c.id),
  ]);
  const poolTmSet = new Set([
    ...singleTm.filter((x) => x.gainPct > 0).slice(0, 18).map((x) => x.petId),
    ...searchPool.filter((c) => rotNeedEls.some((el) => c.marksGenerated[el])).map((c) => c.id),
    ...searchPool.filter((c) => c.stage === '超限体' && c.buffsSSS.some((b) => b.slotRestriction !== 'mainOnly' && (!b.requiredHeroElement || heroEls.has(b.requiredHeroElement)))).map((c) => c.id),
  ]);
  const poolMain = [...poolMainSet];
  const poolTm = [...poolTmSet];

  // Canonical unordered pair for teammate1 & teammate2 (since teammate1 & teammate2 slots are symmetric for team buffs/marks!)
  const combos = [];
  for (const mId of poolMain) {
    for (let i = 0; i < poolTm.length; i++) {
      const t1 = poolTm[i];
      if (t1 === mId) continue;
      for (let j = i + 1; j < poolTm.length; j++) {
        const t2 = poolTm[j];
        if (t2 === mId) continue;
        const r = evalTeam(hid, t, [mId, t1, t2], 'SSS');
        combos.push({
          petIds: [mId, t1, t2],
          petNames: [catalogById[mId].name, catalogById[t1].name, catalogById[t2].name],
          score7030: Number(r.score7030.toFixed(2)),
          expNormal: Number(r.expNormal.toFixed(2)),
          expBroken: Number(r.expBroken.toFixed(2)),
          gainPct: Number((((r.score7030 / base.score7030) - 1) * 100).toFixed(2)),
          extraMarks: r.extraMarks,
          consumedNormal: r.consumedNormal,
        });
      }
    }
  }
  combos.sort((a, b) => b.score7030 - a.score7030);

  // Best combo & check S-potential rank stability on Top 10 combos
  const top10 = combos.slice(0, 10).map((c) => {
    const rS = evalTeam(hid, t, c.petIds, 'S');
    return { ...c, score7030_S: Number(rS.score7030.toFixed(2)), gainPct_S: Number((((rS.score7030 / base.score7030) - 1) * 100).toFixed(2)) };
  });

  const best = top10[0];
  const bestFull = evalTeam(hid, t, best.petIds, 'SSS');

  // For each of the 3 slots, fix the other 2 pets and rank all substitute pets in searchPool (excluding the other 2 fixed pets)
  const slotSubstitutes = [0, 1, 2].map((slotIdx) => {
    const subs = [];
    for (const pc of searchPool) {
      if (pc.id === best.petIds[0] || pc.id === best.petIds[1] || pc.id === best.petIds[2]) continue;
      const testIds = [...best.petIds];
      testIds[slotIdx] = pc.id;
      const rSub = evalTeam(hid, t, testIds, 'SSS');
      const retainPct = (rSub.score7030 / best.score7030) * 100;
      const vsZeroGain = ((rSub.score7030 / base.score7030) - 1) * 100;
      subs.push({
        petId: pc.id,
        petName: pc.name,
        element: pc.element,
        stage: pc.stage,
        score7030: Number(rSub.score7030.toFixed(2)),
        retainPct: Number(retainPct.toFixed(2)),
        vsZeroPct: Number(vsZeroGain.toFixed(2)),
        marks: pc.marksGenerated,
        utilityTags: pc.utilityTags,
      });
    }
    subs.sort((a, b) => b.score7030 - a.score7030);
    // Also compute score with this slot left empty
    const emptyIds = [...best.petIds];
    emptyIds[slotIdx] = null;
    const rEmpty = evalTeam(hid, t, emptyIds, 'SSS');
    const soloContributionPct = ((best.score7030 / rEmpty.score7030) - 1) * 100;
    return {
      slotIdx,
      bestPetId: best.petIds[slotIdx],
      bestPetName: best.petNames[slotIdx],
      soloContributionPct: Number(soloContributionPct.toFixed(2)),
      withoutThisSlotScore: Number(rEmpty.score7030.toFixed(2)),
      topSubstitutes: subs.slice(0, 8),
    };
  });

  results[hid] = {
    heroId: hid,
    heroName: t.heroName,
    teammates: t.teammates.map((m) => ({ heroId: m.heroId, heroName: m.heroName })),
    baselineNoPet: {
      score7030: Number(base.score7030.toFixed(2)),
      expNormal: Number(base.expNormal.toFixed(2)),
      expBroken: Number(base.expBroken.toFixed(2)),
      consumedNormal: base.consumedNormal,
    },
    bestCombo: best,
    bestComboDetails: bestFull,
    slotSubstitutes,
    top10Combos: top10,
    singleMainTop10: singleMain.slice(0, 10),
    singleTmTop10: singleTm.slice(0, 10),
  };

  console.log(`\n[${hid} ${t.heroName}] Base=${Math.round(base.score7030)} -> Best(${best.petNames.join(' + ')})=${Math.round(best.score7030)} (+${best.gainPct}%) | S-rank #1=${[...top10].sort((a,b)=>b.score7030_S-a.score7030_S)[0].petNames.join('+')}`);
  console.log(`   marks+=${JSON.stringify(best.extraMarks)} consumed=${JSON.stringify(best.consumedNormal)} | soloContrib=[${slotSubstitutes.map(s=>`${s.bestPetName}:+${s.soloContributionPct}%`).join(', ')}]`);
}

// Extra check: Ruby Team #2 (兰香子+璐璐卡) with Thunder-mark pet unlocking 3-mag!
const teamCandidates = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'data/team_candidates.json'), 'utf8'));
const rubyTeam2 = teamCandidates?.['103002']?.topCandidates?.find((c) => c.teammates?.some((m) => m.heroId === '101014') && c.teammates?.some((m) => m.heroId === '108002'));
let rubyVariantCheck = null;
if (rubyTeam2) {
  // Construct teamObj compatible with evalTeam
  const pseudoRuby2 = {
    ...teamsBest.teams['103002'],
    teammates: rubyTeam2.teammates.map((m) => {
      // fetch armorSlotIds from teams_best or reconstruct
      const existing = Object.values(teamsBest.teams).flatMap((x) => x.teammates).find((x) => x.heroId === m.heroId && x.setId === m.setId);
      const armorSlotIds = existing ? existing.armorSlotIds : data.loadout.equipment.filter((e) => String(e.set?.id) === String(m.setId) && e.rarityLabel === '5星' && e.slot !== 1).slice(0, 4).map((e) => String(e.id));
      return { ...m, armorSlotIds };
    }),
    markClosure: { genPool: rubyTeam2.genPool || { '冰': 2, '暗': 2, '水': 1 } },
  };
  // Evaluate with 2 thunder-mark pets (e.g. 500766 + 500070 + 500168) on 3-mag rotation!
  const testCombos = [
    ['500766', '500070', '500168'], // 火龙 + 电锯螳(+1雷) + 霆羽兽(+1雷, +4%易伤)
    ['500766', '500166', '500168'], // 火龙 + 电音花(+1雷) + 霆羽兽(+1雷)
    ['500766', '500818', '500168'], // 仅1雷解锁3弹匣(R缺1雷)
  ];
  rubyVariantCheck = testCombos.map((ids) => {
    const r = evalTeam('103002', pseudoRuby2, ids, 'SSS');
    return {
      team: '兰香子+璐璐卡(3弹匣+雷宠)',
      petIds: ids,
      petNames: ids.map((x) => catalogById[x].name),
      score7030: Number(r.score7030.toFixed(2)),
      expNormal: Number(r.expNormal.toFixed(2)),
      expBroken: Number(r.expBroken.toFixed(2)),
      consumedNormal: r.consumedNormal,
    };
  });
  console.log('\n=== RUBY ALT TEAM (兰香子+璐璐卡 + 雷印记奇波解锁3弹匣) ===');
  console.log(JSON.stringify(rubyVariantCheck, null, 2));
}

fs.writeFileSync(path.join(WORK_DIR, 'data/pet_candidates.json'), JSON.stringify({
  version: 'stage3-pet-candidates-v1',
  generatedAt: new Date().toISOString(),
  ruleMode: '3217420',
  results,
  rubyAltTeamPetCheck: rubyVariantCheck,
}, null, 2), 'utf8');

console.log('\nSaved pet_buff_catalog.json and pet_candidates.json successfully!');
