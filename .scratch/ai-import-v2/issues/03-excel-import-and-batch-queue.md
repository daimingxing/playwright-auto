# 03: Excel 模板、去重解析与后台串行队列接口

Status: ready-for-agent
Blocked by: 02

## 目标

实现新版单表 Excel 模板导出、宽松表头解析与项目内编号去重，并完成导入批次的落盘持久化、后台单发串行调度队列（支持中止与单条重试）及全套后端 REST 接口。

## 规格要点

### 一、单表 Excel 模板、宽松解析与去重

- **Excel 依赖**：选用无原生编译依赖、兼容 Windows 与 ESM 的 Node Excel 读写库（如 `xlsx` / `exceljs`）。
- **模板生成 (`server/src/services/import/excel-template.ts`)**：
  - 生成单表 `.xlsx` 模板，主工作表 `测试用例`，列顺序：`用例编号`、`所属模块`、`用例名称`、`入口页面`、`前置条件`、`测试步骤`、`测试数据`、`预期结果`、`备注`。
  - 附带 1~2 行体现动态数据与语义断言的示例行，以及 `填写说明` 工作表（解析时自动忽略）。
- **宽松解析与校验 (`server/src/services/import/excel-parser.ts`)**：
  - 优先读取 `测试用例` 工作表，否则读取首个非 `填写说明` 工作表。
  - 支持宽松表头别名匹配（去空格、大小写不敏感、兼容常见中文/英文别名）。
  - 跳过全空行；缺少必填列（`用例编号`、`用例名称`、`入口页面`、`测试步骤`、`预期结果`）或文件内部编号重复时，返回精确行号与中文报错。
- **项目内去重 (`server/src/services/import/dedup.ts`)**：
  - 比对目标项目当前非回收站用例中已存在的 `source.externalId`（及规范化 `caseKey`），将结果分为 `runnable` 与 `skipped`（附带已存在 `caseKey`）；删除正式用例后再次导入可重新执行。

### 二、批次持久化、串行队列与 REST 接口

- **持久化存储 (`server/src/lib/ai-import-store.ts`)**：
  - 落盘目录 `data/projects/<projectKey>/ai-imports/<batchId>/`（`batch.json`、`items/<itemId>.json`、`artifacts/<itemId>/`）。
  - 服务启动恢复：自动将上次异常中断遗留的 `running` / `pending` 批次修正为 `cancelled`（附原因“服务重启中断”）。
- **单发串行调度器 (`server/src/services/import/ai-import-queue.ts`)**：
  - 同项目默认单并发串行执行 `pending` 条目（保留 `module` 字段为后续跨模块并行预留扩展点）。
  - 支持中止整个批次（通过 `AbortSignal` 中断当前运行条目，剩余 `pending` 置为 `cancelled`）。
  - 支持对失败/已中止条目发起单条重试（接收可选 `extraHint` 与可选 `modelId`，通过才自动入库）。
- **后端接口 (`server/src/routes/ai-imports.ts` 挂载到 `server/src/app.ts`)**：
  - `GET /api/ai-imports/template`：下载单表 Excel 模板。
  - `POST /api/projects/:projectKey/ai-imports/preview`：上传 Excel 预览解析结果与去重情况。
  - `POST /api/projects/:projectKey/ai-imports`：创建批次并立即启动后台串行队列（参数：`envKey`、`modelId?`、`mode: 'headless' | 'headed'`、上传文件）。
  - `GET /api/projects/:projectKey/ai-imports`：批次列表。
  - `GET /api/projects/:projectKey/ai-imports/:batchId`：批次详情与条目摘要。
  - `GET /api/projects/:projectKey/ai-imports/:batchId/items/:itemId`：单条详情（时间线、归因、截图列表）。
  - `POST /api/projects/:projectKey/ai-imports/:batchId/cancel`：中止批次。
  - `POST /api/projects/:projectKey/ai-imports/:batchId/items/:itemId/retry`：单条重试（支持 `extraHint`、`modelId`）。
  - 受控读取批次截图附件接口（做好路径遍历校验）。

## 验收标准

- 导出的模板可正常打开并重新上传解析；宽松表头、空行跳过、行级报错、同文件重号与项目内去重均准确。
- 批次创建后立即返回，后台串行执行；跳过条目不消耗 AI，通过条目自动入库回填 `caseKey`，失败条目不入库并留存完整诊断信息。
- 中止、单条重试与服务重启恢复均按预期工作。
- 补充解析、去重、队列调度与路由测试，通过 `npm run typecheck` 和 `npm test`。
- 完成后经 `codex/gpt-6.2-sol` 代码审查并逐条核实修改有效问题。

## Comments
