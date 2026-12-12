import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app';

let root = '';

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'playwright-auto-ai-config-api-'));
  process.env.PLAYWRIGHT_AUTO_CONFIG = join(root, 'playwright-auto.config.json');
  await writeFile(
    process.env.PLAYWRIGHT_AUTO_CONFIG,
    JSON.stringify({ server: { port: 3001 }, extraKeep: 'ok' }, null, 2),
    'utf8'
  );
});

afterEach(async () => {
  delete process.env.PLAYWRIGHT_AUTO_CONFIG;
  await rm(root, { recursive: true, force: true });
});

describe('AI 配置接口', () => {
  it('读取与保存多模型配置，接口返回脱敏视图并支持清空密钥', async () => {
    const app = createApp();

    const initial = await request(app).get('/api/config/ai');
    expect(initial.status).toBe(200);
    expect(initial.body).toEqual({
      defaultModelId: '',
      maxSteps: 40,
      caseTimeoutMs: 300000,
      models: []
    });

    const saved = await request(app).put('/api/config/ai').send({
      defaultModelId: 'strong',
      maxSteps: 45,
      caseTimeoutMs: 200000,
      models: [
        {
          id: 'std',
          name: '标准模型',
          provider: 'openai',
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'sk-std-secret-1234',
          model: 'deepseek-flash',
          reasoningEffort: 'high'
        },
        {
          id: 'strong',
          name: '旗舰模型',
          provider: 'openai',
          baseUrl: 'https://frapi.centos.hk/v1',
          apiKey: 'sk-strong-secret-9999',
          model: 'gpt-6.2-sol',
          reasoningEffort: 'medium'
        }
      ]
    });

    expect(saved.status).toBe(200);
    expect(saved.body.defaultModelId).toBe('strong');
    expect(saved.body.models).toHaveLength(2);
    expect(saved.body.models[0].apiKey).toBeUndefined();
    expect(saved.body.models[0].hasApiKey).toBe(true);
    expect(saved.body.models[0].apiKeyMasked).toBe('sk-***1234');

    // 显式清空 std 密钥，同时留空 strong 密钥应保留 strong 原密钥
    const updated = await request(app).put('/api/config/ai').send({
      defaultModelId: 'strong',
      models: [
        {
          id: 'std',
          name: '标准模型',
          provider: 'openai',
          baseUrl: 'https://api.deepseek.com',
          clearApiKey: true,
          model: 'deepseek-flash'
        },
        {
          id: 'strong',
          name: '旗舰模型',
          provider: 'openai',
          baseUrl: 'https://frapi.centos.hk/v1',
          apiKey: '',
          model: 'gpt-6.2-sol'
        }
      ]
    });

    expect(updated.status).toBe(200);
    expect(updated.body.models[0].hasApiKey).toBe(false);
    expect(updated.body.models[1].hasApiKey).toBe(true);

    const disk = JSON.parse(await readFile(process.env.PLAYWRIGHT_AUTO_CONFIG!, 'utf8'));
    expect(disk.extraKeep).toBe('ok');
    expect(disk.ai.models[0].apiKey).toBe('');
    expect(disk.ai.models[1].apiKey).toBe('sk-strong-secret-9999');
  });

  it('拒绝重复的模型 ID 和非法 URL', async () => {
    const app = createApp();

    const dup = await request(app).put('/api/config/ai').send({
      models: [
        { id: 'dup', model: 'm1' },
        { id: 'dup', model: 'm2' }
      ]
    });
    expect(dup.status).toBe(400);
    expect(dup.body.message).toContain('重复');

    const badUrl = await request(app).put('/api/config/ai').send({
      models: [{ id: 'm1', model: 'gpt-4.1', baseUrl: 'not-a-url' }]
    });
    expect(badUrl.status).toBe(400);
    expect(badUrl.body.message).toContain('接口地址不合法');
  });
});

it('仅向当前草稿模型发送问候，验证响应和密钥处理且不修改配置', async () => {
  const calls: { authorization?: string; body: Record<string, unknown> }[] = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push({ authorization: req.headers.authorization, body });
    if (body.model === 'denied') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'invalid api key sk-private' } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const content = body.model === 'empty' ? '  ' : 'OK';
    const choices = [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }];
    res.end(`data: ${JSON.stringify({ choices })}\n\ndata: [DONE]\n\n`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('模拟服务未启动');
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;
    const app = createApp();
    const draft = { id: 'a', baseUrl, model: 'draft' };
    const test = (changes: object) => request(app).post('/api/config/ai/test').send({ ...draft, ...changes });
    await request(app).put('/api/config/ai').send({
      models: [{ ...draft, model: 'saved', apiKey: 'sk-private' }]
    }).expect(200);
    const before = await readFile(process.env.PLAYWRIGHT_AUTO_CONFIG!, 'utf8');
    const result = await test({}).expect(200);
    expect(result.body).toEqual({ elapsedMs: expect.any(Number) });
    expect(calls[0].authorization).toBe('Bearer sk-private');
    expect(calls[0].body.model).toBe('draft');
    expect(calls[0].body.messages).toEqual([{ role: 'user', content: '请仅回复“你好”。' }]);
    expect(calls[0].body.tools).toBeUndefined();
    await test({ id: 'new', apiKey: 'sk-new' }).expect(200);
    expect(calls[1].authorization).toBe('Bearer sk-new');
    expect((await test({ model: 'empty' }).expect(400)).body.message).toContain('有效文本');
    const denied = await test({ model: 'denied' }).expect(400);
    expect(denied.body.message).toContain('身份验证失败');
    expect(denied.text).not.toContain('sk-private');
    await test({ clearApiKey: true }).expect(400);
    await test({ baseUrl: baseUrl + '/other' }).expect(400);
    expect(calls).toHaveLength(4);
    expect(await readFile(process.env.PLAYWRIGHT_AUTO_CONFIG!, 'utf8')).toBe(before);
  } finally {
    server.close();
  }
});
