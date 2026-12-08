import type { StreamFn, ThinkingLevel } from '@earendil-works/pi-agent-core';
import {
  createAssistantMessageEventStream,
  type Api,
  type AssistantMessage,
  type Model,
  type ProviderStreams,
  type SimpleStreamOptions,
  type TranscriptContext
} from '@earendil-works/pi-ai';
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy';
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy';
import { builtinModels } from '@earendil-works/pi-ai/providers/all';
import type { AiConfig, AiModelConfig } from '../../../../shared/types';
import { DEFAULT_AI_CONTEXT_WINDOW, getAppConfig } from '../../lib/app-config';
import { badRequest } from '../../lib/http-error';

export interface ResolvedAiModelRuntime {
  config: AiModelConfig;
  model: Model<Api>;
  apiKey: string;
  thinkingLevel: ThinkingLevel;
  streamFn: StreamFn;
}

const DEFAULT_MAX_TOKENS = 16384;
const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

let cachedBuiltinCatalog: ReturnType<typeof builtinModels> | null = null;

/**
 * 读取内置模型目录（懒初始化缓存）。
 */
function getBuiltinCatalog() {
  if (!cachedBuiltinCatalog) {
    cachedBuiltinCatalog = builtinModels();
  }
  return cachedBuiltinCatalog;
}

/**
 * 按配置与可选模型 ID 解析出 pi-agent-core 可用的运行时模型与流函数。
 */
export function resolveAiModelRuntime(
  aiConfig: AiConfig = getAppConfig().ai,
  requestedModelId?: string
): ResolvedAiModelRuntime {
  const selected = selectAiModelConfig(aiConfig, requestedModelId);
  const apiKey = selected.apiKey.trim();

  if (!apiKey) {
    throw badRequest(`模型“${selected.name}”未配置 API Key，请先在「模型配置」中补充`);
  }

  const builtin = findBuiltinModel(selected.provider, selected.model);
  const hasCustomBaseUrl = Boolean(selected.baseUrl.trim());
  const api = resolveTargetApi(selected.provider, builtin, hasCustomBaseUrl);
  const contextWindow = resolveContextWindow(selected.contextWindow, builtin?.contextWindow);
  const baseUrl = resolveBaseUrl(selected.provider, selected.baseUrl, builtin?.baseUrl);
  const supportsReasoning = builtin ? builtin.reasoning : selected.reasoningEffort !== 'off';
  const thinkingLevel: ThinkingLevel = supportsReasoning ? selected.reasoningEffort : 'off';

  const model: Model<Api> = {
    id: selected.model,
    name: selected.name || selected.model,
    api,
    provider: selected.provider,
    baseUrl,
    reasoning: supportsReasoning,
    input: builtin?.input ?? ['text', 'image'],
    cost: builtin?.cost ?? ZERO_COST,
    contextWindow,
    maxTokens: builtin?.maxTokens ?? DEFAULT_MAX_TOKENS,
    ...(builtin?.compat && !hasCustomBaseUrl ? { compat: builtin.compat } : {})
  };

  const streamFn = createStreamFn(api, apiKey);

  return {
    config: selected,
    model,
    apiKey,
    thinkingLevel,
    streamFn
  };
}

/**
 * 按优先级选择目标模型配置：显式 requestedModelId > defaultModelId > models[0]。
 */
export function selectAiModelConfig(aiConfig: AiConfig, requestedModelId?: string): AiModelConfig {
  if (!aiConfig.models.length) {
    throw badRequest('未配置可用的 AI 模型，请先点击右上角「模型配置」添加模型');
  }

  const trimmedRequested = requestedModelId?.trim();
  if (trimmedRequested) {
    const matched = aiConfig.models.find((item) => item.id === trimmedRequested);
    if (!matched) {
      throw badRequest(`指定的 AI 模型不存在：${trimmedRequested}`);
    }
    return matched;
  }

  if (aiConfig.defaultModelId) {
    const defaultItem = aiConfig.models.find((item) => item.id === aiConfig.defaultModelId);
    if (defaultItem) {
      return defaultItem;
    }
  }

  return aiConfig.models[0];
}

/**
 * 确定上下文长度：模型显式配置 > 内置元数据自带 > 兜底 256k。
 */
export function resolveContextWindow(configured?: number, builtinContextWindow?: number): number {
  if (typeof configured === 'number' && configured >= 1024) {
    return configured;
  }

  if (typeof builtinContextWindow === 'number' && builtinContextWindow >= 1024) {
    return builtinContextWindow;
  }

  return DEFAULT_AI_CONTEXT_WINDOW;
}

/**
 * 在内置目录中查找同名模型元数据，用于继承上下文长度与能力标注。
 */
function findBuiltinModel(provider: string, modelId: string): Model<Api> | undefined {
  try {
    return getBuiltinCatalog().getModel(provider, modelId);
  } catch {
    return undefined;
  }
}

/**
 * 确定 pi-ai 协议类型：自定义 OpenAI 兼容网关统一走 openai-completions。
 */
function resolveTargetApi(provider: string, builtin: Model<Api> | undefined, hasCustomBaseUrl: boolean): Api {
  const normalized = provider.trim().toLowerCase();

  if (normalized === 'anthropic') {
    return 'anthropic-messages';
  }

  if (normalized === 'google' || normalized === 'gemini') {
    return 'google-generative-ai';
  }

  if (!hasCustomBaseUrl && builtin && isSupportedApi(builtin.api)) {
    return builtin.api;
  }

  return 'openai-completions';
}

function isSupportedApi(api: Api): boolean {
  return (
    api === 'openai-completions' ||
    api === 'openai-responses' ||
    api === 'anthropic-messages' ||
    api === 'google-generative-ai'
  );
}

/**
 * 解析最终请求地址：优先用户配置的 baseUrl，否则按 provider 回退官方默认地址。
 */
function resolveBaseUrl(provider: string, configuredBaseUrl: string, builtinBaseUrl?: string): string {
  const trimmed = configuredBaseUrl.trim().replace(/\/+$/, '');
  if (trimmed) {
    return trimmed;
  }

  if (builtinBaseUrl) {
    return builtinBaseUrl;
  }

  const normalized = provider.trim().toLowerCase();
  if (normalized === 'anthropic') {
    return 'https://api.anthropic.com';
  }
  if (normalized === 'google' || normalized === 'gemini') {
    return 'https://generativelanguage.googleapis.com/v1beta';
  }
  if (normalized === 'deepseek') {
    return 'https://api.deepseek.com';
  }
  if (normalized === 'openrouter') {
    return 'https://openrouter.ai/api/v1';
  }

  return 'https://api.openai.com/v1';
}

/**
 * 按协议构造满足 pi-agent-core 契约的 StreamFn，将同步异常封装为错误事件流。
 */
function createStreamFn(api: Api, fallbackApiKey: string): StreamFn {
  const providerApi = resolveApiAdapter(api);

  return (model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions) => {
    try {
      return providerApi.streamSimple(model, context, {
        ...options,
        apiKey: options?.apiKey || fallbackApiKey
      });
    } catch (error) {
      return createErrorEventStream(model, error);
    }
  };
}

function resolveApiAdapter(api: Api): ProviderStreams {
  switch (api) {
    case 'anthropic-messages':
      return anthropicMessagesApi();
    case 'google-generative-ai':
      return googleGenerativeAIApi();
    case 'openai-responses':
      return openAIResponsesApi();
    default:
      return openAICompletionsApi();
  }
}

function createErrorEventStream(model: Model<Api>, error: unknown) {
  const stream = createAssistantMessageEventStream();
  const message = error instanceof Error ? error.message : String(error);
  const errorMessage: AssistantMessage = {
    role: 'assistant',
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    },
    stopReason: 'error',
    errorMessage: message,
    timestamp: Date.now()
  };

  stream.push({ type: 'error', reason: 'error', error: errorMessage });
  stream.end(errorMessage);
  return stream;
}
