# 02: AI 测试与独立复跑自证引擎（核心引擎 + 真机闸门）

Status: ready-for-agent
Blocked by: 01

## 目标

引入 `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 作为内置 Agent 运行时，搭建双层提示词、受控 Playwright 浏览器探索工具（精简快照 + ref）、`playwright test` 独立复跑自证与自动入库闭环，并在真实 `BETE01` / `BETE03` 环境中通过双模型实测验证与提示词/工具微调。

## 规格要点

### 一、`pi` 接入与双层提示词

- **依赖安装 (`package.json`)**：安装 `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 为正式依赖。
- **模型适配层 (`server/src/services/ai/pi-model.ts`)**：
  - 根据 `getAppConfig().ai` 和可选 `modelId` 选中目标模型（回退 `defaultModelId` → `models[0]`），构造 `pi-ai` 所需的 `Model` 与运行选项，支持常见 provider 及自定义 `baseUrl` 的 OpenAI 兼容接口。
  - `contextWindow` 优先级：该模型显式配置 > 模型元数据自带 > 兜底 `256000`；`reasoningEffort` 默认 `high`，不支持推理参数的模型安全降级忽略。
  - 配置缺失或无效时抛出清晰中文错误。
- **双层提示词 (`server/src/prompts/ai-test-agent.ts` + `server/src/services/ai/project-prompt.ts`)**：
  - 系统提示词明确规定：
    1. 先用浏览器工具亲自完成页面探索与业务验证，禁止盲写脚本；
    2. 生成 `case.spec.ts` 必须使用动态测试数据（唯一性字段加时间戳/随机后缀）与业务语义断言，禁止写死静态字面量或列表总条数；
    3. 必须调用 `save_and_verify_spec` 脱离 AI 独立复跑通过后，才允许调用 `finish_case(passed)`；
    4. 无法通过时客观归因：`app-bug` / `case-or-data` / `agent-blocked`。
  - 项目级提示词加载器读取 `data/projects/<projectKey>/ai-prompt.md`（不存在返回空字符串），不对前端暴露写接口。

### 二、受控浏览器探索工具（精简快照 + ref）

- **浏览器会话 (`server/src/services/ai/browser-session.ts`)**：
  - 复用 `getChromePath()`、`assertVendorBrowser()`、`getProjectAuthPath()`，为单条用例启动独立 `BrowserContext`（自动加载 `storageState.json` 与 `baseURL`，支持 `headless` / `headed`）。
  - 捕获近期 `console.error`、`pageerror` 与 HTTP `>= 400` 请求摘要；`finally` 保证资源释放不泄漏进程。
- **精简快照与 ref (`server/src/services/ai/page-snapshot.ts`)**：
  - 采集精简交互/关键展示元素树，分配短编号 `[eN]`，控制输出体积上限并支持关键词过滤，维护 `ref -> Locator` 映射并在失效时给出清晰重拍提示。
- **Agent 浏览器工具 (`server/src/services/ai/browser-tools.ts`)**：
  - 提供 `browser_goto`、`browser_snapshot`、`browser_click`、`browser_fill`、`browser_select`、`browser_press`、`browser_hover`、`browser_wait`、`browser_screenshot`、`browser_console_errors`（支持 `ref` 操作并允许必要时传入 Playwright locator 兜底）。
  - 每次工具调用产生结构化时间线事件。

### 三、独立复跑自证、单条运行器与自动入库

- **脚本验证器 (`server/src/services/ai/spec-verifier.ts`)**：
  - 对 Agent 产出的 `case.spec.ts` 做基础静态检查，写入临时目录后调用 `runPlaywrightTask(['test', '--config', 'playwright.config.ts', tempSpecPath])`，注入当前 `PLAYWRIGHT_BASE_URL`、`PLAYWRIGHT_STORAGE_STATE`、`PLAYWRIGHT_HEADLESS`、`getVendorEnv()` 脱离 AI 独立复跑。
  - 返回通过状态或清晰截断的报错与失败截图，供 Agent 自修重试。
- **单条运行器 (`server/src/services/ai/case-agent-runner.ts`)**：
  - 组装浏览器工具 + `save_and_verify_spec` + `finish_case`。
  - 强制约束：限制 `maxSteps`、总超时 `caseTimeoutMs`、`save_and_verify_spec` 最大验证次数，支持外部 `AbortSignal` 中止。
  - **服务端硬拦截**：仅当最近一次 `save_and_verify_spec` 验证通过且代码未变更时才接受 `finish_case(passed)`，否则拒绝并要求修正。
  - 通过后自动调用 `01` 的脚本用例存储逻辑入库为 `mode: 'script'`、`status: 'active'`；失败绝不入库，兜底截一张最终页面图并输出归因、中文摘要与完整时间线。

## 验收标准（含真机闸门）

1. **自动化基线**：补充模型解析、提示词拼装、快照/ref 交互与运行器闭环测试（覆盖自修成功、未复跑拦截 `passed`、超时/中止不入库），通过 `npm run typecheck` 和 `npm test`。
2. **真机核心闸门（在进入工单 03 之前必须通过）**：
   - 使用 [docs/ai-verification-sandbox.md](../../docs/ai-verification-sandbox.md) 的真实环境（`BETE03` 5 条 + `BETE01` 2 条），先以强模型 `gpt-6.2-sol` 实测，根据实际表现微调系统提示词、项目级 `ai-prompt.md` 或浏览器工具交互，再以标准模型 `deepseek-flash` 做对照实测；
   - **脚本可重入专项校验（应对 `BETE03` 的 `localStorage` 跨上下文隔离）**：
     - 对每条通过用例的 `case.spec.ts` 进行源码检查，确认使用动态变量（时间戳/随机串）与业务语义断言，无硬编码唯一编号或静态总条数；
     - 在**保留同一份 `localStorage` 上下文**的条件下连续运行生成的脚本 2 遍，确认第 2 遍不撞“工单编号已存在”且断言稳定全绿；
   - `TC-WO-005`（故意失败用例）必须被拦截不入库，且给出准确失败归因与截图。
3. 完成后经 `codex/gpt-6.2-sol` 代码审查并逐条核实修改有效问题。

## Comments
