import { normalizeContext, type AssistantMessage } from '@earendil-works/pi-ai';
import type { AiModelConfig } from '../../../../shared/types';
import { DEFAULT_AI_CONFIG } from '../../lib/app-config';
import { badRequest } from '../../lib/http-error';
import { resolveAiModelRuntime } from './pi-model';

export async function testModelConnection(config: AiModelConfig) {
  const { model, streamFn } = resolveAiModelRuntime({ ...DEFAULT_AI_CONFIG, models: [config] });
  const start = Date.now();
  const signal = AbortSignal.timeout(30000);
  // 直接调用模型，不启动导入流程或传入工具。
  let reply: AssistantMessage;
  try {
    const stream = await streamFn(model, normalizeContext({
      messages: [{ role: 'user', content: '请仅回复“你好”。', timestamp: start }]
    }), { maxTokens: 128, signal, maxRetries: 0 });
    reply = await stream.result();
  } catch (error) {
    throw badRequest(connectionError(signal.aborted ? 'timeout' : String(error)));
  }
  if (signal.aborted || reply.stopReason === 'error' || reply.stopReason === 'aborted') {
    throw badRequest(connectionError(signal.aborted ? 'timeout' : reply.errorMessage ?? ''));
  }
  if (reply.stopReason === 'toolUse' || !reply.content.some(part => part.type === 'text' && part.text.trim())) {
    throw badRequest('模型未返回有效文本');
  }
  return { elapsedMs: Date.now() - start };
}

// 上游错误可能包含密钥或请求内容，只返回固定提示。
function connectionError(message: string) {
  if (/timeout|timed out|超时/i.test(message)) return '请求超时，请检查网络或模型服务';
  if (/402|insufficient_quota|balance|余额|额度/i.test(message)) return '账户余额不足或额度已用尽';
  if (/401|invalid.api.key|unauthorized/i.test(message)) return '身份验证失败，请检查 API Key';
  if (/403|forbidden/i.test(message)) return '访问被拒绝，请检查 API Key 和模型权限';
  if (/404|model.not.found|模型不存在/i.test(message)) return '找不到模型或接口，请检查模型 ID 和接口地址';
  if (/429|rate.limit/i.test(message)) return '请求受限，请检查额度或稍后重试';
  if (/fetch failed|connection|ENOTFOUND|ECONN/i.test(message)) return '无法连接，请检查接口地址和网络';
  return '调用失败，请检查提供方、接口地址、模型 ID 和服务状态';
}
