import archiver from 'archiver';
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const rootDir = process.cwd();
const DEFAULT_PACKAGE_PORT = 3080;
const WEB_ONLY_DEPENDENCIES = new Set(['vue', 'vue-router', 'element-plus']);

function parseArgs(argv) {
  const options = {
    withDemoData: false,
    port: DEFAULT_PACKAGE_PORT,
    skipBuild: false,
    noZip: false,
    keepDir: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--with-demo-data') {
      options.withDemoData = true;
    } else if (arg === '--skip-build') {
      options.skipBuild = true;
    } else if (arg === '--no-zip') {
      options.noZip = true;
    } else if (arg === '--keep-dir') {
      options.keepDir = true;
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
        options.port = parsed;
      }
      i += 1;
    }
  }

  return options;
}

function runCommand(command, args, options = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: false,
      ...options
    });

    child.on('error', rejectPromise);
    child.on('exit', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(new Error(`命令执行失败（退出码 ${code}）：${command} ${args.join(' ')}`));
    });
  });
}

function getNpmCommand() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

async function assertVendorReady() {
  const required = [
    join(rootDir, 'vendor', 'playwright', 'chrome-win64', 'chrome.exe'),
    join(rootDir, 'vendor', 'playwright', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
    join(rootDir, 'vendor', 'playwright', 'ffmpeg-win64', 'ffmpeg-win64.exe'),
    join(rootDir, 'vendor', 'playwright', 'winldd-win64', 'PrintDeps.exe')
  ];

  const missing = required.filter((filePath) => !existsSync(filePath));
  if (missing.length > 0) {
    throw new Error(`缺少内置浏览器依赖，请先执行 npm run postinstall：\n${missing.join('\n')}`);
  }
}

async function buildConfigJson(options) {
  const sourcePath = options.withDemoData && existsSync(join(rootDir, 'playwright-auto.config.json'))
    ? join(rootDir, 'playwright-auto.config.json')
    : join(rootDir, 'playwright-auto.config.json.example');

  const raw = JSON.parse(await readFile(sourcePath, 'utf8'));
  const origin = `http://localhost:${options.port}`;
  const loopbackOrigin = `http://127.0.0.1:${options.port}`;
  const existingOrigins = Array.isArray(raw?.server?.corsOrigins) ? raw.server.corsOrigins : [];

  raw.server = {
    ...(raw.server ?? {}),
    port: options.port,
    dataRoot: 'data',
    corsOrigins: Array.from(new Set([origin, loopbackOrigin, ...existingOrigins]))
  };
  raw.web = {
    ...(raw.web ?? {}),
    origin,
    apiBase: ''
  };

  return `${JSON.stringify(raw, null, 2)}\n`;
}

function createLauncherSource(defaultPort) {
  return `import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const rootDir = resolve(process.cwd());
const logsDir = join(rootDir, 'logs');
const pidFile = join(logsDir, 'server.pid');
const logFile = join(logsDir, 'server.log');
const configPath = join(rootDir, 'playwright-auto.config.json');
const serverEntry = join(rootDir, 'app', 'server.mjs');
const command = process.argv[2] || 'start';

function readPort() {
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
    const port = Number(parsed?.server?.port);
    if (Number.isInteger(port) && port >= 1 && port <= 65535) {
      return port;
    }
  } catch {
    // 配置文件缺失或异常时回退打包默认端口
  }
  return ${defaultPort};
}

async function isHealthy(port) {
  try {
    const res = await fetch(\`http://127.0.0.1:\${port}/health\`, {
      signal: AbortSignal.timeout(1200)
    });
    return res.ok;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  if (process.env.PLAYWRIGHT_AUTO_NO_OPEN === '1') {
    return;
  }

  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    }).unref();
    return;
  }
  console.log(\`请在浏览器中打开：\${url}\`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function printLogTail() {
  try {
    const content = readFileSync(logFile, 'utf8').trim();
    if (!content) {
      return;
    }
    const lines = content.split(/\\r?\\n/).slice(-20);
    console.error('--- 最近服务日志 ---');
    console.error(lines.join('\\n'));
  } catch {
    // 忽略日志读取失败
  }
}

async function startServer() {
  const port = readPort();
  const url = \`http://localhost:\${port}\`;

  if (await isHealthy(port)) {
    console.log(\`测试平台已在运行：\${url}\`);
    openBrowser(url);
    return;
  }

  mkdirSync(logsDir, { recursive: true });
  const logFd = openSync(logFile, 'a');

  const child = spawn(process.execPath, [serverEntry], {
    cwd: rootDir,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
    env: {
      ...process.env,
      NODE_ENV: 'production'
    }
  });

  if (!child.pid) {
    throw new Error('无法拉起本地服务进程');
  }

  writeFileSync(pidFile, String(child.pid), 'utf8');
  child.unref();

  console.log(\`正在启动测试平台（端口 \${port}）...\`);

  for (let i = 0; i < 30; i += 1) {
    await sleep(500);
    if (await isHealthy(port)) {
      console.log(\`测试平台已就绪：\${url}\`);
      openBrowser(url);
      return;
    }
  }

  printLogTail();
  throw new Error(\`服务启动超时，请检查端口 \${port} 是否被占用或查看 logs\\\\server.log\`);
}

function stopServer() {
  if (!existsSync(pidFile)) {
    console.log('未发现运行中的服务记录（logs\\\\server.pid 不存在）。');
    return;
  }

  const pid = Number(readFileSync(pidFile, 'utf8').trim());
  rmSync(pidFile, { force: true });

  if (!Number.isInteger(pid) || pid <= 0) {
    console.log('PID 记录无效，已清理。');
    return;
  }

  if (process.platform === 'win32') {
    const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true
    });
    if (result.status === 0) {
      console.log(\`已停止测试平台服务（PID: \${pid}）。\`);
    } else {
      console.log(\`服务进程（PID: \${pid}）已退出或不存在。\`);
    }
    return;
  }

  try {
    process.kill(pid, 'SIGTERM');
    console.log(\`已停止测试平台服务（PID: \${pid}）。\`);
  } catch {
    console.log(\`服务进程（PID: \${pid}）已退出或不存在。\`);
  }
}

async function main() {
  if (command === 'stop') {
    stopServer();
    return;
  }

  await startServer();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
`;
}

function createStartBat() {
  return [
    '@echo off',
    'chcp 65001 >nul',
    'cd /d "%~dp0"',
    '"%~dp0runtime\\node.exe" "%~dp0app\\launcher.mjs" start',
    'if errorlevel 1 (',
    '  echo.',
    '  echo 启动失败，请查看上方错误信息或 logs\\server.log。',
    '  pause',
    '  exit /b 1',
    ')',
    'timeout /t 2 /nobreak >nul',
    ''
  ].join('\r\n');
}

function createStopBat() {
  return [
    '@echo off',
    'chcp 65001 >nul',
    'cd /d "%~dp0"',
    '"%~dp0runtime\\node.exe" "%~dp0app\\launcher.mjs" stop',
    'timeout /t 2 /nobreak >nul',
    ''
  ].join('\r\n');
}

function createReadmeTxt(options) {
  return [
    'Playwright Auto 自动化测试平台（Windows 绿色免安装版）',
    '====================================================',
    '',
    '快速使用：',
    '1. 双击「启动测试平台.bat」，等待 1~3 秒后会自动打开浏览器进入平台。',
    `   默认访问地址：http://localhost:${options.port}`,
    '2. 使用完毕后，双击「停止测试平台.bat」即可关闭后台服务。',
    '',
    '目录说明：',
    '- playwright-auto.config.json : 服务端口与 AI 模型配置（也可在页面右上角直接配置模型）',
    '- data/                       : 项目、测试用例、登录态与运行报告数据',
    '- logs/server.log             : 后台服务运行日志（排查问题用）',
    '',
    '注意事项：',
    '- 无需安装 Node.js 或 Chrome，本包已内置运行时与 Chromium 浏览器。',
    '- 如需修改访问端口，请编辑 playwright-auto.config.json 中的 server.port 后重启服务。',
    ''
  ].join('\r\n');
}

async function zipDirectory(sourceDir, outZipPath, rootFolderName) {
  await mkdir(dirname(outZipPath), { recursive: true });
  await rm(outZipPath, { force: true });

  return new Promise((resolvePromise, rejectPromise) => {
    const output = createWriteStream(outZipPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    output.on('close', () => resolvePromise(archive.pointer()));
    archive.on('error', rejectPromise);

    archive.pipe(output);
    archive.directory(sourceDir, rootFolderName);
    archive.finalize();
  });
}

async function installProductionDependencies(appDir) {
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  const runtimeDeps = {};

  for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
    if (!WEB_ONLY_DEPENDENCIES.has(name)) {
      runtimeDeps[name] = version;
    }
  }

  const runtimePkg = {
    name: `${pkg.name}-runtime`,
    version: pkg.version,
    private: true,
    type: 'module',
    dependencies: runtimeDeps
  };

  await writeFile(join(appDir, 'package.json'), `${JSON.stringify(runtimePkg, null, 2)}\n`, 'utf8');

  console.log('正在安装精简运行时依赖...');
  await runCommand(
    getNpmCommand(),
    ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'],
    { cwd: appDir, shell: process.platform === 'win32' }
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  const bundleBaseName = options.withDemoData
    ? `${pkg.name}-demo-win-x64`
    : `${pkg.name}-win-x64`;
  const releaseRoot = resolve(rootDir, 'release');
  const stageDir = join(releaseRoot, bundleBaseName);
  const zipPath = join(releaseRoot, `${bundleBaseName}.zip`);

  console.log(`开始打包 Windows 绿色免安装包（模式：${options.withDemoData ? '含演示数据与配置' : '纯净分发包'}，默认端口：${options.port}）`);

  await assertVendorReady();

  if (!options.skipBuild) {
    console.log('1/6 构建前端与后端产物...');
    await runCommand(getNpmCommand(), ['run', 'build'], {
      cwd: rootDir,
      shell: process.platform === 'win32'
    });
  }

  console.log('2/6 初始化打包目录...');
  await rm(stageDir, { recursive: true, force: true });
  const appDir = join(stageDir, 'app');
  const runtimeDir = join(stageDir, 'runtime');
  const vendorTargetDir = join(stageDir, 'vendor', 'playwright');
  const dataTargetDir = join(stageDir, 'data');

  await mkdir(appDir, { recursive: true });
  await mkdir(runtimeDir, { recursive: true });
  await mkdir(vendorTargetDir, { recursive: true });

  console.log('3/6 组装应用产物与运行时依赖...');
  await copyFile(join(rootDir, 'dist', 'server', 'index.mjs'), join(appDir, 'server.mjs'));
  await copyFile(join(rootDir, 'dist', 'playwright.config.mjs'), join(appDir, 'playwright.config.mjs'));
  await cp(join(rootDir, 'dist', 'web'), join(appDir, 'web'), { recursive: true });
  await writeFile(join(appDir, 'launcher.mjs'), createLauncherSource(options.port), 'utf8');
  await installProductionDependencies(appDir);

  console.log('4/6 复制便携版 Node 运行时与内置 Chromium...');
  await copyFile(process.execPath, join(runtimeDir, 'node.exe'));
  await cp(join(rootDir, 'vendor', 'playwright'), vendorTargetDir, {
    recursive: true,
    filter: (src) => {
      const normalized = src.replace(/\\/g, '/');
      return !normalized.endsWith('/.registry') && !normalized.includes('/.registry/');
    }
  });

  console.log('5/6 生成配置、数据目录与启动脚本...');
  await writeFile(join(stageDir, 'playwright-auto.config.json'), await buildConfigJson(options), 'utf8');
  await writeFile(join(stageDir, '启动测试平台.bat'), createStartBat(), 'utf8');
  await writeFile(join(stageDir, '停止测试平台.bat'), createStopBat(), 'utf8');
  await writeFile(join(stageDir, '使用说明.txt'), createReadmeTxt(options), 'utf8');

  if (options.withDemoData && existsSync(join(rootDir, 'data'))) {
    await cp(join(rootDir, 'data'), dataTargetDir, { recursive: true });
  } else {
    await mkdir(join(dataTargetDir, 'projects'), { recursive: true });
  }

  if (!options.noZip) {
    console.log('6/6 压缩生成 ZIP 发行包...');
    const bytes = await zipDirectory(stageDir, zipPath, bundleBaseName);
    const sizeMb = (bytes / 1024 / 1024).toFixed(1);
    if (!options.keepDir) {
      await rm(stageDir, { recursive: true, force: true });
    }
    console.log(`打包完成：${zipPath}（${sizeMb} MB）`);
  } else {
    const info = await stat(stageDir);
    console.log(`目录组装完成（未压缩）：${stageDir}（${info.isDirectory() ? '就绪' : '异常'}）`);
  }
}

main().catch((error) => {
  console.error('打包失败：', error);
  process.exit(1);
});
