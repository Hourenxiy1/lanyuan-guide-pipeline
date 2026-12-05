# 《蓝色星原：旅谣》攻略数据工程 · 工作守则与流水线工具包

这是一个配合离线 WIKI 使用的《蓝色星原：旅谣》攻略计算、校验与多窗口协作工程模板，包含：

- **全套工作守则**（既可给协作者阅读，也可直接放进工作区给 AI 当项目守则）
- **16 个跨电脑便携 Node.js 零依赖脚本**（数据清洗、无头伤害计算引擎、4 阶段最优解穷举/校验、玩家可读版词法门禁）
- **1.0.0.30（`3217420`）核心基准配置**（23 人初版连招、7 队锁定配队、二优连招、21 槽位奇波配置）
- **纯离线交互式五窗流水线流程图**（浏览器直接打开即可点看各阶段、子代理分工与门禁）

> **说明**：本仓库**不包含**游戏离线 WIKI 静态站本体与成品攻略文档；你需要自带本机离线 WIKI 文件夹。

---

## 一、1 分钟快速上手（以 Windows PowerShell 为例）

前置依赖：**Node.js 20+**（原生运行 `.mjs`，无需 `npm install`）。

```powershell
# 1. 克隆仓库
git clone https://github.com/Hourenxiy1/lanyuan-guide-pipeline.git
cd lanyuan-guide-pipeline

# 2. 指定你电脑上的离线 WIKI 目录（方式 A：写本地配置文件，已加入 .gitignore 不会上传）
Copy-Item wiki.local.example.json wiki.local.json
# 用记事本打开 wiki.local.json，把 wikiRoot 改成你的离线 WIKI 路径（支持双层嵌套自动识别）

# （或方式 B：临时通过环境变量指定，也支持直接在命令后传 --wiki "<路径>"）
# $env:LANYUAN_WIKI_ROOT = "D:\你的目录\蓝色星原公测WIKI"

# 3. 跑通计算引擎与离线 WIKI 对账验算（输出报告到 output/_engine_verification.md）
node scripts/verify_engine.mjs
```

看到全量断言通过且误差 `< 0.01%`（1.0.0.30 基线为 `0.00000000%`），就说明你本机的环境与离线 WIKI 已经完全对接成功。

---

## 二、仓库目录一览

```text
lanyuan-guide-pipeline/
├── README.md                                  # 本首页：1 分钟上手与目录导航
├── LICENSE                                    # MIT 协议
├── wiki.local.example.json                    # 本地离线 WIKI 路径配置模板（复制为 wiki.local.json 使用）
├── docs/
│   ├── 蓝色星原攻略工作守则与流水线指南.md      # 核心工作守则（计算口径 / 五窗分工 / 红线门禁 / 更新手册）
│   └── lanyuan-pipeline.html                  # 纯离线交互流程图（直接双击用浏览器打开）
├── scripts/
│   ├── paths.mjs                              # 统一便携路径解析（--wiki > LANYUAN_WIKI_ROOT > wiki.local.json > ./wiki）
│   ├── calc_engine.mjs                        # 无头伤害计算核心引擎（内置 ruleMode: "3217420" 与 "wiki"）
│   ├── calc_engine_API.md                     # 引擎 15 个导出函数速查卡 + 6 条实战硬坑（改源码必先看此卡）
│   ├── export_clean_data.mjs                  # 从离线 WIKI 导出精简角色/装备/灵子/奇波数据
│   ├── verify_engine.mjs                      # 引擎与网页前端计算器对账脚本
│   ├── merge_v1.mjs                           # 合并全 23 人初版连招
│   ├── batch_equip_opt.mjs                    # 11 人装备最优解穷举（4 件套 vs 2+2 口径 A）
│   ├── batch_team_opt.mjs                     # 7 主 C 3 人闭环配队与 4★ 6 弦对照枚举
│   ├── verify_stage2.mjs                      # 阶段 2 数据与文档校验
│   ├── batch_pet_opt.mjs                      # 97 只终局奇波 Buff 量化与筛选
│   ├── batch_rot_v2_opt.mjs                   # 进队后连招二次优化回测
│   ├── merge_stage3.mjs                       # 合并连招二优与 21 槽位奇波榜单
│   ├── verify_stage3.mjs                      # 阶段 3 数据与文档校验
│   ├── batch_grade_opt.mjs                    # 7 主 C 定弦 0→6（49 档）逐级精算
│   ├── build_compendium.mjs                   # 合编全套工程总集
│   ├── verify_stage4.mjs                      # 全链路端到端总校验（串联 stage2/3/4）
│   └── lint_player_doc.mjs                    # 玩家可读版词法门禁（拦截源码残留/内部 ID/错词/多余反引号）
└── data/                                      # 1.0.0.30（3217420）4 份核心基准配置 JSON
    ├── rotations_v1.json                      # 全 23 名角色 49 套初版结构化技能轴
    ├── teams_best.json                        # 7 队锁定阵容（21 槽位装备/灵子配置）
    ├── rotations_v2.json                      # 7 名主 C 进队二优定稿轴与 3+3 合轴时间线
    └── pets_best.json                         # 7 队 21 槽位终局奇波定稿与增益参数
```

---

## 三、推荐阅读与使用顺序

1. **先用浏览器双击打开** [`docs/lanyuan-pipeline.html`](docs/lanyuan-pipeline.html)：1 分钟看懂“五窗接力、并发子代理、三道门禁、双轨交付”的全局流水线结构。
2. **通读或喂给 AI** [`docs/蓝色星原攻略工作守则与流水线指南.md`](docs/蓝色星原攻略工作守则与流水线指南.md)：里面锁定了全套计算口径、5 窗拆分边界、6 字段子代理派单模板、玩家版改写红线和大版本重跑命令。
3. **需要二开脚本时**先读 [`scripts/calc_engine_API.md`](scripts/calc_engine_API.md)：按行号精准查签名与 6 条引擎硬坑，避免让 AI 每次都把 3,200 多行的计算引擎全文读进上下文。
4. **交付玩家可读文档前**务必跑一次门禁：
   ```powershell
   node scripts/lint_player_doc.mjs <你的玩家版Markdown路径>
   ```

---

## 四、协议与致谢

- 本仓库代码与文档模板采用 [MIT License](LICENSE) 开源，仅供个人研究、数据验算与攻略协作参考。
- [`docs/lanyuan-pipeline.html`](docs/lanyuan-pipeline.html) 使用开源工具 [Archify](https://github.com/tt-a1i/archify) 生成，页面内已保留其 Apache-2.0 软件声明。
