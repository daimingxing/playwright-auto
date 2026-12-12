<div align="center">

# Playwright Auto — AI 驱动的本地 Web 自动化测试平台

**AI 探索生成 · 脱离 AI 独立复跑自证 · 回归执行零 Token**

[![Version](https://img.shields.io/badge/version-v0.1.0-blue.svg)](https://github.com/daimingxing/playwright-auto)
[![Playwright](https://img.shields.io/badge/Playwright-1.60.0-2EAD33.svg?logo=playwright&logoColor=white)](https://playwright.dev/)
[![Vue 3](https://img.shields.io/badge/Vue-3.5-4FC08D.svg?logo=vue.js&logoColor=white)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933.svg?logo=node.js&logoColor=white)](https://nodejs.org/)
[![AI Agent](https://img.shields.io/badge/AI%20Agent-OpenAI%20Compatible-8A2BE2.svg)](#-ai-驱动用例生成)
[![Windows Portable](https://img.shields.io/badge/Package-Windows%20Portable-0078D6.svg?logo=windows&logoColor=white)](#-打包与分发windows-绿色免安装版)

</div>

---

`Playwright Auto` 是一个面向测试团队的本地 Web E2E 自动化测试平台。它结合了 **可视化用例编辑 / 浏览器录制** 与 **AI Agent 自主探索生成** 两种能力：测试人员既可以像传统工具一样录制和编排步骤，也可以直接输入自然语言或上传 Excel 测试用例，由 AI 在真实浏览器中探索验证并沉淀出标准 Playwright TypeScript 脚本。

> **核心设计原则**：AI 只在“用例编写与导入阶段”发挥作用；每一条 AI 生成的脚本都必须经过**脱离 AI 的独立 `playwright test` 复跑验证**才能入库；入库后的日常回归测试**完全脱离大模型、零 Token 消耗、100% 确定性执行**。

## ✨ 核心亮点

- **三轨用例生产**：支持 **Excel 批量 AI 导入**、**自然语言单条 AI 生成**、以及 **可视化步骤编辑 / Playwright Codegen 录制**。
- **服务端硬门禁，绝不造假通过**：AI 探索通过后必须自动调用独立 `playwright test` 复跑自证；复跑失败自动携带截图与报错日志最多自愈重试 3 次，仍不通过绝不入库脏脚本。
- **清晰失败归因与单条闭环重试**：导入/生成失败自动区分 **疑似系统缺陷（`app-bug`）**、**用例或数据问题（`case-or-data`）** 与 **AI 操作受阻（`agent-blocked`）**，保留完整时间线与现场截图；支持补充提示词、切换模型、勾选**有头浏览器**单条重试。
- **多 UI 框架运行时自适应**：探索页面时自动识别 DOM 指纹并按需挂载框架适配策略（如 Element Plus、Ant Design、Kendo UI / `@xr/ui` 等），同时支持项目级 `ai-prompt.md` 业务约定。
- **动态数据与语义断言**：强制要求 AI 对新增/唯一性字段生成动态随机后缀，并基于业务语义做断言，避免硬编码数据导致二次回归冲突。
- **离线浏览器与 Windows 绿色免安装包**：内置离线 Playwright 浏览器校验，支持一键打包为 Windows 便携版压缩包，目标机器无需安装 Node.js 或 Chrome，解压双击即可运行。

## 🔄 核心工作流

```mermaid
flowchart LR
  A["项目管理与多环境配置"] --> B["手工登录保存登录态 (storageState)"]
  B --> C1["Excel 批量 AI 导入"]
  B --> C2["自然语言单条 AI 生成"]
  B --> C3["可视化步骤编辑 / Codegen 录制"]

  C1 --> D["AI 真实浏览器探索验证"]
  C2 --> D
  D --> E{"脱离 AI 独立复跑<br/>playwright test"}
  E -- "通过" --> F["自动入库正式脚本 (case.spec.ts)"]
  E -- "失败（最多自修 3 次）" --> G["诊断报告：时间线 + 截图 + 归因<br/>支持补提示词 / 有头浏览器单条重试"]

  C3 --> F
  F --> H["运行中心并发回归（零 Token）"]
  H --> I["HTML 报告查看与导出"]
```

## 🛠️ 技术栈

| 层级 | 技术选型 |
| --- | --- |
| 前端 | Vue 3、Vue Router、Element Plus、Vite、TypeScript |
| 后端 | Node.js (ESM)、Express、Zod、Multer、ExcelJS |
| 自动化与执行 | Playwright (`@playwright/test@1.60.0`)、离线 Chromium |
| AI 引擎 | `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`（兼容 OpenAI 接口的任意大模型） |
| 质量保障 | Vitest、Supertest、Playwright Test |
| 数据存储 | 本地文件系统（JSON + TypeScript Spec，零数据库依赖） |

## 🚀 快速开始

### 1. 准备离线浏览器依赖

项目使用离线 Playwright 浏览器依赖，锁定 `@playwright/test` 版本为 `1.60.0`。请先将 Windows 离线依赖放置到 `vendor/playwright`：

```text
vendor/
  playwright/
    chrome-win64/
      chrome.exe
    chrome-headless-shell-win64/
      chrome-headless-shell.exe
    ffmpeg-win64/
      ffmpeg-win64.exe
    winldd-win64/
      PrintDeps.exe
```

对应下载地址：

```text
https://cdn.playwright.dev/builds/cft/148.0.7778.96/win64/chrome-win64.zip
https://cdn.playwright.dev/builds/cft/148.0.7778.96/win64/chrome-headless-shell-win64.zip
https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-win64.zip
https://cdn.playwright.dev/dbazure/download/playwright/builds/winldd/1007/winldd-win64.zip
```

### 2. 安装依赖与初始化配置

```bash
npm install
```

> 安装钩子仅检查离线依赖是否存在，不会联网下载浏览器、FFmpeg 或 Windows 依赖检查工具。

首次运行前，复制配置模板并按需修改（`playwright-auto.config.json` 已被 `.gitignore` 忽略，避免 API Key 误提交）：

```bash
cp playwright-auto.config.json.example playwright-auto.config.json
```

### 3. 启动开发服务

```bash
npm run dev
```

`npm run dev` 会先启动后端服务并等待健康检查通过，再启动前端开发服务：

- 前端页面：`http://localhost:5177`
- 本地服务：`http://localhost:3001`
- 健康检查：`http://localhost:3001/health`

## 🤖 AI 驱动用例生成

### 方式一：自然语言单条快速生成
1. 在顶部标题栏右侧点击 **「模型配置」**，配置至少一个兼容 OpenAI 协议的模型与 API Key 并设为默认。
   - 保存前可点 **「测试连接」**。当前模型只会收到「请仅回复“你好”。」，返回非空文本即通过。测试可能消耗少量额度，不执行导入，也无法验证导入效果。测试失败仍可保存。
   - 密钥留空时沿用已保存的密钥。更换提供方或接口地址后，测试前请重新输入密钥。
2. 进入项目详情页，确保目标环境已保存登录态（若被测系统需要登录）。
3. 鼠标悬停在 **「新建用例」** 上，选择 **「AI 自然语言生成」**，填写用例名称、入口页面、测试步骤与预期结果（可选勾选**有头浏览器**实时观察）。
4. 提交后自动跳转至实时诊断详情页，独立复跑通过即自动入库为正式脚本用例。

### 方式二：Excel 批量 AI 导入
1. 在项目详情页点击 **「AI 批量导入」**，下载单表 Excel 模板并按业务语言填写测试用例。
2. 上传 Excel 后实时预览解析结果与项目内已有编号的去重跳过情况。
3. 选择运行环境、执行模型与浏览器模式（默认后台无头运行），启动串行队列执行。
4. 通过的用例自动入库为启用状态的脚本型用例；失败条目保留操作时间线、现场截图与三类归因，支持附带补充说明并勾选有头浏览器单条重试或随时中止队列。

> **项目级业务指引**：维护者可在 `data/projects/<projectKey>/ai-prompt.md` 放置项目专属的 UI 避坑说明与业务约定（不向前端暴露编辑入口），AI 执行该项目任务时会自动加载。

## 界面外观

点击顶部「外观」可在「智造」工业风、「山墨」版画风、「曜石」矿物风、「月境」黑白月面风、「引力」黑金光弧风、「岩构」几何风和「复古」终端风之间切换。引力首页的吸积盘光纹会流动，复古首页逐行播放模拟终端日志，块状光标闪烁。开启系统减少动态效果后，光纹与日志静止、光标常亮。首次使用默认智造，原星轨偏好自动迁移至月境。切换立即生效，当前页面、筛选和编辑内容会保留。偏好保存在当前浏览器，同一站点已打开的标签页会同步更新。浏览器限制本地存储时，选择只在当前页面有效。

## 📋 完整功能清单

- **项目管理**：创建与维护多项目及多套环境地址（开发 / 测试 / 预发等）。项目图标由项目标识自动生成，列表顺序变化不会改变图标。不同项目可能使用相同图案和配色，请以项目标识为准。
- **用例管理**：支持可视化步骤型用例与 AI 生成脚本型用例，提供草稿（`draft`）、待启用（`ready`）、启用（`active`）三态管理、回收站恢复与单条导出。
- **基础检查与定位器构建器**：自动检查步骤完整性、等待时间范围与定位质量（规则见 [docs/case-review-rules.md](docs/case-review-rules.md)）；内置全量 Role / 文本 / 标签 / 占位符 / 过滤组合定位器构建器（能力清单见 [docs/locator-builder-development.md](docs/locator-builder-development.md)）。
- **步骤编辑与录制导入**：支持跳转、点击、右键、双击、悬停、输入、选择、等待与断言步骤，支持批量编排；支持通过 Playwright Codegen 录制操作并精准插入到当前步骤后方。
- **登录态管理**：按项目与环境独立维护 `storageState`，AI 导入、实测检查与批量回归自动复用。
- **运行中心**：按项目筛选启用用例并发执行，支持无头与可视调试模式、实时状态查看及 HTML 测试报告查看与导出。

## ⚙️ 本地配置

项目根目录的 `playwright-auto.config.json` 用于控制服务端口、并发数、超时及 AI 模型配置：

```json
{
  "server": {
    "port": 3001,
    "dataRoot": "data",
    "corsOrigins": [
      "http://localhost:5177",
      "http://127.0.0.1:5177"
    ]
  },
  "web": {
    "origin": "http://localhost:5177",
    "apiBase": ""
  },
  "runner": {
    "headlessWorkers": 8,
    "headedWorkers": 1,
    "maxWorkers": 20
  },
  "browser": {
    "openTimeoutMs": 30000
  },
  "steps": {
    "timeouts": {
      "navigation": 20000,
      "action": 2000,
      "wait": 1000
    }
  }
}
```

- `server.port` / `server.dataRoot` / `server.corsOrigins`：后端服务端口、本地数据根目录与允许的 CORS 来源列表。
- `web.origin` / `web.apiBase`：前端来源（自动加入 CORS 白名单）与 API 基础地址（留空默认通过 `/api` 代理）。
- `runner.*`：无头并发数、有头调试并发数及运行中心最大并发上限。
- `browser.openTimeoutMs`：平台打开业务 URL 的等待上限（用于手工登录初始打开页面）。
- `steps.timeouts.*`：步骤级默认超时（导航、交互操作、等待）。
- `ai`：AI 配置段（含 `defaultModelId`、`maxSteps`、`caseTimeoutMs` 与多模型数组 `models`），可直接编辑配置文件或通过页面右上角 **「模型配置」** 弹窗实时同步维护。

同名环境变量可临时覆盖配置：`PORT`、`DATA_ROOT`、`VITE_API_BASE`、`PLAYWRIGHT_AUTO_CORS_ORIGINS`（英文逗号分隔）、`PLAYWRIGHT_AUTO_HEADLESS_WORKERS`、`PLAYWRIGHT_AUTO_HEADED_WORKERS`、`PLAYWRIGHT_AUTO_MAX_WORKERS`。

## 📦 打包与分发（Windows 绿色免安装版）

平台支持一键打包为 Windows 绿色免安装压缩包，内置便携版 Node.js 运行时、编译后的单端口前后端产物与离线 Chromium（默认端口 `3080`）：

- **纯净分发包**（默认，不含本地 `data/` 与 API Key）：
  ```bash
  npm run package:win
  ```
  产物：`release/playwright-auto-win-x64.zip`
- **演示专用包**（附带当前本地 `data/` 项目数据与 `playwright-auto.config.json` 配置，解压即演示）：
  ```bash
  npm run package:win:demo
  ```
  产物：`release/playwright-auto-demo-win-x64.zip`
- 自定义默认端口：`node scripts/package-win.mjs --port 3090`（可与 `--with-demo-data` 组合）。
- 使用方式：解压后双击 `启动测试平台.bat` 自动启动后台服务并打开 `http://localhost:3080`；使用完毕双击 `停止测试平台.bat` 关闭。

## 📂 数据与目录结构

### 本地数据目录

```text
data/
  projects/
    <projectKey>/
      project.json           # 项目与多环境配置
      ai-prompt.md           # 可选：项目级 AI 业务与 UI 补充指引
      cases/<caseKey>/
        case.json            # 用例元数据、状态、基础检查结果与步骤定义
        case.spec.ts         # 标准 Playwright TypeScript 测试脚本
      trash/                 # 用例回收站
      runs/                  # 历史运行记录与 HTML 报告
      auth/                  # 按环境保存的 storageState 登录态
      ai-imports/            # AI 导入/生成批次记录、截图与诊断报告
```

### 源码目录说明

- `web/src/pages`：前端页面目录（按业务页面组织）
- `web/src/components`：前端通用及业务弹窗组件
- `web/src/api`：前端 API 请求封装
- `server/src/routes`：后端 Express HTTP 路由
- `server/src/services`：AI 测试引擎、UI 框架适配、运行、录制、导出与登录态服务
- `server/src/lib`：文件存储、路径校验、配置与 Schema
- `shared/`：前后端共享类型、基础检查规则与 URL 工具
- `tests/`：单元测试、接口测试与冒烟测试
- `docs/`：项目架构汇报（[docs/system-overview-report.md](docs/system-overview-report.md)）、规则清单与代码定位地图

## 🔒 安全边界

- 本地 API 默认仅允许配置中的前端来源访问，未配置来源返回 `403`。
- 所有项目、用例、运行报告与附件路径参数在访问文件系统前均执行严格边界校验，防止目录穿越。
- Playwright 运行、独立复跑验证与实测检查均由当前 Node 进程直接拉起本地 Playwright CLI，不经过 shell 包装。
- API 错误按语义返回标准状态码：`400` 参数错误、`403` 来源拒绝、`404` 资源不存在、`409` 标识冲突、`500` 未预期错误。

## ⌨️ 常用命令

```bash
npm run dev               # 启动前后端开发服务
npm run typecheck         # TypeScript 全量类型检查（npm run lint 等同此命令）
npm run test              # 运行 Vitest 单元与接口测试
npm run build             # 类型检查 + 构建前端与单端口后端产物
npm run start             # 运行编译后的单端口服务
npm run package:win       # 构建 Windows 纯净绿色免安装包
npm run package:win:demo  # 构建 Windows 演示绿色免安装包
npm run test:e2e          # 运行 Playwright E2E 测试
```
