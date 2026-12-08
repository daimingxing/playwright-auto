import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import {
  createAssistantMessageEventStream,
  type Api,
  type AssistantMessage,
  type Model,
  type ToolCall
} from '@earendil-works/pi-ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiCaseInput, CaseMeta } from '../../shared/types';
import { runAiCase } from '../../server/src/services/ai/case-agent-runner';
import type { ResolvedAiModelRuntime } from '../../server/src/services/ai/pi-model';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

const sampleCaseInput: AiCaseInput = {
  externalId: 'TC-DEMO-001',
  module: '工单管理',
  name: '新增并查询工单',
  entry: '/web/BETE03',
  stepsText: '1. 点击新增\n2. 填写保存并查询',
  expected: '列表展示新建工单'
};

const validSpecV1 = `import { test, expect } from '@playwright/test';\ntest('v1', async ({ page }) => { await page.goto('/web/BETE03'); });`;
const validSpecV2 = `import { test, expect } from '@playwright/test';\ntest('v2', async ({ page }) => { const id = Date.now(); await page.goto('/web/BETE03'); expect(id).toBeTruthy(); });`;

function createMockRuntime(turns: Array<Array<{ name: string; arguments: Record<string, any> }>>): ResolvedAiModelRuntime {
  let turnIndex = 0;
  const model: Model<Api> = {
    id: 'mock-model',
    name: 'Mock Model',
    api: 'openai-completions',
    provider: 'openai',
    baseUrl: 'http://mock.local',
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128000,
    maxTokens: 4096
  };

  const streamFn: StreamFn = (currentModel) => {
    const stream = createAssistantMessageEventStream();
    const plannedCalls = turns[turnIndex] ?? [];
    turnIndex += 1;

    const toolCalls: ToolCall[] = plannedCalls.map((call, idx) => ({
      type: 'toolCall',
      id: `call_${turnIndex}_${idx}`,
      name: call.name,
      arguments: call.arguments
    }));

    const message: AssistantMessage = {
      role: 'assistant',
      content: toolCalls.length ? toolCalls : [{ type: 'text', text: '执行结束' }],
      api: currentModel.api,
      provider: currentModel.provider,
      model: currentModel.id,
      usage: {
        input: 10,
        output: 10,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 20,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
      },
      stopReason: toolCalls.length ? 'toolUse' : 'stop',
      timestamp: Date.now()
    };

    queueMicrotask(() => {
      stream.push({ type: 'start', partial: message });
      stream.push({ type: 'done', reason: toolCalls.length ? 'toolUse' : 'stop', message });
      stream.end(message);
    });

    return stream;
  };

  return {
    config: {
      id: 'mock',
      name: 'Mock Model',
      provider: 'openai',
      baseUrl: 'http://mock.local',
      apiKey: 'sk-mock',
      model: 'mock-model',
      reasoningEffort: 'off'
    },
    model,
    apiKey: 'sk-mock',
    thinkingLevel: 'off',
    streamFn
  };
}

function createMockSession() {
  return {
    start: vi.fn(async () => ({}) as any),
    getPage: vi.fn(() => ({ isClosed: () => true }) as any),
    getRecentErrors: vi.fn(() => []),
    close: vi.fn(async () => {})
  };
}

describe('runAiCase 单条运行器闭环', () => {
  it('支持首次复跑失败后自修重试，通过后自动入库 script/active 用例', async () => {
    const artifactDir = await mkdtemp(join(tmpdir(), 'pw-ai-run-'));
    tempDirs.push(artifactDir);

    const session = createMockSession();
    const saveScriptCase = vi.fn(async (_projectKey: string, input: any): Promise<CaseMeta> => ({
      key: 'tc-demo-001',
      name: input.name,
      mode: 'script',
      status: input.status,
      startPath: input.startPath,
      steps: [],
      source: input.source,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    const verifySpec = vi
      .fn()
      .mockResolvedValueOnce({
        passed: false,
        output: 'Error: locator not found',
        errorMessage: 'locator not found',
        durationMs: 1200
      })
      .mockResolvedValueOnce({
        passed: true,
        output: '1 passed',
        durationMs: 1100
      });

    const runtime = createMockRuntime([
      [{ name: 'save_and_verify_spec', arguments: { code: validSpecV1 } }],
      [{ name: 'save_and_verify_spec', arguments: { code: validSpecV2 } }],
      [{ name: 'finish_case', arguments: { status: 'passed', summary: '已通过独立复跑验证' } }]
    ]);

    const result = await runAiCase({
      projectKey: 'demo',
      artifactDir,
      caseInput: sampleCaseInput,
      overrides: {
        baseUrl: 'http://localhost:8082',
        projectPrompt: '',
        runtime,
        session,
        browserTools: [],
        verifySpec,
        saveScriptCase
      }
    });

    expect(result.status).toBe('passed');
    expect(result.caseKey).toBe('tc-demo-001');
    expect(result.specCode).toBe(validSpecV2);
    expect(result.verifyAttempts).toBe(2);
    expect(saveScriptCase).toHaveBeenCalledTimes(1);
    expect(saveScriptCase.mock.calls[0][1].status).toBe('active');
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it('服务端硬拦截：未通过独立复跑直接 finish_case(passed) 时拒绝通过且绝不入库', async () => {
    const artifactDir = await mkdtemp(join(tmpdir(), 'pw-ai-run-'));
    tempDirs.push(artifactDir);

    const session = createMockSession();
    const saveScriptCase = vi.fn();
    const runtime = createMockRuntime([
      [{ name: 'finish_case', arguments: { status: 'passed', summary: '我口头觉得通过了' } }],
      []
    ]);

    const result = await runAiCase({
      projectKey: 'demo',
      artifactDir,
      caseInput: sampleCaseInput,
      overrides: {
        baseUrl: 'http://localhost:8082',
        projectPrompt: '',
        runtime,
        session,
        browserTools: [],
        verifySpec: vi.fn(),
        saveScriptCase
      }
    });

    expect(result.status).toBe('failed');
    expect(result.caseKey).toBeUndefined();
    expect(saveScriptCase).not.toHaveBeenCalled();
    expect(result.timeline.some((evt) => evt.title.includes('已拦截未通过独立复跑'))).toBe(true);
  });

  it('AI 诚实上报 app-bug 失败时不入库并保留归因与摘要', async () => {
    const artifactDir = await mkdtemp(join(tmpdir(), 'pw-ai-run-'));
    tempDirs.push(artifactDir);

    const session = createMockSession();
    const saveScriptCase = vi.fn();
    const runtime = createMockRuntime([
      [
        {
          name: 'finish_case',
          arguments: {
            status: 'failed',
            failureCategory: 'app-bug',
            summary: '新建工单实际状态为草稿，与预期已批准不符'
          }
        }
      ]
    ]);

    const result = await runAiCase({
      projectKey: 'demo',
      artifactDir,
      caseInput: sampleCaseInput,
      overrides: {
        baseUrl: 'http://localhost:8082',
        projectPrompt: '',
        runtime,
        session,
        browserTools: [],
        verifySpec: vi.fn(),
        saveScriptCase
      }
    });

    expect(result.status).toBe('failed');
    expect(result.failureCategory).toBe('app-bug');
    expect(result.summary).toContain('草稿');
    expect(saveScriptCase).not.toHaveBeenCalled();
  });

  it('超过 maxSteps 上限时自动终止且绝不入库', async () => {
    const artifactDir = await mkdtemp(join(tmpdir(), 'pw-ai-run-'));
    tempDirs.push(artifactDir);

    const session = createMockSession();
    const saveScriptCase = vi.fn();
    const verifySpec = vi.fn().mockResolvedValue({
      passed: false,
      output: 'failed',
      errorMessage: 'failed',
      durationMs: 100
    });
    const runtime = createMockRuntime([
      [{ name: 'save_and_verify_spec', arguments: { code: validSpecV1 } }],
      [{ name: 'save_and_verify_spec', arguments: { code: validSpecV1 } }],
      [{ name: 'save_and_verify_spec', arguments: { code: validSpecV1 } }]
    ]);

    const result = await runAiCase({
      projectKey: 'demo',
      artifactDir,
      caseInput: sampleCaseInput,
      maxSteps: 1,
      overrides: {
        baseUrl: 'http://localhost:8082',
        projectPrompt: '',
        runtime,
        session,
        browserTools: [],
        verifySpec,
        saveScriptCase
      }
    });

    expect(result.status).toBe('failed');
    expect(result.failureCategory).toBe('agent-blocked');
    expect(result.summary).toContain('最大操作步数上限');
    expect(saveScriptCase).not.toHaveBeenCalled();
  });

  it('收到外部 AbortSignal 时立即返回 aborted 且不入库', async () => {
    const artifactDir = await mkdtemp(join(tmpdir(), 'pw-ai-run-'));
    tempDirs.push(artifactDir);

    const controller = new AbortController();
    controller.abort();

    const session = createMockSession();
    const saveScriptCase = vi.fn();
    const runtime = createMockRuntime([]);

    const result = await runAiCase({
      projectKey: 'demo',
      artifactDir,
      caseInput: sampleCaseInput,
      signal: controller.signal,
      overrides: {
        baseUrl: 'http://localhost:8082',
        projectPrompt: '',
        runtime,
        session,
        browserTools: [],
        verifySpec: vi.fn(),
        saveScriptCase
      }
    });

    expect(result.status).toBe('aborted');
    expect(saveScriptCase).not.toHaveBeenCalled();
    expect(session.start).not.toHaveBeenCalled();
  });
});
