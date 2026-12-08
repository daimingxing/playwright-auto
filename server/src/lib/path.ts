import { resolve } from 'node:path';
import { getAppConfig } from './app-config';
import {
  assertArtifactFileName,
  assertCaseKey,
  assertImportBatchId,
  assertImportItemId,
  assertProjectKey,
  assertReviewId,
  assertRunId,
  assertWorkId
} from './guard';

/**
 * 获取数据根目录。
 */
export function getDataRoot() {
  return resolve(getAppConfig().server.dataRoot);
}

/**
 * 获取全部项目的根目录。
 */
export function getProjectsRoot() {
  return resolve(getDataRoot(), 'projects');
}

/**
 * 获取单个项目的根目录。
 */
export function getProjectPath(projectKey: string) {
  assertProjectKey(projectKey);
  return resolve(getProjectsRoot(), projectKey);
}

/**
 * 获取单个用例的目录。
 */
export function getCasePath(projectKey: string, caseKey: string) {
  assertCaseKey(caseKey);
  return resolve(getProjectPath(projectKey), 'cases', caseKey);
}

/**
 * 获取回收站中单个用例的目录。
 */
export function getTrashPath(projectKey: string, caseKey: string) {
  assertCaseKey(caseKey);
  return resolve(getProjectPath(projectKey), 'trash', caseKey);
}

/**
 * 获取单次运行的目录。
 */
export function getRunPath(projectKey: string, runId: string) {
  assertRunId(runId);
  return resolve(getProjectPath(projectKey), 'runs', runId);
}

/**
 * 获取实测检查根目录。
 */
export function getPracticalReviewsPath(projectKey: string) {
  return resolve(getProjectPath(projectKey), 'reviews');
}

/**
 * 获取单条实测检查记录目录。
 */
export function getPracticalReviewPath(projectKey: string, reviewId: string) {
  assertReviewId(reviewId);
  return resolve(getPracticalReviewsPath(projectKey), reviewId);
}

/**
 * 获取实测检查临时工作目录。
 */
export function getPracticalReviewWorkPath(projectKey: string, workId: string) {
  assertWorkId(workId);
  return resolve(getPracticalReviewsPath(projectKey), 'work', workId);
}

/**
 * 获取项目的 AI 导入批次根目录。
 */
export function getAiImportsRoot(projectKey: string) {
  return resolve(getProjectPath(projectKey), 'ai-imports');
}

/**
 * 获取单个 AI 导入批次目录。
 */
export function getAiImportBatchPath(projectKey: string, batchId: string) {
  assertImportBatchId(batchId);
  return resolve(getAiImportsRoot(projectKey), batchId);
}

/**
 * 获取单条 AI 导入条目的 JSON 路径。
 */
export function getAiImportItemPath(projectKey: string, batchId: string, itemId: string) {
  assertImportItemId(itemId);
  return resolve(getAiImportBatchPath(projectKey, batchId), 'items', `${itemId}.json`);
}

/**
 * 获取单条 AI 导入条目的工件（截图/临时脚本）目录。
 */
export function getAiImportArtifactDir(projectKey: string, batchId: string, itemId: string) {
  assertImportItemId(itemId);
  return resolve(getAiImportBatchPath(projectKey, batchId), 'artifacts', itemId);
}

/**
 * 获取单条 AI 导入条目的受控截图文件路径。
 */
export function getAiImportArtifactFile(projectKey: string, batchId: string, itemId: string, fileName: string) {
  assertArtifactFileName(fileName);
  return resolve(getAiImportArtifactDir(projectKey, batchId, itemId), fileName);
}
