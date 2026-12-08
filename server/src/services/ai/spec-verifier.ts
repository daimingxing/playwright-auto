import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { runPlaywrightTask } from '../playwright/playwright-cli';
import { assertVendorBrowser, getVendorEnv } from '../playwright/vendor-browser';

export interface VerifySpecOptions {
  code: string;
  attempt: number;
  artifactDir: string;
  baseUrl: string;
  storageStatePath?: string;
  headless?: boolean;
  signal?: AbortSignal;
}

export interface VerifySpecResult {
  passed: boolean;
  output: string;
  errorMessage?: string;
  screenshotFile?: string;
  durationMs: number;
}

const MAX_OUTPUT_CHARS = 3500;

/**
 * 对 AI 生成的 case.spec.ts 做基础静态检查，拦截明显不合格或包含临时快照属性的脚本。
 */
export function validateSpecSource(code: string): string | null {
  const trimmed = code.trim();
  if (!trimmed) {
    return '测试脚本不能为空';
  }

  if (!/from\s+['"]@playwright\/test['"]/.test(trimmed)) {
    return "测试脚本必须从 '@playwright/test' 导入 test 与 expect";
  }

  if (!/\btest\s*\(/.test(trimmed)) {
    return '测试脚本必须至少包含一个 test(...) 用例定义';
  }

  if (/data-pw-ai-ref/.test(trimmed)) {
    return '测试脚本禁止使用临时探索属性 data-pw-ai-ref，请改用稳定的语义定位器（getByRole/getByLabel/getByPlaceholder/getByText 等）';
  }

  if (/\b(node:)?child_process\b/.test(trimmed)) {
    return '测试脚本禁止引入 child_process 模块';
  }

  return null;
}

/**
 * 将候选 case.spec.ts 写入临时目录并调用真实 Playwright CLI 脱离 AI 独立复跑验证。
 */
export async function verifySpecCode(options: VerifySpecOptions): Promise<VerifySpecResult> {
  const startedAt = Date.now();
  const staticError = validateSpecSource(options.code);

  if (staticError) {
    return {
      passed: false,
      output: staticError,
      errorMessage: staticError,
      durationMs: Date.now() - startedAt
    };
  }

  await assertVendorBrowser();

  const verifyDir = join(options.artifactDir, `verify-${options.attempt}`);
  const verifyOutputDir = join(verifyDir, 'output');
  const specPath = join(verifyDir, 'case.spec.ts');

  await mkdir(verifyDir, { recursive: true });
  await writeFile(specPath, options.code, 'utf8');

  const storageState =
    options.storageStatePath && existsSync(options.storageStatePath) ? options.storageStatePath : '';

  const nodeModulesPath = join(process.cwd(), 'node_modules');
  const nodePath = process.env.NODE_PATH
    ? `${nodeModulesPath}${delimiter}${process.env.NODE_PATH}`
    : nodeModulesPath;

  const env = {
    ...process.env,
    ...getVendorEnv(),
    NODE_PATH: nodePath,
    PLAYWRIGHT_TEST_DIR: verifyDir,
    PLAYWRIGHT_TEST_MATCH: 'case.spec.ts',
    PLAYWRIGHT_AUTO_OUTPUT: verifyOutputDir,
    PLAYWRIGHT_BASE_URL: options.baseUrl,
    PLAYWRIGHT_STORAGE_STATE: storageState,
    PLAYWRIGHT_HEADLESS: options.headless === false ? 'false' : 'true',
    PLAYWRIGHT_ACTION_TIMEOUT: '10000'
  };

  try {
    const result = await runPlaywrightTask(
      ['test', '--config', 'playwright.config.ts', '--workers', '1', '--timeout', '35000'],
      {
        cwd: process.cwd(),
        env,
        signal: options.signal,
        allowedExitCodes: [0, 1]
      }
    );

    const cleanedOutput = trimOutput(stripAnsi(result.output));
    const durationMs = Date.now() - startedAt;

    if (result.code === 0) {
      return {
        passed: true,
        output: cleanedOutput || 'Playwright 独立复跑通过',
        durationMs
      };
    }

    const screenshotFile = await collectFailureScreenshot(verifyOutputDir, options.artifactDir, options.attempt);

    return {
      passed: false,
      output: cleanedOutput || `Playwright 独立复跑失败（退出码 ${result.code ?? '未知'}）`,
      errorMessage: extractFirstErrorLine(cleanedOutput) || 'Playwright 独立复跑失败',
      screenshotFile,
      durationMs
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      passed: false,
      output: trimOutput(stripAnsi(message)),
      errorMessage: message,
      durationMs: Date.now() - startedAt
    };
  }
}

/**
 * 从 Playwright 失败输出目录中复制第一张失败截图到批次工件目录。
 */
async function collectFailureScreenshot(
  verifyOutputDir: string,
  artifactDir: string,
  attempt: number
): Promise<string | undefined> {
  const resultsRoot = join(verifyOutputDir, 'test-results');
  if (!existsSync(resultsRoot)) {
    return undefined;
  }

  const found = await findFirstPng(resultsRoot);
  if (!found) {
    return undefined;
  }

  const fileName = `verify-fail-${attempt}.png`;
  await mkdir(artifactDir, { recursive: true });
  await copyFile(found, join(artifactDir, fileName));
  return fileName;
}

async function findFirstPng(dir: string): Promise<string | undefined> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
      return fullPath;
    }
    if (entry.isDirectory()) {
      const nested = await findFirstPng(fullPath);
      if (nested) {
        return nested;
      }
    }
  }
  return undefined;
}

function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
}

function trimOutput(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= MAX_OUTPUT_CHARS) {
    return trimmed;
  }
  return `...(输出已截断)\n${trimmed.slice(-MAX_OUTPUT_CHARS)}`;
}

function extractFirstErrorLine(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const errorLine = lines.find((line) => line.startsWith('Error:') || line.includes('expect(') || line.includes('Timeout'));
  return (errorLine ?? lines[0] ?? '').slice(0, 220);
}
