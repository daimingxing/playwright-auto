# AI 导入 v2 规格说明（脚本优先的自主测试与固化）

## 1. 背景与核心目标

旧版 AI 导入尝试将 AI 生成的结果强行塞入面向手工录制的 13 种固定步骤编辑器（`CaseStep[]`），并编写了大量页面地图与特定 UI 框架（如 Kendo）的硬编码适配，导致链路过重、泛化能力差、难以维护。

新版 AI 导入确立新的核心范式：**AI 亲自测试 → 跑通后固化为标准 E2E 脚本 → 独立复跑自证 → 零成本回归**。

- **输入**：测试人员上传结构化单表 Excel 测试用例，选择目标环境（自动复用项目登录态）与浏览器模式后即可离开。
- **执行**：后台按队列调用 AI Agent（基于 `@earendil-works/pi-agent-core` + `@earendil-works/pi-ai`），使用受控的 Playwright 浏览器工具在真实企业后台中自主探索、操作并验证业务预期。
- **固化与自证**：AI 测通后生成标准 `case.spec.ts`（动态数据 + 业务语义断言，避免写死静态脏数据），系统立即调用 `playwright test` 脱离 AI 独立复跑验证。**仅当独立复跑通过时，自动入库为项目正式用例**，后续在现有“运行中心”直接回归。
- **失败诊断**：跑不通或复跑不通过时不入库，保留执行时间线、关键截图与 AI 失败归因，供测试人员回来后快速区分“被测系统缺陷”、“用例/数据问题”还是“AI 操作受阻”。

## 2. 非目标（本阶段不做）

- 不再将 AI 产出的用例转换成旧版可视化步骤编辑器（`CaseStep[]`）；旧步骤编辑器保留用于手工录制与微调，两者解耦。
- 不为特定企业后台 UI 框架（如 Kendo、AntD、Element）编写硬编码 DOM 适配器；统一通过项目级提示词文件注入避坑经验。
- 本阶段不做跨模块并发调度（默认单发串行），仅在数据结构中保留“所属模块”字段供后续扩展。
- 本阶段不做面向测试人员的前端项目级提示词编辑界面（防提示词注入）。
- 本阶段不改造轻量化浏览器内核的分发与打包流程（继续复用现有 `getChromePath()` / `getVendorEnv()`）。

---

## 3. 核心设计

### 3.1 模型配置（多模型数组，配置文件与前端弹窗互通）

- **存储位置**：`playwright-auto.config.json` 新增 `ai` 配置段，支持配置多个模型（`models` 数组）并指定默认模型（`defaultModelId`），方便在测试不同页面或对比模型效果时直接切换。
- **配置结构**：
  - **顶层执行与默认设置**：
    - `defaultModelId`：默认使用的模型配置 ID（未指定时回退到 `models[0]`）。
    - `maxSteps`：单条用例最大 Agent 工具轮次，默认 `40`，防止死循环消耗 token。
    - `caseTimeoutMs`：单条用例总超时（毫秒），默认 `180000`（3 分钟）。
  - **模型列表 `models: AiModelConfig[]`**（每项字段）：

| 字段 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `id` | 必填 | 自动生成 | 模型配置唯一标识（用于默认选择与批次关联） |
| `name` | 必填 | 同 `model` | 面向用户的展示名称（如“Claude Sonnet 4”“内网 Qwen”） |
| `provider` | 必填 | `'openai'` | 模型提供方（支持 `pi-ai` 常见 provider 及 OpenAI 兼容协议） |
| `baseUrl` | 可选 | `''` | 自定义接口地址（使用代理或 OpenAI 兼容端点时填写） |
| `apiKey` | 必填 | `''` | API 密钥；读取接口返回脱敏状态（`hasApiKey` + 掩码），更新该模型时留空则保留原密钥 |
| `model` | 必填 | `''` | 模型 ID |
| `reasoningEffort` | 进阶 | `'high'` | 推理强度：`off` / `low` / `medium` / `high`；目标模型不支持推理参数时由适配层安全忽略 |
| `contextWindow` | 进阶 | 模型自带优先，兜底 `256000` | 上下文窗口长度；模型元数据未提供或用户显式覆盖时生效 |

- **前后端互通**：
  - 后端提供 `GET /api/config/ai`（返回完整脱敏 `AiConfigView`，含所有模型列表与默认模型 ID）与 `PUT /api/config/ai`（合并写回 `playwright-auto.config.json`，不丢失文件内其它配置段）。
  - 前端在 `web/src/App.vue` 顶部标题栏右侧新增设置图标，点击弹出模型配置弹窗：支持新增、编辑、删除模型配置、设为默认模型，以及调整全局执行上限（`maxSteps`、`caseTimeoutMs`）；每个模型的进阶项（`reasoningEffort`、`contextWindow`）折叠展示并标注默认值。
  - 发起 AI 批量导入时，可从已配置的模型列表中选择本次批次使用的模型（默认选中 `defaultModelId`）。

### 3.2 提示词分层（不对测试人员开放）

- **系统提示词**（`server/src/prompts/ai-test-agent.ts`）：
  - 指导 Agent 先通过浏览器工具真实完成测试验证，再编写干净的 Playwright `case.spec.ts`；
  - 强制动态数据与可重入断言规范：
    - 凡涉及新增或唯一性字段（名称、编码、单号等），必须在脚本内动态生成（如时间戳/随机后缀），禁止把探索时用过的字面量写死；
    - 断言必须基于脚本内动态变量或业务状态语义（如列表中出现本次新建记录、提示保存成功、记录数相对变化），禁止写死历史总条数或依赖人工清库；
    - 优先使用语义定位器（role / label / placeholder / 文本锚点），避免脆弱的动态 ID；
  - 明确失败归因分类标准（`app-bug` 疑似系统缺陷 / `case-or-data` 用例或数据问题 / `agent-blocked` AI 操作受阻）。
- **项目级提示词**（`data/projects/<projectKey>/ai-prompt.md`）：
  - 仅由开发者/维护者在本地文件维护，不提供前端编辑入口；
  - 文件不存在时视为空，存在时自动拼接到系统提示词之后注入给 Agent。

### 3.3 脚本优先的用例模型（`CaseMeta` 扩展）

- `CaseMeta` 新增可选字段：
  - `mode?: 'visual' | 'script'`（缺省视为 `'visual'`，向下兼容存量用例）。
  - `source?: CaseImportSource`（记录来源 Excel 信息：`externalId` 用例编号、`module` 所属模块、`entry` 入口页面、`precondition` 前置条件、`stepsText` 测试步骤、`testData` 测试数据、`expected` 预期结果、`note` 备注、`batchId` 来源批次）。
- 行为差异：
  - `visual` 用例：保持原有逻辑不变（编辑 `steps` → 静态基础检查 → 生成 `case.spec.ts` → 可选实测检查 → 启用运行）。
  - `script` 用例：
    - 以 `data/projects/<projectKey>/cases/<caseKey>/case.spec.ts` 为源数据，不从 `steps` 重新覆盖；
    - 跳过旧版 `CaseStep` 基础检查，校验 `case.spec.ts` 非空即可视为可运行，AI 自证通过入库后直接置为 `active`，立即可进入运行中心；
    - 前端提供脚本用例详情/源码查看与直接微调能力（含原始需求描述展示），以及一键保存源码。

### 3.4 AI 执行引擎与受控工具

基于 `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 内嵌实现，单条用例执行上下文隔离：

1. **浏览器环境准备**：
   - 复用现有 `getChromePath()` 启动浏览器，按本次批次配置决定 `headless` / `headed`；
   - 新建独立 `BrowserContext`，自动加载该项目所选环境的 `storageState.json`（若存在）并配置 `baseURL`。
2. **三组受控工具**：
   - **浏览器探索工具**（精简无障碍树快照 + 元素 `ref` 编号模型，避免巨型 DOM 撑爆上下文）：
     - `browser_goto`：跳转相对路径或完整 URL
     - `browser_snapshot`：获取当前页面 URL、标题与带 `[eN]` 编号的精简交互元素快照（限制最大节点数/长度，支持按区域/关键词过滤）
     - `browser_click` / `browser_fill` / `browser_select` / `browser_press` / `browser_hover`
     - `browser_wait`：等待文本出现、元素可见或短暂稳定
     - `browser_screenshot`：截取当前视口保存为批次附件（同时供多模态模型查看或供诊断报告展示）
     - `browser_console_errors`：获取近期控制台错误与失败网络请求摘要
   - **脚本沉淀与自证工具**：
     - `save_and_verify_spec`：接收完整 `case.spec.ts` 源码，写入本条任务临时目录，调用现有 Playwright runner（`playwright test --config playwright.config.ts`）以当前 `baseUrl` 和 `storageState` **脱离 AI 独立复跑**，返回通过状态或失败输出与截图路径。
     - 独立复跑天然充当“第 2 遍执行”，若脚本写死静态数据导致重名/断言失败，复跑会立即暴露问题，Agent 可根据报错自行修正并重试（受 `maxSteps` 与最大验证重试次数约束）。
   - **结果提交工具**：
     - `finish_case`：显式汇报最终结果（`passed` 或 `failed`）、失败归因分类（`app-bug` / `case-or-data` / `agent-blocked`）与面向测试人员的中文结论摘要。
     - 服务端强制校验：只有 `save_and_verify_spec` 最近一次独立复跑通过后，才允许 `passed` 生效；否则即使模型声称通过也会拦截并要求修正。

### 3.5 Excel 模板、去重与批量串行队列

- **单表 Excel 模板**（提供下载接口，工作表名默认 `测试用例`，兼容读取首个非说明工作表）：

| 列名 | 必填 | 宽松表头别名示例 |
| --- | --- | --- |
| 用例编号 | 是 | 编号、Case ID、ID |
| 所属模块 | 否 | 模块、功能模块 |
| 用例名称 | 是 | 标题、名称、Case Name |
| 入口页面 | 是 | 页面地址、目标页面、URL、入口 |
| 前置条件 | 否 | 前置、Precondition |
| 测试步骤 | 是 | 操作步骤、步骤、Steps |
| 测试数据 | 否 | 数据、输入数据 |
| 预期结果 | 是 | 期望结果、预期、Expected |
| 备注 | 否 | 说明、注意事项 |

- **项目内去重规则**：
  - 导入解析时，比对目标项目当前非回收站用例中已存在的 `source.externalId`（或相同规范化 `caseKey`）；
  - 已存在的条目直接标为 `skipped`（原因：已存在正式用例），不进入 AI 执行队列；
  - 若测试人员想重新用 AI 跑某条用例，删除该正式用例（移入回收站或彻底删除）后再次导入即可。
- **批量执行与报告**：
  - 数据落盘在 `data/projects/<projectKey>/ai-imports/<batchId>/`（批次元数据、每条任务状态、执行时间线日志、截图与临时验证产物）。
  - 后台单发串行调度器：同一项目一次执行一条用例，支持随时中止剩余队列；服务异常重启后，将未完成的 `running` / `pending` 条目标记为中断/可重试状态，避免卡死。
  - **自动入库**：单条用例 AI 测通且 `playwright test` 独立复跑通过后，立即写入项目正式用例目录（`mode: 'script'`，`status: 'active'`），并在批次中记录关联 `caseKey`。
  - **失败处理**：不入库；批次详情页展示每条用例的执行时间线、关键截图、失败归因与中文摘要；支持对失败条目附带一句“补充说明”发起单条重试。

---

## 4. 验收标准与验证策略

- **长期复用的真实测试环境与标准验证用例集**：见 [docs/ai-verification-sandbox.md](../../docs/ai-verification-sandbox.md)（包含 `BETE01` 复杂组件页与 `BETE03` 设备检维修工单 CRUD 页，以及对应的 7 条正向/负向标准用例）；本地敏感凭证（账号与双模型 API Key）独立存档于被 `.gitignore` 忽略的 `docs/ai-verification-sandbox.local.md`。

### 4.1 核心验收条件

1. 可在顶部标题栏右侧弹窗配置多个模型（含进阶默认值与默认模型切换），保存后同步写入 `playwright-auto.config.json`，刷新页面与重启服务后配置一致。
2. 上传新版单表 Excel，能正确解析各列并按项目内用例编号自动跳过已存在用例；可选择环境、模型与 `headless` / `headed` 模式启动后台串行批次。
3. AI 能加载项目登录态与 `data/projects/<projectKey>/ai-prompt.md`，在 `BETE01` 与 `BETE03` 真实页面上自主完成测试，生成采用动态数据与业务语义断言的 `case.spec.ts`，并经 `playwright test` 独立复跑通过后自动入库为 `active` 的 `script` 用例。
4. **脚本可重入专项校验（针对 `BETE03` 的 `localStorage` 跨上下文隔离）**：
   - 检查生成的 `case.spec.ts` 源码，确认唯一性字段使用动态变量（时间戳/随机串）且断言绑定动态变量或业务语义，无硬编码历史数据或总条数；
   - 在保留同一份 `localStorage` 上下文的条件下连续执行生成的脚本 2 遍，确认第 2 遍不因重名冲突失败；
   - 入库的 `script` 用例在现有“运行中心”脱离 AI 连续跑 2~3 遍稳定通过。
5. AI 未跑通或复跑失败的用例（含故意失败用例 `TC-WO-005`）不会入库，批次报告中可见失败归因、执行时间线和截图，并支持附带补充说明单条重试或中止队列。

### 4.2 实测调优与代码审查流程

- **两轮真机实测与按需微调**：
  1. **核心引擎闸门（工单 02 完成后）**：在铺批量 UI 前，先用双模型（强模型 `gpt-6.2-sol` 与标准对比模型 `deepseek-flash`）在 `BETE01` / `BETE03` 上实测全部 7 条标准用例；根据真实运行表现，针对性微调系统提示词、项目级 `ai-prompt.md` 或浏览器工具细节，直到通过率与脚本质量达标。
  2. **端到端验收（工单 04 完成后）**：按测试人员真实视角完整走通模型配置、模板下载、Excel 上传预览、批量导入、报告分诊、去重重导、单条重试与中止。
- **跨模型代码审查**：每个工单实现完成后，委派 `codex/gpt-6.2-sol` 进行独立代码审查；主 Agent 必须对照真实代码逐条核实审查意见，只采纳确实存在的问题，过滤掉过度防御或脱离当前上下文的误报。

---

## 5. 任务拆分索引（4 工单）

任务票位于 `.scratch/ai-import-v2/issues/`：

1. `01-config-and-script-case-base.md` — 模型配置互通与脚本型用例底座
2. `02-ai-test-engine-and-verification.md` — AI 测试与独立复跑自证引擎（含 `BETE01` / `BETE03` 真机闸门与提示词微调）
3. `03-excel-import-and-batch-queue.md` — Excel 模板、去重解析与后台串行队列接口
4. `04-ai-import-ui-and-report.md` — 前端 AI 导入页面与批次诊断报告页（含端到端真机验收）
