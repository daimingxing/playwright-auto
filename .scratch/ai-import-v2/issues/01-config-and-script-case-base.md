# 01: 模型配置互通与脚本型用例底座

Status: ready-for-agent
Blocked by: none

## 目标

打通多模型配置的配置文件与前端顶部弹窗双向同步，并扩展现有用例模型支持“脚本优先（`mode: 'script'`）”用例，使其以 `case.spec.ts` 为源数据无缝进入运行中心，同时完全兼容存量可视化步骤用例（`mode: 'visual'`）。

## 规格要点

### 一、多模型配置互通

- **共享类型 (`shared/types.ts`)**：
  - 定义 `AiReasoningEffort = 'off' | 'low' | 'medium' | 'high'`。
  - 定义单个模型配置 `AiModelConfig`：`id`、`name`、`provider`、`baseUrl`、`apiKey`、`model`、`reasoningEffort`、`contextWindow`（可选数字，留空表示优先使用模型自带值、否则兜底 `256000`）。
  - 定义整体配置 `AiConfig`：`defaultModelId`、`maxSteps`、`caseTimeoutMs`、`models: AiModelConfig[]`。
  - 定义前端脱敏视图 `AiModelConfigView`（不含明文 `apiKey`，改为 `hasApiKey: boolean` + `apiKeyMasked: string`）与 `AiConfigView`。
- **后端配置读写 (`server/src/lib/app-config.ts`)**：
  - `getAppConfig()` 读取 `ai` 配置段，提供默认值：`defaultModelId: ''`（有模型时自动回退首个模型）、`maxSteps: 40`、`caseTimeoutMs: 180000`、`models: []`（单项默认 `provider: 'openai'`、`baseUrl: ''`、`apiKey: ''`、`reasoningEffort: 'high'`、`contextWindow: undefined`）。
  - 新增 `saveAiConfig(input)`：读取现有 `playwright-auto.config.json`（不存在则基于默认配置创建），仅合并更新 `ai` 段后格式化写回，不覆盖 `server/web/runner/browser/steps` 等其它段。
  - 按 `model.id` 保留原 `apiKey`：更新某模型时若 `apiKey` 为空字符串且未显式要求清空，则保留该 `id` 对应的原密钥。
  - 校验 `models` 内 `id` 唯一；若 `defaultModelId` 不在列表内则自动修正为首个模型 ID（列表为空时为 `''`）。
  - 更新 `playwright-auto.config.json.example` 补充包含 `models` 数组的 `ai` 示例段。
- **后端 API (`server/src/routes/config.ts` 挂载到 `server/src/app.ts`)**：
  - `GET /api/config/ai`：返回脱敏后的 `AiConfigView`。
  - `PUT /api/config/ai`：校验并写入 `playwright-auto.config.json`，返回最新脱敏视图。
- **前端弹窗 (`web/src/App.vue` + `web/src/components/AiConfigDialog.vue` + `web/src/api/config.ts`)**：
  - 在 `App.vue` 顶部标题栏右侧新增设置图标按钮，点击打开模型配置弹窗。
  - 支持多模型新增、切换编辑、删除、设为默认；每个模型表单分为“基础配置”与可折叠“进阶配置”（`reasoningEffort`、`contextWindow`）；提供全局执行上限（`maxSteps`、`caseTimeoutMs`），均标注默认值。

### 二、脚本型用例底座与运行中心接入

- **共享类型 (`shared/types.ts`)**：
  - 新增 `CaseMode = 'visual' | 'script'` 与 `CaseImportSource`（`externalId`、`module?`、`entry`、`precondition?`、`stepsText`、`testData?`、`expected`、`note?`、`batchId?`）。
  - `CaseMeta` 新增可选字段 `mode?: CaseMode`、`source?: CaseImportSource`（存量用例无 `mode` 时默认视为 `'visual'`）。
- **用例存储与脚本读写 (`server/src/lib/case-store.ts`)**：
  - 新增创建/更新 `script` 用例能力：直接写入 `case.json`（`mode: 'script'`、`steps: []`）和 `case.spec.ts`，不调用 `case-generator.ts` 覆盖脚本。
  - 新增 `readCaseScript` / `updateCaseScript` 读写 `case.spec.ts` 源码。
  - `deriveCaseView` 对 `script` 用例跳过 `CaseStep` 基础检查，仅确认脚本存在且非空即可运行。
- **运行中心接入 (`server/src/services/run/runner.ts`)**：
  - `getProjectRunFiles` 允许 `status === 'active'` 且 `mode === 'script'`（且 `case.spec.ts` 存在）的用例直接进入运行中心执行。
- **后端接口 (`server/src/routes/cases.ts`)**：
  - `GET /api/projects/:projectKey/cases/:caseKey/script`：读取 `case.spec.ts` 源码。
  - `PUT /api/projects/:projectKey/cases/:caseKey/script`：更新 `script` 用例源码（含非空校验）。
- **前端展示与源码微调 (`web/src/pages/project-detail/ProjectDetail.vue`、`web/src/pages/case-editor/` 等)**：
  - 项目用例列表中用标签清晰区分“AI 脚本”与“步骤编辑”用例。
  - 点击 `script` 用例进入源码查看/微调视图，展示原始需求信息与 `case.spec.ts` 代码编辑区，支持保存修改和切换启用/停用状态。

## 验收标准

- 手动修改 `playwright-auto.config.json` 与前端弹窗保存双向互通，`GET /api/config/ai` 不泄露明文 `apiKey`，编辑其它字段不清空原密钥，不破坏文件其它段。
- 存量 `visual` 用例的编辑、录制、检查和运行行为完全不受影响。
- `script` 用例（`status: 'active'`）可直接进运行中心执行并生成 HTML 报告，且可在前端查看/修改/保存 `case.spec.ts` 而不被空 `steps` 覆盖。
- 补充前后端单元测试，通过 `npm run typecheck`、`npm run build:web` 和 `npm test`。
- 完成后经 `codex/gpt-6.2-sol` 代码审查并逐条核实修改有效问题。

## Comments
