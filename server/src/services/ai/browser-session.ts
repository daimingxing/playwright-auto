import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { assertVendorBrowser, getChromePath, getVendorEnv } from '../playwright/vendor-browser';

export interface BrowserErrorEntry {
  kind: 'console' | 'pageerror' | 'network';
  message: string;
  timestamp: string;
}

export interface AiBrowserSessionOptions {
  baseUrl: string;
  storageStatePath?: string;
  headless?: boolean;
  viewport?: { width: number; height: number };
}

const MAX_RECORDED_ERRORS = 50;

/**
 * 为单条 AI 测试用例维护隔离的 Playwright 浏览器会话与错误日志收集器。
 */
export class AiBrowserSession {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private readonly errors: BrowserErrorEntry[] = [];
  private closed = false;

  constructor(private readonly options: AiBrowserSessionOptions) {}

  /**
   * 启动独立浏览器上下文并绑定错误监控。
   */
  async start(): Promise<Page> {
    if (this.page && !this.closed) {
      return this.page;
    }

    await assertVendorBrowser();
    Object.assign(process.env, getVendorEnv());

    const browser = await chromium.launch({
      executablePath: getChromePath(),
      headless: this.options.headless ?? true
    });

    try {
      const storageState =
        this.options.storageStatePath && existsSync(this.options.storageStatePath)
          ? this.options.storageStatePath
          : undefined;
      const context = await browser.newContext({
        baseURL: this.options.baseUrl,
        storageState,
        viewport: this.options.viewport ?? { width: 1440, height: 900 }
      });
      const page = await context.newPage();

      this.attachErrorListeners(page);
      this.browser = browser;
      this.context = context;
      this.page = page;
      this.closed = false;

      return page;
    } catch (error) {
      await browser.close().catch(() => {});
      throw error;
    }
  }

  /**
   * 获取当前活跃页面实例。
   */
  getPage(): Page {
    if (!this.page || this.closed) {
      throw new Error('浏览器会话尚未启动或已关闭');
    }
    return this.page;
  }

  /**
   * 读取最近收集的控制台错误、未捕获异常与失败网络请求。
   */
  getRecentErrors(limit = 20): BrowserErrorEntry[] {
    if (limit <= 0) {
      return [];
    }
    return this.errors.slice(-limit);
  }

  /**
   * 清空已记录的错误列表。
   */
  clearErrors() {
    this.errors.length = 0;
  }

  /**
   * 幂等释放页面、上下文与浏览器进程。
   */
  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    const page = this.page;
    const context = this.context;
    const browser = this.browser;
    this.page = null;
    this.context = null;
    this.browser = null;

    await page?.close().catch(() => {});
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }

  private attachErrorListeners(page: Page) {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        this.pushError('console', msg.text());
      }
    });

    page.on('pageerror', (err) => {
      this.pushError('pageerror', err.message || String(err));
    });

    page.on('response', (response) => {
      const status = response.status();
      if (status >= 400) {
        this.pushError('network', `HTTP ${status} ${response.request().method()} ${response.url()}`);
      }
    });
  }

  private pushError(kind: BrowserErrorEntry['kind'], message: string) {
    const normalized = message.trim().slice(0, 400);
    if (!normalized) {
      return;
    }

    this.errors.push({
      kind,
      message: normalized,
      timestamp: new Date().toISOString()
    });

    if (this.errors.length > MAX_RECORDED_ERRORS) {
      this.errors.splice(0, this.errors.length - MAX_RECORDED_ERRORS);
    }
  }
}
