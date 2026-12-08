import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getProjectPath } from '../../lib/path';

const PROJECT_AI_PROMPT_FILE = 'ai-prompt.md';

/**
 * 获取项目级 AI 提示词文件的绝对路径（仅开发者在本地维护，不向前端开放写入）。
 */
export function getProjectAiPromptPath(projectKey: string): string {
  return join(getProjectPath(projectKey), PROJECT_AI_PROMPT_FILE);
}

/**
 * 读取项目级 AI 提示词；文件不存在或为空时返回空字符串。
 */
export async function readProjectAiPrompt(projectKey: string): Promise<string> {
  const filePath = getProjectAiPromptPath(projectKey);
  if (!existsSync(filePath)) {
    return '';
  }

  const content = await readFile(filePath, 'utf8');
  return content.trim();
}
