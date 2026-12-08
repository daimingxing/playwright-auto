import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let root = '';

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'playwright-auto-config-'));
  process.env.PLAYWRIGHT_AUTO_CONFIG = join(root, 'playwright-auto.config.json');
});

afterEach(async () => {
  delete process.env.PLAYWRIGHT_AUTO_CONFIG;
  delete process.env.PORT;
  delete process.env.DATA_ROOT;
  delete process.env.PLAYWRIGHT_AUTO_HEADLESS_WORKERS;
  delete process.env.PLAYWRIGHT_AUTO_HEADED_WORKERS;
  delete process.env.PLAYWRIGHT_AUTO_MAX_WORKERS;
  delete process.env.PLAYWRIGHT_AUTO_CORS_ORIGINS;
  delete process.env.VITE_API_BASE;
  await rm(root, { recursive: true, force: true });
});

describe('应用配置', () => {
  it('没有配置文件时使用默认配置', async () => {
    const { getAppConfig } = await importFreshConfig();

    expect(getAppConfig()).toEqual({
      server: {
        port: 3001,
        dataRoot: 'data',
        corsOrigins: ['http://localhost:5177', 'http://127.0.0.1:5177']
      },
      web: {
        origin: 'http://localhost:5177',
        apiBase: ''
      },
      runner: {
        headlessWorkers: 4,
        headedWorkers: 1,
        maxWorkers: 8
      },
      browser: {
        openTimeoutMs: 30000
      },
      steps: {
        timeouts: {
          navigation: 20000,
          action: 2000,
          wait: 1000
        }
      },
      ai: {
        defaultModelId: '',
        maxSteps: 40,
        caseTimeoutMs: 180000,
        models: []
      }
    });
  });

  it('读取项目配置文件中的服务和运行配置', async () => {
    await writeConfig({
      server: {
        port: 3100,
        dataRoot: 'custom-data',
        corsOrigins: ['https://tool.example']
      },
      web: {
        origin: 'https://ui.example',
        apiBase: 'https://api.example'
      },
      runner: {
        headlessWorkers: 12,
        headedWorkers: 2,
        maxWorkers: 16
      },
      browser: {
        openTimeoutMs: 30000
      },
      steps: {
        timeouts: {
          navigation: 30000,
          action: 3000,
          wait: 1500
        }
      }
    });
    const { getAppConfig } = await importFreshConfig();

    expect(getAppConfig()).toEqual({
      server: {
        port: 3100,
        dataRoot: 'custom-data',
        corsOrigins: ['http://localhost:5177', 'http://127.0.0.1:5177', 'https://ui.example', 'https://tool.example']
      },
      web: {
        origin: 'https://ui.example',
        apiBase: 'https://api.example'
      },
      runner: {
        headlessWorkers: 12,
        headedWorkers: 2,
        maxWorkers: 16
      },
      browser: {
        openTimeoutMs: 30000
      },
      steps: {
        timeouts: {
          navigation: 30000,
          action: 3000,
          wait: 1500
        }
      },
      ai: {
        defaultModelId: '',
        maxSteps: 40,
        caseTimeoutMs: 180000,
        models: []
      }
    });
  });

  it('环境变量优先于配置文件', async () => {
    await writeConfig({
      server: {
        port: 3100,
        dataRoot: 'custom-data'
      },
      runner: {
        headlessWorkers: 12,
        headedWorkers: 2,
        maxWorkers: 16
      },
      steps: {
        timeouts: {
          navigation: 30000,
          action: 3000,
          wait: 1500
        }
      }
    });
    process.env.PORT = '3200';
    process.env.DATA_ROOT = 'env-data';
    process.env.PLAYWRIGHT_AUTO_HEADLESS_WORKERS = '20';
    process.env.PLAYWRIGHT_AUTO_HEADED_WORKERS = '3';
    process.env.PLAYWRIGHT_AUTO_MAX_WORKERS = '24';
    process.env.PLAYWRIGHT_AUTO_CORS_ORIGINS = 'https://env.example';
    process.env.VITE_API_BASE = 'https://env-api.example';
    const { getAppConfig } = await importFreshConfig();

    expect(getAppConfig()).toEqual({
      server: {
        port: 3200,
        dataRoot: 'env-data',
        corsOrigins: ['http://localhost:5177', 'http://127.0.0.1:5177', 'https://env.example']
      },
      web: {
        origin: 'http://localhost:5177',
        apiBase: 'https://env-api.example'
      },
      runner: {
        headlessWorkers: 20,
        headedWorkers: 3,
        maxWorkers: 24
      },
      browser: {
        openTimeoutMs: 30000
      },
      steps: {
        timeouts: {
          navigation: 30000,
          action: 3000,
          wait: 1500
        }
      },
      ai: {
        defaultModelId: '',
        maxSteps: 40,
        caseTimeoutMs: 180000,
        models: []
      }
    });
  });

  it('读取并保存多模型 AI 配置时不破坏其它配置段且保留原密钥', async () => {
    await writeConfig({
      server: { port: 3100 },
      customSection: { keep: true }
    });
    const { getAiConfigView, getAppConfig, saveAiConfig } = await importFreshConfig();

    const saved = saveAiConfig({
      defaultModelId: 'gpt-6.2-sol',
      maxSteps: 50,
      caseTimeoutMs: 240000,
      models: [
        {
          id: 'deepseek-flash',
          name: 'DeepSeek Flash',
          provider: 'openai',
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'sk-1234567890abcdef',
          model: 'deepseek-flash',
          reasoningEffort: 'high'
        },
        {
          id: 'gpt-6.2-sol',
          name: 'GPT-6.2 Sol',
          provider: 'openai',
          baseUrl: 'https://frapi.centos.hk/v1',
          apiKey: 'sk-abcdef1234567890',
          model: 'gpt-6.2-sol',
          reasoningEffort: 'medium',
          contextWindow: 128000
        }
      ]
    });

    expect(saved.defaultModelId).toBe('gpt-6.2-sol');
    expect(saved.models[0].hasApiKey).toBe(true);
    expect(saved.models[0].apiKeyMasked).toBe('sk-***cdef');
    expect('apiKey' in saved.models[0]).toBe(false);

    saveAiConfig({
      defaultModelId: 'deepseek-flash',
      models: [
        {
          id: 'deepseek-flash',
          name: 'DeepSeek Flash 更新版',
          provider: 'openai',
          baseUrl: 'https://api.deepseek.com',
          apiKey: '',
          model: 'deepseek-flash',
          reasoningEffort: 'high'
        }
      ]
    });

    const full = getAppConfig();
    expect(full.server.port).toBe(3100);
    expect(full.ai.defaultModelId).toBe('deepseek-flash');
    expect(full.ai.models).toHaveLength(1);
    expect(full.ai.models[0].apiKey).toBe('sk-1234567890abcdef');

    const view = getAiConfigView();
    expect(view.models[0].name).toBe('DeepSeek Flash 更新版');
    expect(view.models[0].hasApiKey).toBe(true);

    const { readFile } = await import('node:fs/promises');
    const rawFile = JSON.parse(await readFile(process.env.PLAYWRIGHT_AUTO_CONFIG!, 'utf8'));
    expect(rawFile.customSection).toEqual({ keep: true });
  });

  it('配置文件损坏时会直接报错并暴露路径', async () => {
    await mkdir(root, { recursive: true });
    await writeFile(process.env.PLAYWRIGHT_AUTO_CONFIG!, '{bad json', 'utf8');

    const { getAppConfig } = await importFreshConfig();

    expect(() => getAppConfig()).toThrow('配置文件解析失败');
    expect(() => getAppConfig()).toThrow('playwright-auto.config.json');
  });
});

/**
 * 写入测试用配置文件。
 */
async function writeConfig(value: unknown) {
  await mkdir(root, { recursive: true });
  await writeFile(process.env.PLAYWRIGHT_AUTO_CONFIG!, JSON.stringify(value), 'utf8');
}

/**
 * 避免模块缓存影响环境变量测试。
 */
async function importFreshConfig() {
  vi.resetModules();
  return import('../../server/src/lib/app-config');
}
