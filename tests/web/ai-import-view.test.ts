import { describe, expect, it } from 'vitest';
import type { AiImportItemSummary } from '../../shared/types';
import { getAiImportArtifactUrl } from '../../web/src/api/ai-imports';
import {
  computeBatchProgress,
  filterBatchItems,
  formatBatchStatus,
  formatDuration,
  formatFailureCategory,
  formatItemStatus
} from '../../web/src/pages/ai-import/ai-import-view';

describe('AI 导入前端视图格式化与筛选', () => {
  it('将批次状态、条目状态与失败归因格式化为自然中文', () => {
    expect(formatBatchStatus('running').label).toBe('执行中');
    expect(formatBatchStatus('completed').label).toBe('已完成');
    expect(formatItemStatus('passed').label).toBe('已通过并入库');
    expect(formatItemStatus('skipped').label).toBe('已跳过');
    expect(formatFailureCategory('app-bug')?.label).toBe('疑似系统缺陷');
    expect(formatFailureCategory('case-or-data')?.label).toBe('用例或数据问题');
    expect(formatFailureCategory('agent-blocked')?.label).toBe('AI 操作受阻');
    expect(formatFailureCategory(undefined)).toBeNull();
  });

  it('正确计算批次进度与耗时展示', () => {
    expect(
      computeBatchProgress({ total: 4, pending: 1, running: 1, passed: 1, failed: 1, skipped: 0, cancelled: 0 })
    ).toBe(50);
    expect(
      computeBatchProgress({ total: 0, pending: 0, running: 0, passed: 0, failed: 0, skipped: 0, cancelled: 0 })
    ).toBe(100);
    expect(formatDuration(0)).toBe('-');
    expect(formatDuration(520)).toBe('520ms');
    expect(formatDuration(12400)).toBe('12 秒');
    expect(formatDuration(125000)).toBe('2 分 5 秒');
  });

  it('支持按状态和所属模块组合筛选条目，并正确构造截图 URL', () => {
    const items: AiImportItemSummary[] = [
      {
        id: 'item-001',
        batchId: 'batch-1',
        rowNumber: 2,
        externalId: 'TC-1',
        module: '工单管理',
        name: '用例1',
        entry: '/a',
        status: 'passed',
        summary: 'ok',
        stepsUsed: 5,
        verifyAttempts: 1,
        durationMs: 1000,
        screenshotCount: 0,
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'item-002',
        batchId: 'batch-1',
        rowNumber: 3,
        externalId: 'TC-2',
        module: '复杂组件',
        name: '用例2',
        entry: '/b',
        status: 'failed',
        failureCategory: 'app-bug',
        summary: 'fail',
        stepsUsed: 6,
        verifyAttempts: 0,
        durationMs: 2000,
        screenshotCount: 1,
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ];

    expect(filterBatchItems(items, 'all', 'all')).toHaveLength(2);
    expect(filterBatchItems(items, 'failed', 'all').map((i) => i.id)).toEqual(['item-002']);
    expect(filterBatchItems(items, 'all', '工单管理').map((i) => i.id)).toEqual(['item-001']);
    expect(filterBatchItems(items, 'passed', '复杂组件')).toHaveLength(0);

    expect(getAiImportArtifactUrl('demo', 'batch-1', 'item-002', 'shot-01.png')).toBe(
      '/api/projects/demo/ai-imports/batch-1/items/item-002/artifacts/shot-01.png'
    );
  });
});
