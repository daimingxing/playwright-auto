import type { AiImportPreviewItem } from '../../../../shared/types';
import { listCases } from '../../lib/case-store';
import type { ParsedExcelRow } from './excel-parser';

/**
 * 将外部用例编号规范化为与 case-store 一致的 caseKey 候选格式，用于去重比对。
 */
export function normalizeExternalCaseKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

  if (!cleaned) {
    return '';
  }

  return /^[a-z]/.test(cleaned) ? cleaned : `case-${cleaned}`.slice(0, 80);
}

/**
 * 比对目标项目当前非回收站正式用例，标记已存在并应自动跳过的导入条目。
 */
export async function dedupImportRows(projectKey: string, rows: ParsedExcelRow[]): Promise<AiImportPreviewItem[]> {
  const existingCases = await listCases(projectKey);
  const byExternalId = new Map<string, string>();
  const byCaseKey = new Map<string, string>();

  for (const item of existingCases) {
    byCaseKey.set(item.key.toLowerCase(), item.key);
    const extId = item.source?.externalId?.trim();
    if (extId) {
      byExternalId.set(extId.toLowerCase(), item.key);
    }
  }

  return rows.map((row) => {
    const matchedKey =
      byExternalId.get(row.externalId.trim().toLowerCase()) ??
      byCaseKey.get(normalizeExternalCaseKey(row.externalId));

    return {
      ...row,
      duplicateCaseKey: matchedKey,
      willSkip: Boolean(matchedKey)
    };
  });
}
