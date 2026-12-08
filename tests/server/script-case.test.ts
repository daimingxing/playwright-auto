import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app';
import { copyCase, createScriptCase, updateCaseStatus } from '../../server/src/lib/case-store';
import { getCasePath } from '../../server/src/lib/path';
import { createProject } from '../../server/src/lib/project-store';
import { getProjectRunFiles } from '../../server/src/services/run/runner';

let root = '';

const SAMPLE_SPEC = `import { test, expect } from '@playwright/test';

test('新增工单并查询', async ({ page }) => {
  await page.goto('/BETE03');
  await expect(page).toHaveURL(/BETE03/);
});
`;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'playwright-auto-script-case-'));
  process.env.DATA_ROOT = root;
  await createProject({
    name: '设备系统',
    key: 'imms',
    baseUrl: 'http://localhost:8082'
  });
});

afterEach(async () => {
  delete process.env.DATA_ROOT;
  await rm(root, { recursive: true, force: true });
});

describe('脚本型用例底座与接口', () => {
  it('创建脚本型用例可直接进入运行中心，且切换状态不会被空 steps 覆盖源码', async () => {
    const created = await createScriptCase('imms', {
      name: '新增工单并查询',
      startPath: '/dzhmpms-imms-f/web/BETE03',
      script: SAMPLE_SPEC,
      caseKey: 'TC-WO-001',
      source: {
        externalId: 'TC-WO-001',
        module: '工单管理',
        entry: '/dzhmpms-imms-f/web/BETE03',
        stepsText: '1. 点击新增工单\n2. 填写并保存',
        expected: '列表展示新建工单'
      }
    });

    expect(created.mode).toBe('script');
    expect(created.status).toBe('active');
    expect(created.key).toBe('tc-wo-001');

    const files = await getProjectRunFiles('imms');
    expect(files).toHaveLength(1);
    expect(files[0]).toContain('tc-wo-001');

    // 停用再启用后，脚本源码仍应保持原样，不被 generateSpec 覆写
    await updateCaseStatus('imms', created.key, 'draft');
    expect(await getProjectRunFiles('imms')).toHaveLength(0);

    await updateCaseStatus('imms', created.key, 'active');
    const diskSpec = await readFile(join(getCasePath('imms', created.key), 'case.spec.ts'), 'utf8');
    expect(diskSpec).toBe(SAMPLE_SPEC);

    // 复制脚本型用例时也应保留模式与源码
    const copied = await copyCase('imms', created.key);
    expect(copied.mode).toBe('script');
    const copiedSpec = await readFile(join(getCasePath('imms', copied.key), 'case.spec.ts'), 'utf8');
    expect(copiedSpec).toBe(SAMPLE_SPEC);
  });

  it('同前缀脚本用例匹配正则按完整路径段隔离，不会误命中同前缀草稿', async () => {
    const first = await createScriptCase('imms', {
      name: '工单用例1',
      startPath: '/BETE03',
      script: SAMPLE_SPEC,
      caseKey: 'TC-WO-001',
      status: 'active'
    });
    const second = await createScriptCase('imms', {
      name: '工单用例1副本',
      startPath: '/BETE03',
      script: SAMPLE_SPEC,
      caseKey: 'TC-WO-001',
      status: 'draft'
    });

    expect(first.key).toBe('tc-wo-001');
    expect(second.key).toBe('tc-wo-001-1');

    const [pattern] = await getProjectRunFiles('imms', [first.key]);
    const regex = new RegExp(pattern);

    expect(regex.test('D:\\data\\projects\\imms\\cases\\tc-wo-001\\case.spec.ts')).toBe(true);
    expect(regex.test('D:\\data\\projects\\imms\\cases\\tc-wo-001-1\\case.spec.ts')).toBe(false);
    expect(regex.test('/data/projects/imms/cases/tc-wo-001/case.spec.ts')).toBe(true);
    expect(regex.test('/data/projects/imms/cases/tc-wo-001-1/case.spec.ts')).toBe(false);
  });

  it('通过接口读取和微调脚本型用例源码，拒绝修改非脚本用例源码或写入空内容', async () => {
    const app = createApp();
    const created = await createScriptCase('imms', {
      name: '工单审批流转',
      startPath: '/BETE03',
      script: SAMPLE_SPEC
    });

    const got = await request(app).get(`/api/projects/imms/cases/${created.key}/script`);
    expect(got.status).toBe(200);
    expect(got.body.script).toBe(SAMPLE_SPEC);

    const updatedSpec = `${SAMPLE_SPEC}\n// manual tweak\n`;
    const put = await request(app)
      .put(`/api/projects/imms/cases/${created.key}/script`)
      .send({ script: updatedSpec });
    expect(put.status).toBe(200);
    expect(put.body.script).toBe(updatedSpec);

    const emptyPut = await request(app)
      .put(`/api/projects/imms/cases/${created.key}/script`)
      .send({ script: '   ' });
    expect(emptyPut.status).toBe(400);

    // 创建普通 visual 用例，尝试直接 PUT script 应被拒绝
    const visual = await request(app).post('/api/projects/imms/cases').send({
      name: '普通录制用例',
      startPath: '/home'
    });
    const visualPut = await request(app)
      .put(`/api/projects/imms/cases/${visual.body.key}/script`)
      .send({ script: SAMPLE_SPEC });
    expect(visualPut.status).toBe(400);
    expect(visualPut.body.message).toContain('仅脚本型用例');
  });
});
