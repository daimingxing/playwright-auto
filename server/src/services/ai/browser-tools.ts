import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import type { ImageContent, TextContent } from '@earendil-works/pi-ai';
import type { Locator, Page } from '@playwright/test';
import type { AiBrowserSession } from './browser-session';
import { capturePageSnapshot, resolveRefLocator, suggestVerifiedLocator } from './page-snapshot';
import { detectPageUiAdapters, type UiFrameworkAdapter } from './ui-adapters';

export interface CreateBrowserToolsOptions {
  session: AiBrowserSession;
  artifactDir: string;
  includeImagesInToolResult?: boolean;
  onScreenshotSaved?: (fileName: string, label: string) => void;
  onUiAdaptersDetected?: (adapters: UiFrameworkAdapter[]) => UiFrameworkAdapter[];
  getDetectedAdapters?: () => UiFrameworkAdapter[];
}

const DEFAULT_ACTION_TIMEOUT_MS = 10000;

/**
 * 构造供 AI Agent 探索页面使用的受控 Playwright 浏览器工具集。
 */
export function createBrowserTools(options: CreateBrowserToolsOptions): AgentTool<any>[] {
  const {
    session,
    artifactDir,
    includeImagesInToolResult = false,
    onScreenshotSaved,
    onUiAdaptersDetected,
    getDetectedAdapters
  } = options;
  let screenshotSeq = 0;

  const probeUiAdapters = async (page: Page): Promise<string> => {
    const matched = await detectPageUiAdapters(page);
    if (matched.length === 0 || !onUiAdaptersDetected) {
      return '';
    }
    const newlyDetected = onUiAdaptersDetected(matched);
    if (newlyDetected.length === 0) {
      return '';
    }
    const labels = newlyDetected.map((item) => item.label).join('、');
    return `\n[自动识别页面 UI 框架：${labels}，已自动加载对应控件适配指引]`;
  };

  const resolveTarget = async (params: { ref?: string; locator?: string }): Promise<{ desc: string; locator: Locator }> => {
    const page = session.getPage();
    if (params.ref && params.ref.trim()) {
      const resolved = await resolveRefLocator(page, params.ref);
      return { desc: `[${resolved.ref}]`, locator: resolved.locator };
    }
    if (params.locator && params.locator.trim()) {
      const selector = params.locator.trim();
      return { desc: selector, locator: page.locator(selector).first() };
    }
    throw new Error('必须提供 ref（元素编号）或 locator（Playwright 选择器）');
  };

  const gotoTool: AgentTool<any> = {
    name: 'browser_goto',
    label: '打开页面',
    description: '导航到指定相对路径（如 /dzhmpms-imms-f/web/BETE03）或完整 URL。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '目标相对路径或完整 URL' },
        waitUntil: {
          type: 'string',
          enum: ['load', 'domcontentloaded', 'networkidle'],
          description: '等待级别，默认 domcontentloaded'
        }
      },
      required: ['url']
    },
    async execute(_id, params: { url: string; waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' }) {
      const page = session.getPage();
      const targetUrl = params.url.trim();
      await page.goto(targetUrl, {
        waitUntil: params.waitUntil ?? 'domcontentloaded',
        timeout: 30000
      });
      await page.waitForTimeout(400);
      const uiNotice = await probeUiAdapters(page);
      return textResult(
        `已打开页面：${page.url()}（标题：${(await page.title().catch(() => '')) || '无'}）${uiNotice}`
      );
    }
  };

  const snapshotTool: AgentTool<any> = {
    name: 'browser_snapshot',
    label: '获取页面快照',
    description: '获取当前页面 URL、可见提示、可见弹窗、表格摘要以及带 [eN] 编号的交互元素快照。',
    parameters: {
      type: 'object',
      properties: {
        filter: { type: 'string', description: '可选关键词，仅保留包含该关键词的交互元素' },
        maxNodes: { type: 'number', description: '最多返回的元素数量，默认 220' }
      }
    },
    async execute(_id, params: { filter?: string; maxNodes?: number } = {}) {
      const page = session.getPage();
      const uiNotice = await probeUiAdapters(page);
      const extraCandidateSelectors = (options.getDetectedAdapters?.() ?? []).flatMap(
        (adapter) => adapter.snapshotCandidateSelectors ?? []
      );
      const snapshot = await capturePageSnapshot(page, {
        filter: params.filter,
        maxNodes: params.maxNodes,
        extraCandidateSelectors
      });
      return textResult(`${snapshot.text}${uiNotice}`, {
        url: snapshot.url,
        elementCount: snapshot.elements.length,
        truncated: snapshot.truncated
      });
    }
  };

  const clickTool: AgentTool<any> = {
    name: 'browser_click',
    label: '点击元素',
    description: '点击指定 ref（如 e12）或 Playwright locator 对应的元素。',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: '来自 browser_snapshot 的元素编号，如 e12' },
        locator: { type: 'string', description: '兜底 Playwright 选择器（仅当快照中无法定位时使用）' },
        doubleClick: { type: 'boolean', description: '是否双击，默认 false' }
      }
    },
    async execute(_id, params: { ref?: string; locator?: string; doubleClick?: boolean }) {
      const page = session.getPage();
      const { desc, locator } = await resolveTarget(params);
      await locator.scrollIntoViewIfNeeded({ timeout: DEFAULT_ACTION_TIMEOUT_MS }).catch(() => {});
      const suggested = await suggestVerifiedLocator(page, locator);
      if (params.doubleClick) {
        await locator.dblclick({ timeout: DEFAULT_ACTION_TIMEOUT_MS });
      } else {
        await locator.click({ timeout: DEFAULT_ACTION_TIMEOUT_MS });
      }
      await page.waitForTimeout(250);
      const hint = suggested ? ` | 建议脚本定位器: ${suggested}` : '';
      return textResult(`已${params.doubleClick ? '双击' : '点击'}元素 ${desc}，当前地址：${page.url()}${hint}`);
    }
  };

  const fillTool: AgentTool<any> = {
    name: 'browser_fill',
    label: '输入文本',
    description: '清空并在指定输入框填入文本。',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: '来自 browser_snapshot 的元素编号，如 e8' },
        locator: { type: 'string', description: '兜底 Playwright 选择器' },
        value: { type: 'string', description: '要填入的文本内容' }
      },
      required: ['value']
    },
    async execute(_id, params: { ref?: string; locator?: string; value: string }) {
      const page = session.getPage();
      const { desc, locator } = await resolveTarget(params);
      await locator.scrollIntoViewIfNeeded({ timeout: DEFAULT_ACTION_TIMEOUT_MS }).catch(() => {});
      const suggested = await suggestVerifiedLocator(page, locator);
      await locator.fill(params.value, { timeout: DEFAULT_ACTION_TIMEOUT_MS });
      await page.waitForTimeout(150);
      const hint = suggested ? ` | 建议脚本定位器: ${suggested}` : '';
      return textResult(`已在 ${desc} 填入 "${params.value}"${hint}`);
    }
  };

  const selectTool: AgentTool<any> = {
    name: 'browser_select',
    label: '选择下拉项',
    description: '选择原生 <select> 或自定义下拉控件（如 Kendo EFSelect / Element Select）中的选项。',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: '下拉控件元素编号' },
        locator: { type: 'string', description: '兜底 Playwright 选择器' },
        option: { type: 'string', description: '目标选项的显示文本或值' }
      },
      required: ['option']
    },
    async execute(_id, params: { ref?: string; locator?: string; option: string }) {
      const page = session.getPage();
      const { desc, locator } = await resolveTarget(params);
      const targetOption = params.option.trim();
      const tagName = await locator.evaluate((el) => el.tagName.toLowerCase());
      const suggested = await suggestVerifiedLocator(page, locator);
      const hint = suggested ? ` | 触发器脚本定位器: ${suggested}` : '';

      if (tagName === 'select') {
        try {
          await locator.selectOption({ label: targetOption }, { timeout: DEFAULT_ACTION_TIMEOUT_MS });
        } catch {
          await locator.selectOption(targetOption, { timeout: DEFAULT_ACTION_TIMEOUT_MS });
        }
        await page.waitForTimeout(200);
        return textResult(`已在原生下拉 ${desc} 选择 "${targetOption}"${hint}`);
      }

      await locator.scrollIntoViewIfNeeded({ timeout: DEFAULT_ACTION_TIMEOUT_MS }).catch(() => {});
      await locator.click({ timeout: DEFAULT_ACTION_TIMEOUT_MS });
      await page.waitForTimeout(250);

      const activeAdapters = getDetectedAdapters?.() ?? [];
      const matchedSelector = await clickDropdownOption(page, targetOption, activeAdapters);
      if (!matchedSelector) {
        throw new Error(`已展开下拉 ${desc}，但未找到可见选项 "${targetOption}"，建议调用 browser_snapshot 查看实际选项`);
      }

      await page.waitForTimeout(200);
      return textResult(
        `已在下拉 ${desc} 选择 "${targetOption}"${hint} | 选项点击建议: page.locator('${matchedSelector}').filter({ hasText: /^${escapeRegExp(targetOption)}$/ }).first().click()`
      );
    }
  };

  const pressTool: AgentTool<any> = {
    name: 'browser_press',
    label: '按键操作',
    description: '发送键盘按键（如 Enter、Escape、Tab），可指定元素或直接发送到当前焦点。',
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: '按键名称，如 Enter、Escape、Tab、ArrowDown' },
        ref: { type: 'string', description: '可选元素编号' },
        locator: { type: 'string', description: '可选 Playwright 选择器' }
      },
      required: ['key']
    },
    async execute(_id, params: { key: string; ref?: string; locator?: string }) {
      const page = session.getPage();
      if (params.ref || params.locator) {
        const { desc, locator } = await resolveTarget(params);
        await locator.press(params.key, { timeout: DEFAULT_ACTION_TIMEOUT_MS });
        return textResult(`已在 ${desc} 按下 ${params.key}`);
      }

      await page.keyboard.press(params.key);
      return textResult(`已按下 ${params.key}`);
    }
  };

  const hoverTool: AgentTool<any> = {
    name: 'browser_hover',
    label: '悬停元素',
    description: '将鼠标悬停在指定元素上。',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: '元素编号' },
        locator: { type: 'string', description: '兜底 Playwright 选择器' }
      }
    },
    async execute(_id, params: { ref?: string; locator?: string }) {
      const { desc, locator } = await resolveTarget(params);
      await locator.hover({ timeout: DEFAULT_ACTION_TIMEOUT_MS });
      return textResult(`已悬停在 ${desc}`);
    }
  };

  const waitTool: AgentTool<any> = {
    name: 'browser_wait',
    label: '等待条件',
    description: '等待页面出现指定文本、指定元素可见或短暂等待指定毫秒数（上限 10000ms）。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '等待页面上变为可见的文本' },
        ref: { type: 'string', description: '等待该元素编号可见' },
        locator: { type: 'string', description: '等待该选择器可见' },
        ms: { type: 'number', description: '等待毫秒数（100~10000）' },
        timeoutMs: { type: 'number', description: '等待超时毫秒数，默认 8000' }
      }
    },
    async execute(_id, params: { text?: string; ref?: string; locator?: string; ms?: number; timeoutMs?: number } = {}) {
      const page = session.getPage();
      const timeout = Math.min(Math.max(params.timeoutMs ?? 8000, 500), 15000);

      if (params.text && params.text.trim()) {
        await page.getByText(params.text.trim()).first().waitFor({ state: 'visible', timeout });
        return textResult(`已等到文本 "${params.text.trim()}" 可见`);
      }

      if (params.ref || params.locator) {
        const { desc, locator } = await resolveTarget(params);
        await locator.waitFor({ state: 'visible', timeout });
        return textResult(`已等到元素 ${desc} 可见`);
      }

      const waitMs = Math.min(Math.max(params.ms ?? 500, 100), 10000);
      await page.waitForTimeout(waitMs);
      return textResult(`已等待 ${waitMs}ms`);
    }
  };

  const screenshotTool: AgentTool<any> = {
    name: 'browser_screenshot',
    label: '截取页面截图',
    description: '截取当前浏览器视口保存为报告证据图片。',
    parameters: {
      type: 'object',
      properties: {
        label: { type: 'string', description: '截图说明（英文或中文简短描述）' },
        fullPage: { type: 'boolean', description: '是否整页截图，默认 false' }
      }
    },
    async execute(_id, params: { label?: string; fullPage?: boolean } = {}) {
      const page = session.getPage();
      screenshotSeq += 1;
      const safeLabel = (params.label ?? 'step').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'step';
      const fileName = `shot-${String(screenshotSeq).padStart(2, '0')}-${safeLabel}.png`;
      await mkdir(artifactDir, { recursive: true });
      const filePath = join(artifactDir, fileName);
      const buffer = await page.screenshot({ fullPage: Boolean(params.fullPage) });
      await writeFile(filePath, buffer);
      onScreenshotSaved?.(fileName, params.label?.trim() || fileName);

      const content: (TextContent | ImageContent)[] = [
        { type: 'text', text: `已保存截图：${fileName}` }
      ];
      if (includeImagesInToolResult) {
        content.push({
          type: 'image',
          data: buffer.toString('base64'),
          mimeType: 'image/png'
        });
      }

      return {
        content,
        details: { fileName, label: params.label ?? '' }
      };
    }
  };

  const consoleErrorsTool: AgentTool<any> = {
    name: 'browser_console_errors',
    label: '查看页面错误',
    description: '获取近期浏览器 console.error、未捕获页面异常及 HTTP >= 400 请求摘要。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回条数，默认 20' }
      }
    },
    async execute(_id, params: { limit?: number } = {}) {
      const entries = session.getRecentErrors(params.limit ?? 20);
      if (entries.length === 0) {
        return textResult('当前未捕获到控制台错误或失败网络请求。');
      }

      const text = entries.map((item, idx) => `${idx + 1}. [${item.kind}] ${item.message}`).join('\n');
      return textResult(`近期页面错误（共 ${entries.length} 条）：\n${text}`, { count: entries.length });
    }
  };

  return [
    gotoTool,
    snapshotTool,
    clickTool,
    fillTool,
    selectTool,
    pressTool,
    hoverTool,
    waitTool,
    screenshotTool,
    consoleErrorsTool
  ];
}

/**
 * 在当前展开的自定义下拉弹层中匹配并点击目标选项，返回命中的选择器以便生成脚本建议。
 */
async function clickDropdownOption(
  page: Page,
  optionText: string,
  adapters: UiFrameworkAdapter[] = []
): Promise<string | null> {
  const adapterSelectors = adapters.flatMap((adapter) => adapter.dropdownOptionSelectors ?? []);
  const fallbackSelectors = [
    '.k-animation-container:visible .k-item',
    '.k-list-container:visible li',
    '[role="listbox"]:visible [role="option"]',
    '.el-select-dropdown:visible .el-select-dropdown__item',
    '.ant-select-dropdown:visible .ant-select-item-option'
  ];
  const popupContainers = Array.from(new Set([...adapterSelectors, ...fallbackSelectors]));

  for (const selector of popupContainers) {
    const exactMatch = page.locator(selector).filter({ hasText: new RegExp(`^\\s*${escapeRegExp(optionText)}\\s*$`) }).first();
    if ((await exactMatch.count()) > 0 && (await exactMatch.isVisible().catch(() => false))) {
      await exactMatch.click({ timeout: 5000 });
      return selector;
    }

    const partialMatch = page.locator(selector).filter({ hasText: optionText }).first();
    if ((await partialMatch.count()) > 0 && (await partialMatch.isVisible().catch(() => false))) {
      await partialMatch.click({ timeout: 5000 });
      return selector;
    }
  }

  return null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textResult(text: string, details: unknown = undefined): AgentToolResult<unknown> {
  return {
    content: [{ type: 'text', text }],
    details
  };
}
