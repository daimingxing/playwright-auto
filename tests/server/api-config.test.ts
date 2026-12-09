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
