import type {
  AiFailureCategory,
  AiImportBatchCounts,
  AiImportBatchStatus,
  AiImportItemStatus,
  AiImportItemSummary
} from '../../../../shared/types';

export type TagType = 'info' | 'primary' | 'success' | 'warning' | 'danger';

export function formatBatchStatus(status: AiImportBatchStatus): { label: string; type: TagType } {
  switch (status) {
    case 'running':
      return { label: '执行中', type: 'primary' };
    case 'completed':
      return { label: '已完成', type: 'success' };
    case 'cancelled':
      return { label: '已中止', type: 'warning' };
    case 'failed':
      return { label: '执行失败', type: 'danger' };
    default:
      return { label: status, type: 'info' };
  }
}

export function formatItemStatus(status: AiImportItemStatus): { label: string; type: TagType } {
  switch (status) {
    case 'pending':
      return { label: '排队中', type: 'info' };
    case 'running':
      return { label: '测试中', type: 'primary' };
    case 'passed':
      return { label: '已通过并入库', type: 'success' };
    case 'failed':
      return { label: '未通过', type: 'danger' };
    case 'skipped':
      return { label: '已跳过', type: 'warning' };
    case 'cancelled':
      return { label: '已中止', type: 'info' };
    default:
      return { label: status, type: 'info' };
  }
}

export function formatFailureCategory(category?: AiFailureCategory): { label: string; type: TagType } | null {
  if (!category) {
    return null;
  }
  switch (category) {
    case 'app-bug':
      return { label: '疑似系统缺陷', type: 'danger' };
    case 'case-or-data':
      return { label: '用例或数据问题', type: 'warning' };
    case 'agent-blocked':
      return { label: 'AI 操作受阻', type: 'info' };
    default:
      return null;
  }
}

export function computeBatchProgress(counts: AiImportBatchCounts): number {
  if (counts.total <= 0) {
    return 100;
  }
  const done = counts.passed + counts.failed + counts.skipped + counts.cancelled;
  return Math.min(100, Math.round((done / counts.total) * 100));
}

export function formatDuration(durationMs: number): string {
  if (!durationMs || durationMs <= 0) {
    return '-';
  }
  if (durationMs < 1000) {
    return `${durationMs}ms`;
  }
  const seconds = Math.round(durationMs / 1000);
  if (seconds < 60) {
    return `${seconds} 秒`;
  }
  const mins = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest > 0 ? `${mins} 分 ${rest} 秒` : `${mins} 分钟`;
}

export function formatDateTime(iso?: string): string {
  if (!iso) {
    return '-';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function filterBatchItems(
  items: AiImportItemSummary[],
  statusFilter: AiImportItemStatus | 'all',
  moduleFilter: string
): AiImportItemSummary[] {
  return items.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      return false;
    }
    if (moduleFilter !== 'all' && item.module !== moduleFilter) {
      return false;
    }
    return true;
  });
}
