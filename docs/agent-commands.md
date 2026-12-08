# AI 命令参考

本文件只在需要运行项目或执行检查时查阅。

## 常用命令

```bash
npm run dev
npm run dev:server
npm run dev:server:watch
npm run dev:web
npm run typecheck
npm run test
npm test -- tests/web/case-editor.test.ts
npm run build
npm run build:web
npm run build:server
npm run start
npm run package:win
npm run package:win:demo
npm run test:e2e
```

`npm run lint` 当前等同于 `npm run typecheck`。

## 命令用途

- `npm run dev`：同时启动后端和前端；前端会先等待 `/health` 通过。
- `npm run dev:server`：只启动后端服务。
- `npm run dev:server:watch`：只启动后端服务，并监听服务端代码变更。
- `npm run dev:web`：只启动前端 Vite 服务；使用前需确认后端已可访问。
- `npm run typecheck`：执行 TypeScript 类型检查。
- `npm run test`：执行全部 Vitest 测试。
- `npm test -- <测试文件>`：执行指定测试文件，适合局部迭代。
- `npm run build`：先执行类型检查，再构建前端产物与后端编译产物（`dist/web`、`dist/server/index.mjs`、`dist/playwright.config.mjs`）。
- `npm run build:web`：只构建前端产物。
- `npm run build:server`：使用 esbuild 编译后端与独立 Playwright 配置。
- `npm run start`：以单端口生产模式启动编译后的 `dist/server/index.mjs`（自动托管 `dist/web`）。
- `npm run package:win`：打包 Windows 绿色免安装纯净包到 `release/playwright-auto-win-x64.zip`（默认端口 `3080`，不含本地数据与 API Key）。
- `npm run package:win:demo`：打包 Windows 绿色免安装演示包到 `release/playwright-auto-demo-win-x64.zip`（带入当前 `data/` 与 `playwright-auto.config.json`）。
- `npm run test:e2e`：执行 Playwright 端到端测试。

## 运行地址

- 前端页面：http://localhost:5177
- 本地服务：http://localhost:3001
- 健康检查：http://localhost:3001/health
- `npm run dev` 会并行启动后端和前端；后端短暂未就绪时由 Vite proxy 返回连接错误，刷新页面即可

## 本地配置

- 配置文件：`playwright-auto.config.json`
- `server.corsOrigins` 是配置文件中 `server` 对象下的字段，不是单独文件
- `browser.openTimeoutMs` 用于平台自身打开业务 URL，包括手动登录初始打开
- `steps.timeouts` 用于生成、运行和实测步骤等待，不用于平台自身打开业务 URL
- 完整配置类型定义在 `shared/types.ts`，后端读取完整配置，`/api/app-config` 只返回前端需要的安全子集
- 默认允许来源：`http://localhost:5177`、`http://127.0.0.1:5177`
- 临时追加允许来源：`$env:PLAYWRIGHT_AUTO_CORS_ORIGINS='https://tool.example,http://localhost:5174'`
- 改服务端配置后需要重启已有 Node 服务

## 命令约定

- 默认不启动开发服务；只有用户明确要求时才运行 `npm run dev`
- 如果只启动前端调试，需确认后端健康检查已通过，否则 Vite proxy 可能连接失败
- 发现端口已占用时，不要换端口重复启动服务
- 服务端代码变更后，如果没有使用 `npm run dev:server:watch`，提醒开发人员重启已有服务
- 前端结构拆分后，至少运行 `npm run typecheck`、相关 `tests/web/*.test.ts` 和必要时的 `npm run build`
