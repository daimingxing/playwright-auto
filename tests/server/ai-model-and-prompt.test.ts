import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiConfig } from '../../shared/types';
import { DEFAULT_AI_CONTEXT_WINDOW } from '../../server/src/lib/app-config';
import { buildAiCaseUserPrompt, buildAiTestSystemPrompt } from '../../server/src/prompts/ai-test-agent';
import { resolveAiModelRuntime, resolveContextWindow } from '../../server/src/services/ai/pi-model';
import { readProjectAiPrompt } from '../../server/src/services/ai/project-prompt';
import { validateSpecSource } from '../../server/src/services/ai/spec-verifier';

const tempDirs: string[] = [];

afterEach(async () => {
  delete process.env.DATA_ROOT;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('pi-model 解析与上下文窗口优先级', () => {
  const baseAiConfig: AiConfig = {
    defaultModelId: 'strong',
    maxSteps: 40,
    caseTimeoutMs: 180000,
    models: [
      {
        id: 'weak',
        name: 'DeepSeek',
        provider: 'openai',
        baseUrl: 'https://api.deepseek.com',
        apiKey: 'sk-weak-key',
        model: 'deepseek-flash',
        reasoningEffort: 'high'
      },
      {
        id: 'strong',
        name: 'Flagship',
        provider: 'openai',
        baseUrl: 'https://frapi.centos.hk/v1',
        apiKey: 'sk-strong-key',
        model: 'gpt-6.2-sol',
        reasoningEffort: 'medium',
        contextWindow: 128000
      }
    ]
  };

  it('按 requestedModelId > defaultModelId > models[0] 选择模型并解析协议与上下文', () => {
    const defaultRuntime = resolveAiModelRuntime(baseAiConfig);
    expect(defaultRuntime.config.id).toBe('strong');
    expect(defaultRuntime.model.api).toBe('openai-completions');
    expect(defaultRuntime.model.baseUrl).toBe('https://frapi.centos.hk/v1');
    expect(defaultRuntime.model.contextWindow).toBe(128000);
    expect(defaultRuntime.thinkingLevel).toBe('medium');

    const weakRuntime = resolveAiModelRuntime(baseAiConfig, 'weak');
    expect(weakRuntime.config.id).toBe('weak');
    expect(weakRuntime.model.contextWindow).toBe(DEFAULT_AI_CONTEXT_WINDOW);
    expect(weakRuntime.thinkingLevel).toBe('high');
  });

  it('contextWindow 遵循显式配置 > 内置元数据 > 256k 兜底', () => {
    expect(resolveContextWindow(64000, 128000)).toBe(64000);
    expect(resolveContextWindow(undefined, 128000)).toBe(128000);
    expect(resolveContextWindow(undefined, undefined)).toBe(DEFAULT_AI_CONTEXT_WINDOW);
  });

  it('未配置模型或缺少 apiKey 时抛出明确中文错误', () => {
    expect(() =>
      resolveAiModelRuntime({ defaultModelId: '', maxSteps: 40, caseTimeoutMs: 180000, models: [] })
    ).toThrow(/未配置可用的 AI 模型/);

    expect(() =>
      resolveAiModelRuntime({
        ...baseAiConfig,
        models: [{ ...baseAiConfig.models[0], apiKey: '' }]
      })
    ).toThrow(/未配置 API Key/);
  });
});

describe('提示词分层与静态脚本检查', () => {
  it('读取项目级 ai-prompt.md 并在缺失时返回空字符串', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pw-ai-prompt-'));
    tempDirs.push(root);
    process.env.DATA_ROOT = root;

    expect(await readProjectAiPrompt('demo')).toBe('');

    const projectDir = join(root, 'projects', 'demo');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, 'ai-prompt.md'), '  使用 Kendo 弹窗时等待动画完成  ', 'utf8');

    const loaded = await readProjectAiPrompt('demo');
    expect(loaded).toBe('使用 Kendo 弹窗时等待动画完成');

    const systemPrompt = buildAiTestSystemPrompt(loaded);
    expect(systemPrompt).toContain('项目级补充指引');
    expect(systemPrompt).toContain('使用 Kendo 弹窗时等待动画完成');
  });

  it('拼装用户任务提示词包含核心字段与重试说明', () => {
    const prompt = buildAiCaseUserPrompt(
      {
        externalId: 'TC-WO-001',
        module: '工单管理',
        name: '新增工单',
        entry: '/web/BETE03',
        stepsText: '1. 点击新增\n2. 填写并保存',
        expected: '列表展示新建工单',
        extraHint: '注意先等加载完成'
      },
      'http://localhost:8082'
    );

    expect(prompt).toContain('TC-WO-001');
    expect(prompt).toContain('http://localhost:8082');
    expect(prompt).toContain('注意先等加载完成');
  });

  it('拦截不合法脚本与包含 data-pw-ai-ref 的脚本', () => {
    expect(validateSpecSource('')).toMatch(/不能为空/);
    expect(validateSpecSource('console.log(1);')).toMatch(/@playwright\/test/);
    expect(
      validateSpecSource(
        `import { test, expect } from '@playwright/test';\ntest('a', async ({ page }) => { await page.locator('[data-pw-ai-ref="e1"]').click(); });`
      )
    ).toMatch(/data-pw-ai-ref/);
    expect(
      validateSpecSource(
        `import { test, expect } from '@playwright/test';\ntest('ok', async ({ page }) => { await page.goto('/'); await expect(page).toHaveTitle(/.+/); });`
      )
    ).toBeNull();
  });
});
