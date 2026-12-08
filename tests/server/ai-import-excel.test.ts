import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { createScriptCase, deleteCase } from '../../server/src/lib/case-store';
import { createProject } from '../../server/src/lib/project-store';
import { dedupImportRows } from '../../server/src/services/import/dedup';
import { parseAiImportExcel } from '../../server/src/services/import/excel-parser';
import { buildAiImportTemplateBuffer } from '../../server/src/services/import/excel-template';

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

async function buildWorkbookBuffer(
  sheets: Array<{ name: string; rows: Array<Array<string | number | null>> }>
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const row of s.rows) {
      ws.addRow(row);
    }
  }
  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab);
}

describe('Excel 模板导出、宽松解析与项目内去重', () => {
  it('生成的模板可直接重新解析出示例用例', async () => {
    const buffer = await buildAiImportTemplateBuffer();
    const parsed = await parseAiImportExcel(buffer, 'template.xlsx');

    expect(parsed.sheetName).toBe('测试用例');
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.length).toBeGreaterThanOrEqual(2);
    expect(parsed.rows[0].externalId).toBe('TC-DEMO-001');
    expect(parsed.rows[0].entry).toBe('/dzhmpms-imms-f/web/BETE03');
  });

  it('支持宽松表头别名、跳过空行，并收集缺必填项和文件内重号错误', async () => {
    const buffer = await buildWorkbookBuffer([
      {
        name: 'Sheet1',
        rows: [
          ['Case ID', '模块', '标题', 'URL', 'Steps', 'Expected'],
          ['TC-001', '工单', '新增工单', '/web/a', '1. 点击新增', '保存成功'],
          [null, null, null, null, null, null],
          ['TC-002', '工单', '', '/web/b', '1. 点击查询', '展示结果'],
          ['tc-001', '工单', '重复编号用例', '/web/c', '1. 点击删除', '删除成功']
        ]
      }
    ]);

    const parsed = await parseAiImportExcel(buffer, 'custom.xlsx');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].externalId).toBe('TC-001');
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.errors[0]).toMatchObject({ rowNumber: 4 });
    expect(parsed.errors[0].message).toContain('用例名称');
    expect(parsed.errors[1]).toMatchObject({ rowNumber: 5 });
    expect(parsed.errors[1].message).toContain('重复');
  });

  it('按项目内非回收站用例去重，移入回收站后可重新导入', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pw-dedup-'));
    tempDirs.push(root);
    process.env.DATA_ROOT = root;

    await createProject({ name: 'Demo', key: 'demo', baseUrl: 'http://localhost:8082' });
    const created = await createScriptCase('demo', {
      name: '已有工单用例',
      startPath: '/web/BETE03',
      script: "import { test } from '@playwright/test'; test('a', async () => {});",
      caseKey: 'TC-WO-001',
      source: {
        externalId: 'TC-WO-001',
        entry: '/web/BETE03',
        stepsText: '1. 操作',
        expected: '成功'
      }
    });

    const rows = [
      {
        rowNumber: 2,
        externalId: 'TC-WO-001',
        name: '已有工单用例',
        entry: '/web/BETE03',
        stepsText: '1. 操作',
        expected: '成功'
      },
      {
        rowNumber: 3,
        externalId: 'TC-WO-002',
        name: '新工单用例',
        entry: '/web/BETE03',
        stepsText: '1. 操作',
        expected: '成功'
      }
    ];

    const firstCheck = await dedupImportRows('demo', rows);
    expect(firstCheck[0].willSkip).toBe(true);
    expect(firstCheck[0].duplicateCaseKey).toBe(created.key);
    expect(firstCheck[1].willSkip).toBe(false);

    // 移入回收站后再次检测应允许重新执行
    await deleteCase('demo', created.key);
    const secondCheck = await dedupImportRows('demo', rows);
    expect(secondCheck[0].willSkip).toBe(false);
  });
});
