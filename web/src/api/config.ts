import type { AiConfigInput, AiConfigView } from '../../../shared/types';
import { requestJson } from './http';

/**
 * 读取脱敏后的 AI 模型配置。
 */
export function getAiConfig() {
  return requestJson<AiConfigView>('/api/config/ai');
}

/**
 * 保存 AI 模型配置到本地配置文件。
 */
export function saveAiConfig(input: AiConfigInput) {
  return requestJson<AiConfigView>('/api/config/ai', {
    method: 'PUT',
    body: JSON.stringify(input)
  });
}
