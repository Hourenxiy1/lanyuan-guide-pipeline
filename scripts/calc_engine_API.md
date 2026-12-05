# `calc_engine.mjs` API 速查卡

> `scripts/calc_engine.mjs`（3,273L）。**禁通读全文**，改源码按行号 `read_slices`。

## 一、15 导出项

- `L6` `DEFAULT_WIKI_ROOT`：默认 WIKI 根目录（由 `scripts/paths.mjs` 按 `--wiki` / `LANYUAN_WIKI_ROOT` / `wiki.local.json` / `./wiki` 自动解析）
- `L114` `loadWikiData(wikiRoot = DEFAULT_WIKI_ROOT)` → `{loadout,heroCatalog,heroDetails,hqData,soulsById,...}`
- `L180` `getSoulRank(soul, level)` / `L184` `getDefaultRankAndRunesForLevel(heroNumeric, level)` → 突破阶/`{rank,runeSlots}`
- `L192` `calcEquipmentMainStats(eq, picked, heroProfession)` → `[{id,name,total,matched}]`（`picked:{level,quality}`）
- `L257` `calculateBaseStats4874(heroNumeric, loadout, selection)` → `{rows,skills,sets,modules,raw,soul,level,rank}`
- `L612` `buildSkillPresets95178(input, hqData, heroId = '')` / `L1042` `selectNormalStages95178(preset, count, ratioOverrides = {})`
- `L1075` `getHeroSkillPresets(data, heroId, grade = 0, options = {})` → `{bonded,includeNativeSegments,skillLevels}`
- `L2010` `buildCharacterState(data, config = {})` → `{heroId,ruleMode,grade,soul,equipment,teamMembers,customBuffs,effectStacks}`
- `L2347` `calcSinglePartDamage(part, attacker, allBuffs, sourceWhitelist, target)` → `{normal,critical,expected,factors}`
- `L2519` `simulateSequenceF(actions, attacker, baseBuffs, sourceWhitelist, target, enabledSeries, initialMarks = {}, computeImpacts = true, options = {})`
- `L2846` `createStandardEnemy(enemyConfig = {})` → `{level=100,defense=500+5*lv,elementResistance=0,resistance=0}`
- `L3027` `calcCastDamage(state, castConfig, options = {})` → `{expected,baseExpected,overloadExpected,trueExpected,breakValue}`
- `L3103` `calcRotationDamage(data, rotationConfig)` → `{totals,dps,rows,overloadSummary,seriesImpacts,pendingTracks,state}`

## 二、调用链 & `ruleMode`

- **调用链**：`loadWikiData()`→`getHeroSkillPresets(data,heroId,grade)`→`calcRotationDamage(data,{heroId,ruleMode:'3217420',loadoutConfig,actions,teamBuffs,customBuffs,initialMarks})`。
- **`'wiki'` vs `'3217420'`**：`'wiki'`（默认）对齐 `page.js`/`8963`；`'3217420'`（主攻略）开装备技`1001`、行旅4全属`25%`(vs`14%`)、陷阵4超伤`20%`(vs`18%`)、摧锋4全伤`2.5%×6`(vs破韧)、隙间4破架`35%`(vs`30%`)、慈悲4攻`15%`(vs`12%`)，及定弦/变更轨道（L883/1341/1702/1830）。

## 三、6 条实战硬坑

1. **套装认 `eq.set.id`**：按 `eq.set.id`（L147/L360）归属，禁看贴图名。
2. **`damageGroups` 去重**：双 `formIndex` 重复项按 `${formIndex}:${trackGroup}`（L987）去重。
3. **灵子单条屏蔽**：同灵子共用 `series:"soul:<id>"`（L1900）；`disabledSeries` 整张禁用，单条屏蔽置 `effectStacks['soul:<id>:<idx>']=0`（L1899/L2285）。
4. **奇波 `customBuffs`**：必传 `alwaysOn:true`（L2267/L2357）与去重 `group`（L1551）。
5. **`gradeRange` 拦截**：L2535 定弦不匹配置 `blocked:true` 跳过结算，升弦重取预设。
6. **`breakVulnerability` 边界**：L2438/L2469-2476 破架势易伤只乘 `normal`/`true`，**不乘 `overload`**。
