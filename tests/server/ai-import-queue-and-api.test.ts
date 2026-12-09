import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAiImportBatch,
  getAiImportBatchDetail,
  getAiImportItemDetail,
  recoverInterruptedImportBatches
} from '../../server/src/lib/ai-import-store';
import { saveAiConfig } from '../../server/src/lib/app-config';
import { getAiImportArtifactDir } from '../../server/src/lib/path';
import { createProject } from '../../server/src/lib/project-store';
import { createAiImportGlobalRouter, createProjectAiImportsRouter } from '../../server/src/routes/ai-imports';
import { AiImportQueueManager } from '../../server/src/services/import/ai-import-queue';
import { buildAiImportTemplateBuffer } from '../../server/src/services/import/excel-template';

const tempDirs: string[] = [];

afterEach(async () => {
  delete process.env.DATA_ROOT;
  delete process.env.PLAYWRIGHT_AUTO_CONFIG;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

async function setupEnv() {
  const root = await mkdtemp(join(tmpdir(), 'pw-ai-import-'));
  tempDirs.push(root);
  process.env.DATA_ROOT = join(root, 'data');
  process.env.PLAYWRIGHT_AUTO_CONFIG = join(root, 'playwright-auto.config.json');

  saveAiConfig({
    defaultModelId: 'model-a',
    maxSteps: 30,
    caseTimeoutMs: 60000,
    models: [
      {
        id: 'model-a',
        name: 'Model A',
        provider: 'openai',
        baseUrl: 'http://mock.local/v1',
        apiKey: 'sk-test-a',
        model: 'gpt-test-a',
        reasoningEffort: 'medium'
      },
      {
        id: 'model-b',
        name: 'Model B',
        provider: 'openai',
        baseUrl: 'http://mock.local/v1',
        apiKey: 'sk-test-b',
        model: 'gpt-test-b',
        reasoningEffort: 'high'
      }
    ]
  });

  await createProject({ name: 'Demo', key: 'demo', baseUrl: 'http://localhost:8082' });
  return root;
}

describe('AiImportQueueManager 串行队列、中止、重试与重启恢复', () => {
  it('串行执行 pending 条目、跳过 skipped 条目，并支持失败单条重试切换模型与补充提示', async () => {
    await setupEnv();

    const executedOrder: string[] = [];
    const runCaseMock = vi.fn(async (opts: any) => {
      executedOrder.push(`${opts.caseInput.externalId}:${opts.modelId}:${opts.caseInput.extraHint ?? ''}`);
      if (opts.caseInput.externalId === 'TC-2' && !opts.caseInput.extraHint) {
        return {
          status: 'failed' as const,
          summary: '首次执行失败',
          failureCategory: 'app-bug' as const,
          screenshots: ['fail.png'],
          timeline: [],
          stepsUsed: 5,
          verifyAttempts: 1,
          durationMs: 200
        };
      }
      return {
        status: 'passed' as const,
        summary: '执行并通过复跑',
        caseKey: opts.caseInput.externalId.toLowerCase(),
        specCode: "import { test } from '@playwright/test'; test('ok', async () => {});",
        screenshots: [],
        timeline: [],
        stepsUsed: 4,
        verifyAttempts: 1,
        durationMs: 150
      };
    });

    const queue = new AiImportQueueManager(runCaseMock);
    const created = await createAiImportBatch({
      projectKey: 'demo',
      fileName: 'cases.xlsx',
      envKey: 'default',
      envBaseUrl: 'http://localhost:8082',
      modelId: 'model-a',
      modelName: 'Model A',
      mode: 'headless',
      items: [
        {
          rowNumber: 2,
          externalId: 'TC-SKIP',
          name: '已存在用例',
          entry: '/a',
          stepsText: '1. 操作',
          expected: 'ok',
          duplicateCaseKey: 'tc-skip',
          willSkip: true
        },
        {
          rowNumber: 3,
          externalId: 'TC-1',
          name: '正向用例',
          entry: '/a',
          stepsText: '1. 操作',
          expected: 'ok',
          willSkip: false
        },
        {
          rowNumber: 4,
          externalId: 'TC-2',
          name: '先败后胜用例',
          entry: '/b',
          stepsText: '1. 操作',
          expected: 'ok',
          willSkip: false
        }
      ]
    });

    queue.enqueueBatch('demo', created.batch.id);
    await queue.waitForProjectIdle('demo');

    const afterFirst = await getAiImportBatchDetail('demo', created.batch.id);
    expect(afterFirst.batch.status).toBe('completed');
    expect(afterFirst.batch.counts).toMatchObject({ total: 3, skipped: 1, passed: 1, failed: 1 });
    expect(executedOrder).toEqual(['TC-1:model-a:', 'TC-2:model-a:']);

    const failedItem = afterFirst.items.find((it) => it.externalId === 'TC-2')!;
    await queue.retryItem('demo', created.batch.id, failedItem.id, {
      extraHint: '请等待弹窗完全展开',
      modelId: 'model-b'
    });
    await queue.waitForProjectIdle('demo');

    const afterRetry = await getAiImportBatchDetail('demo', created.batch.id);
    expect(afterRetry.batch.status).toBe('completed');
    expect(afterRetry.batch.counts).toMatchObject({ total: 3, skipped: 1, passed: 2, failed: 0 });
    expect(executedOrder[2]).toBe('TC-2:model-b:请等待弹窗完全展开');
  });

  it('支持中止运行中的批次，并在服务重启时恢复遗留 running 批次', async () => {
    await setupEnv();

    let unblockFirst: (() => void) | null = null;
    const runCaseMock = vi.fn(
      (opts: any) =>
        new Promise<any>((resolve) => {
          opts.signal?.addEventListener('abort', () => {
            resolve({
              status: 'aborted',
              summary: '已手动中止',
              screenshots: [],
              timeline: [],
              stepsUsed: 1,
              verifyAttempts: 0,
              durationMs: 50
            });
          });
          unblockFirst = () =>
            resolve({
              status: 'passed',
              summary: 'ok',
              caseKey: 'tc-1',
              screenshots: [],
              timeline: [],
              stepsUsed: 1,
              verifyAttempts: 1,
              durationMs: 50
            });
        })
    );

    const queue = new AiImportQueueManager(runCaseMock);
    const created = await createAiImportBatch({
      projectKey: 'demo',
      fileName: 'cancel.xlsx',
      envKey: 'default',
      envBaseUrl: 'http://localhost:8082',
      modelId: 'model-a',
      modelName: 'Model A',
      mode: 'headless',
      items: [
        { rowNumber: 2, externalId: 'TC-1', name: '用例1', entry: '/a', stepsText: '1', expected: 'ok', willSkip: false },
        { rowNumber: 3, externalId: 'TC-2', name: '用例2', entry: '/b', stepsText: '1', expected: 'ok', willSkip: false }
      ]
    });

    queue.enqueueBatch('demo', created.batch.id);
    await new Promise((r) => setTimeout(r, 30));

    await queue.cancelBatch('demo', created.batch.id);
    await queue.waitForProjectIdle('demo');

    const cancelled = await getAiImportBatchDetail('demo', created.batch.id);
    expect(cancelled.batch.status).toBe('cancelled');
    expect(cancelled.batch.counts.cancelled).toBe(2);
    expect(runCaseMock).toHaveBeenCalledTimes(1);
    expect(unblockFirst).not.toBeNull();

    // 模拟遗留 running 批次的服务重启恢复
    const orphan = await createAiImportBatch({
      projectKey: 'demo',
      fileName: 'orphan.xlsx',
      envKey: 'default',
      envBaseUrl: 'http://localhost:8082',
      modelId: 'model-a',
      modelName: 'Model A',
      mode: 'headless',
      items: [{ rowNumber: 2, externalId: 'TC-9', name: '遗留用例', entry: '/a', stepsText: '1', expected: 'ok', willSkip: false }]
    });

    const recovered = await recoverInterruptedImportBatches();
    expect(recovered).toBe(1);

    const recoveredDetail = await getAiImportBatchDetail('demo', orphan.batch.id);
    expect(recoveredDetail.batch.status).toBe('cancelled');
    expect(recoveredDetail.batch.cancelReason).toBe('服务重启中断');
    const recoveredItem = await getAiImportItemDetail('demo', orphan.batch.id, orphan.items[0].id);
    expect(recoveredItem.status).toBe('cancelled');
  });
});

describe('AI 导入 REST 接口', () => {
  it('支持模板下载、上传预览、创建批次、详情查询与受控图片附件读取', async () => {
    await setupEnv();

    const queue = new AiImportQueueManager(
      vi.fn(async (opts: any) => {
        await writeFile(join(opts.artifactDir, 'shot-01.png'), Buffer.from([137, 80, 78, 71]));
        return {
          status: 'passed' as const,
          summary: '通过',
          caseKey: 'tc-demo-001',
          screenshots: ['shot-01.png'],
          timeline: [],
          stepsUsed: 2,
          verifyAttempts: 1,
          durationMs: 100
        };
      })
    );

    const app = express();
    app.use(express.json());
    app.use('/api/ai-imports', createAiImportGlobalRouter());
    app.use('/api/projects/:projectKey/ai-imports', createProjectAiImportsRouter(queue));

    const tplRes = await request(app).get('/api/ai-imports/template');
    expect(tplRes.status).toBe(200);
    expect(tplRes.headers['content-type']).toContain('spreadsheetml.sheet');

    const templateBuf = await buildAiImportTemplateBuffer();

    const previewRes = await request(app)
      .post('/api/projects/demo/ai-imports/preview')
      .attach('file', templateBuf, 'cases.xlsx');
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.runnableCount).toBe(2);
    expect(previewRes.body.errors).toEqual([]);

    const createRes = await request(app)
      .post('/api/projects/demo/ai-imports')
      .field('envKey', 'default')
      .field('modelId', 'model-a')
      .field('mode', 'headless')
      .attach('file', templateBuf, 'cases.xlsx');
    expect(createRes.status).toBe(201);
    const batchId = createRes.body.batch.id as string;
    const itemId = createRes.body.items[0].id as string;

    await queue.waitForProjectIdle('demo');

    const listRes = await request(app).get('/api/projects/demo/ai-imports');
    expect(listRes.status).toBe(200);
    expect(listRes.body.batches).toHaveLength(1);

    const itemRes = await request(app).get(`/api/projects/demo/ai-imports/${batchId}/items/${itemId}`);
    expect(itemRes.status).toBe(200);
    expect(itemRes.body.status).toBe('passed');
    expect(itemRes.body.screenshots).toContain('shot-01.png');

    // 受控读取合法图片附件
    const imgRes = await request(app).get(
      `/api/projects/demo/ai-imports/${batchId}/items/${itemId}/artifacts/shot-01.png`
    );
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers['content-type']).toContain('image/png');

    // 路径遍历拦截
    await writeFile(join(getAiImportArtifactDir('demo', batchId, itemId), 'secret.txt'), 'secret');
    const badExtRes = await request(app).get(
      `/api/projects/demo/ai-imports/${batchId}/items/${itemId}/artifacts/secret.txt`
    );
    expect(badExtRes.status).toBe(400);
  });

  it('支持单条自然语言生成用例并校验必填项与编号冲突', async () => {
    await setupEnv();

    const executedHeadlessFlags: boolean[] = [];
    const queue = new AiImportQueueManager(
      vi.fn(async (opts: any) => {
        executedHeadlessFlags.push(Boolean(opts.headless));
        return {
          status: 'passed' as const,
          summary: '单条生成通过',
          caseKey: 'ai-single-001',
          screenshots: [],
          timeline: [],
          stepsUsed: 3,
          verifyAttempts: 1,
          durationMs: 120
        };
      })
    );

    const app = express();
    app.use(express.json());
    app.use('/api/projects/:projectKey/ai-imports', createProjectAiImportsRouter(queue));

    // 缺少预期结果时应返回 400
    const invalidRes = await request(app).post('/api/projects/demo/ai-imports/single').send({
      name: '按车间筛选',
      entry: '/web/IMBP19',
      stepsText: '打开车间弹窗并选择选矿车间',
      expected: '   '
    });
    expect(invalidRes.status).toBe(400);

    // 正常提交：不填编号时自动生成，并透传有头模式与选填字段
    const okRes = await request(app).post('/api/projects/demo/ai-imports/single').send({
      name: '按车间筛选排班规则',
      entry: '/web/IMBP19',
      stepsText: '1. 选择选矿车间\n2. 点击查询',
      expected: '列表仅显示选矿车间数据',
      module: '排班管理',
      envKey: 'default',
      modelId: 'model-a',
      mode: 'headed'
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body.batch.fileName).toBe('单条生成：按车间筛选排班规则');
    expect(okRes.body.batch.mode).toBe('headed');
    expect(okRes.body.items).toHaveLength(1);
    expect(okRes.body.items[0].externalId).toMatch(/^AI-\d{14}-[a-f0-9]{4}$/);
    expect(okRes.body.items[0].module).toBe('排班管理');

    await queue.waitForProjectIdle('demo');
    expect(executedHeadlessFlags).toEqual([false]);

    const itemRes = await request(app).get(
      `/api/projects/demo/ai-imports/${okRes.body.batch.id}/items/${okRes.body.items[0].id}`
    );
    expect(itemRes.status).toBe(200);
    expect(itemRes.body.status).toBe('passed');
  });
});
