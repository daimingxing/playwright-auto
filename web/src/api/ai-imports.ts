import type {
  AiImportBatchDetail,
  AiImportBatchMeta,
  AiImportItemDetail,
  AiImportPreviewResult,
  RunMode,
  SingleAiImportInput
} from '../../../shared/types';
import { downloadFile, requestJson, resolveApiUrl } from './http';

/**
 * 下载新版单表 Excel 导入模板。
 */
export function downloadAiImportTemplate() {
  return downloadFile('/api/ai-imports/template', 'AI测试用例导入模板.xlsx');
}

/**
 * 上传 Excel 预览解析结果与项目内编号去重情况。
 */
export function previewAiImport(projectKey: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return requestJson<AiImportPreviewResult>(`/api/projects/${encodeURIComponent(projectKey)}/ai-imports/preview`, {
    method: 'POST',
    body: form
  });
}

/**
 * 提交单条自然语言测试用例并立即启动 AI 探索与脚本生成。
 */
export function createSingleAiImport(projectKey: string, input: SingleAiImportInput) {
  return requestJson<AiImportBatchDetail>(`/api/projects/${encodeURIComponent(projectKey)}/ai-imports/single`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

/**
 * 创建 AI 导入批次并立即启动后台串行队列。
 */
export function createAiImportBatch(
  projectKey: string,
  input: { file: File; envKey: string; modelId?: string; mode: RunMode }
) {
  const form = new FormData();
  form.append('file', input.file);
  form.append('envKey', input.envKey);
  if (input.modelId) {
    form.append('modelId', input.modelId);
  }
  form.append('mode', input.mode);

  return requestJson<AiImportBatchDetail>(`/api/projects/${encodeURIComponent(projectKey)}/ai-imports`, {
    method: 'POST',
    body: form
  });
}

/**
 * 获取项目的历史 AI 导入批次列表。
 */
export async function listAiImportBatches(projectKey: string) {
  const data = await requestJson<{ batches: AiImportBatchMeta[] }>(
    `/api/projects/${encodeURIComponent(projectKey)}/ai-imports`
  );
  return data.batches;
}

/**
 * 获取单个导入批次的汇总与条目列表。
 */
export function getAiImportBatchDetail(projectKey: string, batchId: string) {
  return requestJson<AiImportBatchDetail>(
    `/api/projects/${encodeURIComponent(projectKey)}/ai-imports/${encodeURIComponent(batchId)}`
  );
}

/**
 * 获取单条导入用例的完整诊断详情（时间线、截图、原始需求）。
 */
export function getAiImportItemDetail(projectKey: string, batchId: string, itemId: string) {
  return requestJson<AiImportItemDetail>(
    `/api/projects/${encodeURIComponent(projectKey)}/ai-imports/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}`
  );
}

/**
 * 中止运行中的导入批次。
 */
export async function cancelAiImportBatch(projectKey: string, batchId: string) {
  const data = await requestJson<{ batch: AiImportBatchMeta }>(
    `/api/projects/${encodeURIComponent(projectKey)}/ai-imports/${encodeURIComponent(batchId)}/cancel`,
    { method: 'POST' }
  );
  return data.batch;
}

/**
 * 对失败或已中止条目发起单条重试（可附带补充说明、切换模型与指定运行模式）。
 */
export async function retryAiImportItem(
  projectKey: string,
  batchId: string,
  itemId: string,
  input: { extraHint?: string; modelId?: string; mode?: RunMode } = {}
) {
  const data = await requestJson<{ item: AiImportItemDetail }>(
    `/api/projects/${encodeURIComponent(projectKey)}/ai-imports/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}/retry`,
    {
      method: 'POST',
      body: JSON.stringify(input)
    }
  );
  return data.item;
}

/**
 * 生成批次截图附件的可访问地址。
 */
export function getAiImportArtifactUrl(projectKey: string, batchId: string, itemId: string, fileName: string) {
  return resolveApiUrl(
    `/api/projects/${encodeURIComponent(projectKey)}/ai-imports/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}/artifacts/${encodeURIComponent(fileName)}`
  );
}
