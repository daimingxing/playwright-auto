import { badRequest } from './http-error';

const projectKeyPattern = /^[a-z][a-z0-9-]{1,40}$/;
const caseKeyPattern = /^[a-z][a-z0-9-]{1,80}$/;
const runIdPattern = /^(\d{14}|\d{17})$/;
const reviewIdPattern = /^[a-z0-9-]{1,80}$/;
const workIdPattern = /^[a-f0-9-]{36}$/;
const importBatchIdPattern = /^[a-zA-Z0-9_-]{4,80}$/;
const importItemIdPattern = /^[a-zA-Z0-9_-]{2,80}$/;
const artifactFilePattern = /^[a-zA-Z0-9._-]{1,120}$/;

/**
 * 校验项目标识。
 */
export function assertProjectKey(value: string) {
  assertText(value, projectKeyPattern, '项目标识不合法');
}

/**
 * 校验用例标识。
 */
export function assertCaseKey(value: string) {
  assertText(value, caseKeyPattern, '用例标识不合法');
}

/**
 * 校验运行标识。
 */
export function assertRunId(value: string) {
  assertText(value, runIdPattern, '运行标识不合法');
}

/**
 * 校验实测检查标识。
 */
export function assertReviewId(value: string) {
  assertText(value, reviewIdPattern, '实测检查标识不合法');
}

/**
 * 校验实测检查临时目录标识。
 */
export function assertWorkId(value: string) {
  assertText(value, workIdPattern, '实测检查临时目录标识不合法');
}

/**
 * 校验 AI 导入批次标识。
 */
export function assertImportBatchId(value: string) {
  assertText(value, importBatchIdPattern, '导入批次标识不合法');
}

/**
 * 校验 AI 导入条目标识。
 */
export function assertImportItemId(value: string) {
  assertText(value, importItemIdPattern, '导入条目标识不合法');
}

/**
 * 校验导入工件文件名，防止路径遍历。
 */
export function assertArtifactFileName(value: string) {
  if (!artifactFilePattern.test(value) || value.includes('..')) {
    throw badRequest('附件文件名不合法');
  }
}

/**
 * 按正则校验路径参数。
 */
function assertText(value: string, pattern: RegExp, message: string) {
  if (!pattern.test(value)) {
    throw badRequest(message);
  }
}
