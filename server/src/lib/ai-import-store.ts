import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type {
  AiImportBatchCounts,
  AiImportBatchDetail,
  AiImportBatchMeta,
  AiImportItemDetail,
  AiImportItemSummary,
  AiImportPreviewItem,
  RunMode
} from '../../../shared/types';
import { ensureDir, readJson, writeJson } from './fs';
import { notFound } from './http-error';
import {
  getAiImportArtifactDir,
  getAiImportBatchPath,
  getAiImportItemPath,
  getAiImportsRoot,
  getProjectsRoot
} from './path';

export interface CreateAiImportBatchInput {
  projectKey: string;
  fileName: string;
  envKey: string;
  envBaseUrl: string;
  modelId: string;
  modelName: string;
  mode: RunMode;
  items: AiImportPreviewItem[];
}

/**
 * 计算批次内各状态条目汇总数。
 */
export function countBatchItems(items: Pick<AiImportItemSummary, 'status'>[]): AiImportBatchCounts {
  const counts: AiImportBatchCounts = {
    total: items.length,
    pending: 0,
    running: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0
  };

  for (const item of items) {
    counts[item.status] += 1;
  }

  return counts;
}

/**
 * 将单条详情裁剪为列表摘要结构。
 */
export function toAiImportItemSummary(item: AiImportItemDetail): AiImportItemSummary {
  return {
    id: item.id,
    batchId: item.batchId,
    rowNumber: item.rowNumber,
    externalId: item.externalId,
    module: item.module,
    name: item.name,
    entry: item.entry,
    status: item.status,
    caseKey: item.caseKey,
    existingCaseKey: item.existingCaseKey,
    failureCategory: item.failureCategory,
    summary: item.summary,
    stepsUsed: item.stepsUsed,
    verifyAttempts: item.verifyAttempts,
    durationMs: item.durationMs,
    screenshotCount: item.screenshots.length,
    detectedUiFrameworks: item.detectedUiFrameworks,
    updatedAt: item.updatedAt
  };
}

/**
 * 创建新的 AI 导入批次及其所有条目落盘文件。
 */
export async function createAiImportBatch(input: CreateAiImportBatchInput): Promise<AiImportBatchDetail> {
  const now = new Date().toISOString();
  const batchId = createBatchId();
  const batchPath = getAiImportBatchPath(input.projectKey, batchId);
  const itemsDir = join(batchPath, 'items');
  await ensureDir(itemsDir);
  await ensureDir(join(batchPath, 'artifacts'));

  const itemDetails: AiImportItemDetail[] = [];

  for (let index = 0; index < input.items.length; index += 1) {
    const preview = input.items[index];
    const itemId = `item-${String(index + 1).padStart(3, '0')}`;
    const detail: AiImportItemDetail = {
      id: itemId,
      batchId,
      rowNumber: preview.rowNumber,
      externalId: preview.externalId,
      module: preview.module?.trim() || '未分组',
      name: preview.name,
      entry: preview.entry,
      status: preview.willSkip ? 'skipped' : 'pending',
      existingCaseKey: preview.duplicateCaseKey,
      summary: preview.willSkip
        ? `项目中已存在正式用例（${preview.duplicateCaseKey}），已自动跳过`
        : '等待排队执行',
      stepsUsed: 0,
      verifyAttempts: 0,
      durationMs: 0,
      screenshotCount: 0,
      updatedAt: now,
      input: {
        externalId: preview.externalId,
        module: preview.module,
        name: preview.name,
        entry: preview.entry,
        precondition: preview.precondition,
        stepsText: preview.stepsText,
        testData: preview.testData,
        expected: preview.expected,
        note: preview.note
      },
      screenshots: [],
      timeline: []
    };

    await writeJson(getAiImportItemPath(input.projectKey, batchId, itemId), detail);
    await ensureDir(getAiImportArtifactDir(input.projectKey, batchId, itemId));
    itemDetails.push(detail);
  }

  const counts = countBatchItems(itemDetails);
  const hasRunnable = counts.pending > 0;
  const batch: AiImportBatchMeta = {
    id: batchId,
    projectKey: input.projectKey,
    fileName: input.fileName,
    envKey: input.envKey,
    envBaseUrl: input.envBaseUrl,
    modelId: input.modelId,
    modelName: input.modelName,
    mode: input.mode,
    status: hasRunnable ? 'running' : 'completed',
    counts,
    createdAt: now,
    updatedAt: now,
    ...(hasRunnable ? {} : { finishedAt: now })
  };

  await writeJson(join(batchPath, 'batch.json'), batch);

  return {
    batch,
    items: itemDetails.map(toAiImportItemSummary)
  };
}

/**
 * 读取项目内所有 AI 导入批次，按创建时间倒序排列。
 */
export async function listAiImportBatches(projectKey: string): Promise<AiImportBatchMeta[]> {
  const root = getAiImportsRoot(projectKey);
  if (!existsSync(root)) {
    return [];
  }

  const names = await readdir(root);
  const batches: AiImportBatchMeta[] = [];

  for (const name of names) {
    const metaPath = join(root, name, 'batch.json');
    if (!existsSync(metaPath)) {
      continue;
    }
    try {
      batches.push(await readJson<AiImportBatchMeta>(metaPath));
    } catch {
      // 跳过损坏的批次元数据
    }
  }

  return batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * 读取单个 AI 导入批次元数据。
 */
export async function getAiImportBatchMeta(projectKey: string, batchId: string): Promise<AiImportBatchMeta> {
  const metaPath = join(getAiImportBatchPath(projectKey, batchId), 'batch.json');
  if (!existsSync(metaPath)) {
    throw notFound('导入批次不存在');
  }
  return readJson<AiImportBatchMeta>(metaPath);
}

/**
 * 读取批次详情及所有条目摘要（按条目顺序排序）。
 */
export async function getAiImportBatchDetail(projectKey: string, batchId: string): Promise<AiImportBatchDetail> {
  const batch = await getAiImportBatchMeta(projectKey, batchId);
  const items = await listAiImportItemDetails(projectKey, batchId);
  return {
    batch,
    items: items.map(toAiImportItemSummary)
  };
}

/**
 * 读取批内所有条目完整详情。
 */
export async function listAiImportItemDetails(projectKey: string, batchId: string): Promise<AiImportItemDetail[]> {
  const itemsDir = join(getAiImportBatchPath(projectKey, batchId), 'items');
  if (!existsSync(itemsDir)) {
    return [];
  }

  const files = (await readdir(itemsDir)).filter((name) => name.endsWith('.json')).sort();
  const details = await Promise.all(
    files.map((file) => readJson<AiImportItemDetail>(join(itemsDir, file)))
  );
  return details.sort((a, b) => a.rowNumber - b.rowNumber || a.id.localeCompare(b.id));
}

/**
 * 读取单条导入条目详情（含时间线与截图列表）。
 */
export async function getAiImportItemDetail(
  projectKey: string,
  batchId: string,
  itemId: string
): Promise<AiImportItemDetail> {
  const itemPath = getAiImportItemPath(projectKey, batchId, itemId);
  if (!existsSync(itemPath)) {
    throw notFound('导入条目不存在');
  }
  return readJson<AiImportItemDetail>(itemPath);
}

/**
 * 写回单条导入条目并同步刷新批次统计计数。
 */
export async function saveAiImportItemDetail(
  projectKey: string,
  batchId: string,
  item: AiImportItemDetail
): Promise<AiImportItemDetail> {
  const nextItem: AiImportItemDetail = {
    ...item,
    screenshotCount: item.screenshots.length,
    updatedAt: new Date().toISOString()
  };

  await writeJson(getAiImportItemPath(projectKey, batchId, item.id), nextItem);
  await syncBatchCounts(projectKey, batchId);
  return nextItem;
}

/**
 * 更新批次元数据（如状态、结束时间、取消原因）。
 */
export async function updateAiImportBatchMeta(
  projectKey: string,
  batchId: string,
  patch: Partial<Pick<AiImportBatchMeta, 'status' | 'finishedAt' | 'cancelReason' | 'counts'>>
): Promise<AiImportBatchMeta> {
  const current = await getAiImportBatchMeta(projectKey, batchId);
  const next: AiImportBatchMeta = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  };
  await writeJson(join(getAiImportBatchPath(projectKey, batchId), 'batch.json'), next);
  return next;
}

/**
 * 根据当前磁盘上的条目重新同步批次统计计数。
 */
export async function syncBatchCounts(projectKey: string, batchId: string): Promise<AiImportBatchMeta> {
  const items = await listAiImportItemDetails(projectKey, batchId);
  return updateAiImportBatchMeta(projectKey, batchId, {
    counts: countBatchItems(items)
  });
}

/**
 * 服务启动恢复：把上次服务异常重启时遗留的 running / pending 批次及条目标记为已中止。
 */
export async function recoverInterruptedImportBatches(): Promise<number> {
  const projectsRoot = getProjectsRoot();
  if (!existsSync(projectsRoot)) {
    return 0;
  }

  let recoveredCount = 0;
  const projectDirs = await readdir(projectsRoot);
  const now = new Date().toISOString();

  for (const projectKey of projectDirs) {
    const importsRoot = join(projectsRoot, projectKey, 'ai-imports');
    if (!existsSync(importsRoot)) {
      continue;
    }

    const batchIds = await readdir(importsRoot);
    for (const batchId of batchIds) {
      const metaPath = join(importsRoot, batchId, 'batch.json');
      if (!existsSync(metaPath)) {
        continue;
      }

      let meta: AiImportBatchMeta;
      try {
        meta = await readJson<AiImportBatchMeta>(metaPath);
      } catch {
        continue;
      }

      if (meta.status !== 'running') {
        continue;
      }

      const items = await listAiImportItemDetails(projectKey, batchId);
      for (const item of items) {
        if (item.status === 'running' || item.status === 'pending') {
          const updated: AiImportItemDetail = {
            ...item,
            status: 'cancelled',
            summary: '服务重启中断，可发起单条重试',
            updatedAt: now
          };
          await writeJson(getAiImportItemPath(projectKey, batchId, item.id), updated);
        }
      }

      const refreshedItems = await listAiImportItemDetails(projectKey, batchId);
      await updateAiImportBatchMeta(projectKey, batchId, {
        status: 'cancelled',
        cancelReason: '服务重启中断',
        finishedAt: now,
        counts: countBatchItems(refreshedItems)
      });
      recoveredCount += 1;
    }
  }

  return recoveredCount;
}

function createBatchId(): string {
  const now = new Date();
  const pad = (num: number, len = 2) => String(num).padStart(len, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join('');
  return `batch-${stamp}-${randomBytes(3).toString('hex')}`;
}
