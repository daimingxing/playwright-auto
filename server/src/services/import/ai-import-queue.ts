import type {
  AiCaseRunResult,
  AiImportBatchMeta,
  AiImportItemDetail,
  AiTimelineEvent,
  RunMode
} from '../../../../shared/types';
import {
  countBatchItems,
  getAiImportBatchMeta,
  getAiImportItemDetail,
  listAiImportItemDetails,
  saveAiImportItemDetail,
  updateAiImportBatchMeta
} from '../../lib/ai-import-store';
import { badRequest } from '../../lib/http-error';
import { getAiImportArtifactDir } from '../../lib/path';
import { runAiCase, type RunAiCaseOptions } from '../ai/case-agent-runner';
import { dedupImportRows } from './dedup';

export type CaseRunnerFn = (options: RunAiCaseOptions) => Promise<AiCaseRunResult>;

export interface RetryImportItemOptions {
  extraHint?: string;
  modelId?: string;
  mode?: RunMode;
}

interface ActiveBatchControl {
  cancelled: boolean;
  currentItemAbort?: AbortController;
}

/**
 * AI 批量导入后台单发串行调度器。
 * 同一项目一次仅执行一条用例（数据结构保留 module 字段，便于后续扩展跨模块并行）。
 */
export class AiImportQueueManager {
  private readonly projectChains = new Map<string, Promise<void>>();
  private readonly batchControls = new Map<string, ActiveBatchControl>();

  constructor(private readonly runCaseFn: CaseRunnerFn = runAiCase) {}

  /**
   * 将批次中的待执行条目加入项目串行队列后台运行。
   */
  enqueueBatch(projectKey: string, batchId: string): void {
    const key = this.batchKey(projectKey, batchId);
    const control: ActiveBatchControl = { cancelled: false };
    this.batchControls.set(key, control);

    this.scheduleProjectTask(projectKey, async () => {
      try {
        await this.executeBatchLoop(projectKey, batchId, control);
      } finally {
        if (this.batchControls.get(key) === control) {
          this.batchControls.delete(key);
        }
      }
    });
  }

  /**
   * 中止指定批次：中断当前运行条目，并将剩余 pending 条目标记为 cancelled。
   */
  async cancelBatch(projectKey: string, batchId: string, reason = '已手动中止'): Promise<AiImportBatchMeta> {
    const key = this.batchKey(projectKey, batchId);
    const control = this.batchControls.get(key);
    if (control) {
      control.cancelled = true;
      control.currentItemAbort?.abort();
    }

    const items = await listAiImportItemDetails(projectKey, batchId);
    const now = new Date().toISOString();
    for (const item of items) {
      if (item.status === 'pending') {
        await saveAiImportItemDetail(projectKey, batchId, {
          ...item,
          status: 'cancelled',
          summary: reason,
          updatedAt: now
        });
      }
    }

    const refreshed = await listAiImportItemDetails(projectKey, batchId);
    return updateAiImportBatchMeta(projectKey, batchId, {
      status: 'cancelled',
      cancelReason: reason,
      finishedAt: now,
      counts: countBatchItems(refreshed)
    });
  }

  /**
   * 对失败或已中止的单条用例发起重试（可附带一句补充说明或切换模型）。
   */
  async retryItem(
    projectKey: string,
    batchId: string,
    itemId: string,
    options: RetryImportItemOptions = {}
  ): Promise<AiImportItemDetail> {
    const batch = await getAiImportBatchMeta(projectKey, batchId);
    const item = await getAiImportItemDetail(projectKey, batchId, itemId);

    if (item.status !== 'failed' && item.status !== 'cancelled') {
      throw badRequest('仅失败或已中止的条目支持发起单条重试');
    }

    const nextInput = {
      ...item.input,
      extraHint: options.extraHint?.trim() || undefined
    };
    const resetItem = await saveAiImportItemDetail(projectKey, batchId, {
      ...item,
      input: nextInput,
      status: 'pending',
      failureCategory: undefined,
      summary: '等待单条重试执行',
      stepsUsed: 0,
      verifyAttempts: 0,
      durationMs: 0,
      screenshots: [],
      timeline: [],
      specCode: undefined
    });

    await updateAiImportBatchMeta(projectKey, batchId, {
      status: 'running',
      finishedAt: undefined,
      cancelReason: undefined
    });

    const key = this.batchKey(projectKey, batchId);
    const control: ActiveBatchControl = { cancelled: false };
    this.batchControls.set(key, control);

    const modelId = options.modelId?.trim() || batch.modelId;
    const modeOverride = options.mode;

    this.scheduleProjectTask(projectKey, async () => {
      try {
        await this.executeSingleItem(projectKey, batchId, itemId, modelId, control, modeOverride);
        await this.finalizeBatchStatus(projectKey, batchId, control.cancelled);
      } finally {
        if (this.batchControls.get(key) === control) {
          this.batchControls.delete(key);
        }
      }
    });

    return resetItem;
  }

  /**
   * 等待指定项目的当前队列任务全部排空（主要用于测试）。
   */
  async waitForProjectIdle(projectKey: string): Promise<void> {
    const chain = this.projectChains.get(projectKey);
    if (chain) {
      await chain;
    }
  }

  private scheduleProjectTask(projectKey: string, task: () => Promise<void>) {
    const previous = this.projectChains.get(projectKey) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(task)
      .catch(() => {});
    this.projectChains.set(projectKey, next);

    void next.finally(() => {
      if (this.projectChains.get(projectKey) === next) {
        this.projectChains.delete(projectKey);
      }
    });
  }

  private async executeBatchLoop(projectKey: string, batchId: string, control: ActiveBatchControl) {
    const batch = await getAiImportBatchMeta(projectKey, batchId);
    const items = await listAiImportItemDetails(projectKey, batchId);

    for (const item of items) {
      if (item.status !== 'pending') {
        continue;
      }

      if (control.cancelled) {
        await saveAiImportItemDetail(projectKey, batchId, {
          ...item,
          status: 'cancelled',
          summary: '批次已中止'
        });
        continue;
      }

      await this.executeSingleItem(projectKey, batchId, item.id, batch.modelId, control);
    }

    await this.finalizeBatchStatus(projectKey, batchId, control.cancelled);
  }

  private async executeSingleItem(
    projectKey: string,
    batchId: string,
    itemId: string,
    modelId: string,
    control: ActiveBatchControl,
    modeOverride?: RunMode
  ) {
    const batch = await getAiImportBatchMeta(projectKey, batchId);
    const current = await getAiImportItemDetail(projectKey, batchId, itemId);

    if (control.cancelled || current.status !== 'pending') {
      return;
    }

    // 执行前再次做项目内去重，防止连续提交两批相同文件时重复执行并重复入库
    const [rechecked] = await dedupImportRows(projectKey, [{ ...current.input, rowNumber: current.rowNumber }]);
    if (rechecked?.willSkip) {
      await saveAiImportItemDetail(projectKey, batchId, {
        ...current,
        status: 'skipped',
        existingCaseKey: rechecked.duplicateCaseKey,
        summary: `项目中已存在正式用例（${rechecked.duplicateCaseKey}），已自动跳过`
      });
      return;
    }

    const abortController = new AbortController();
    control.currentItemAbort = abortController;

    const liveTimeline: AiTimelineEvent[] = [];
    const liveScreenshots: string[] = [];

    let workingItem = await saveAiImportItemDetail(projectKey, batchId, {
      ...current,
      status: 'running',
      summary: 'AI 正在浏览器中探索并验证用例...',
      timeline: liveTimeline,
      screenshots: liveScreenshots
    });

    const artifactDir = getAiImportArtifactDir(projectKey, batchId, itemId);
    let persistQueue = Promise.resolve();

    const enqueueLiveSave = (event: AiTimelineEvent) => {
      liveTimeline.push(event);
      if (event.screenshotFile && !liveScreenshots.includes(event.screenshotFile)) {
        liveScreenshots.push(event.screenshotFile);
      }
      const snapshot: AiImportItemDetail = {
        ...workingItem,
        timeline: [...liveTimeline],
        screenshots: [...liveScreenshots],
        summary: event.title
      };
      persistQueue = persistQueue
        .then(() => saveAiImportItemDetail(projectKey, batchId, snapshot).then(() => {}))
        .catch(() => {});
    };

    try {
      const effectiveMode = modeOverride ?? batch.mode;
      const result = await this.runCaseFn({
        projectKey,
        envKey: batch.envKey,
        modelId,
        headless: effectiveMode !== 'headed',
        batchId,
        artifactDir,
        caseInput: current.input,
        signal: abortController.signal,
        onEvent: enqueueLiveSave
      });

      await persistQueue;

      const finalStatus =
        result.status === 'passed' ? 'passed' : result.status === 'aborted' ? 'cancelled' : 'failed';

      workingItem = await saveAiImportItemDetail(projectKey, batchId, {
        ...workingItem,
        status: finalStatus,
        caseKey: result.caseKey,
        failureCategory: result.failureCategory,
        summary: result.summary,
        stepsUsed: result.stepsUsed,
        verifyAttempts: result.verifyAttempts,
        durationMs: result.durationMs,
        detectedUiFrameworks: result.detectedUiFrameworks,
        screenshots: result.screenshots,
        timeline: result.timeline,
        specCode: result.specCode
      });
    } catch (error) {
      await persistQueue;
      const message = error instanceof Error ? error.message : String(error);
      await saveAiImportItemDetail(projectKey, batchId, {
        ...workingItem,
        status: control.cancelled ? 'cancelled' : 'failed',
        failureCategory: control.cancelled ? undefined : 'agent-blocked',
        summary: control.cancelled ? '批次已中止' : `执行异常：${message}`,
        timeline: [...liveTimeline],
        screenshots: [...liveScreenshots]
      });
    } finally {
      if (control.currentItemAbort === abortController) {
        control.currentItemAbort = undefined;
      }
    }
  }

  private async finalizeBatchStatus(projectKey: string, batchId: string, cancelled: boolean) {
    const items = await listAiImportItemDetails(projectKey, batchId);
    const counts = countBatchItems(items);
    const now = new Date().toISOString();

    if (counts.running > 0 || counts.pending > 0) {
      await updateAiImportBatchMeta(projectKey, batchId, { counts });
      return;
    }

    const status = cancelled ? 'cancelled' : 'completed';
    await updateAiImportBatchMeta(projectKey, batchId, {
      status,
      counts,
      finishedAt: now
    });
  }

  private batchKey(projectKey: string, batchId: string): string {
    return `${projectKey}::${batchId}`;
  }
}

export const aiImportQueue = new AiImportQueueManager();
