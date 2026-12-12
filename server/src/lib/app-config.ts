import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type {
  AiConfig,
  AiConfigInput,
  AiConfigView,
  AiModelConfig,
  AiModelConfigView,
  AiReasoningEffort,
  FullAppConfig
} from '../../../shared/types';
import { badRequest } from './http-error';

export const DEFAULT_AI_CONTEXT_WINDOW = 256000;

export const DEFAULT_AI_CONFIG: AiConfig = {
  defaultModelId: '',
  maxSteps: 40,
  caseTimeoutMs: 300000,
  models: []
};

const DEFAULT_AI_MODEL_PROVIDER = 'openai';
const DEFAULT_AI_REASONING_EFFORT: AiReasoningEffort = 'high';

const DEFAULT_CONFIG: FullAppConfig = {
  server: {
    port: 3001,
    dataRoot: 'data',
    corsOrigins: ['http://localhost:5177', 'http://127.0.0.1:5177']
  },
  web: {
    origin: 'http://localhost:5177',
    apiBase: ''
  },
  runner: {
    headlessWorkers: 4,
    headedWorkers: 1,
    maxWorkers: 8
  },
  browser: {
    openTimeoutMs: 30000
  },
  steps: {
    timeouts: {
      navigation: 20000,
      action: 2000,
      wait: 1000
    }
  },
  ai: DEFAULT_AI_CONFIG
};

const reasoningEffortSchema = z.enum(['off', 'low', 'medium', 'high']);

const saveAiModelSchema = z.object({
  id: z.string().trim().min(1, '模型配置 ID 不能为空'),
  name: z.string().trim().optional(),
  provider: z.string().trim().optional(),
  baseUrl: z.string().trim().optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  model: z.string().trim().min(1, '模型 ID 不能为空'),
  reasoningEffort: reasoningEffortSchema.optional(),
  contextWindow: z.union([z.number().int().min(1024).max(2000000), z.null()]).optional()
});

const saveAiConfigSchema = z.object({
  defaultModelId: z.string().trim().optional(),
  maxSteps: z.number().int().min(1).max(200).optional(),
  caseTimeoutMs: z.number().int().min(10000).max(1800000).optional(),
  models: z.array(saveAiModelSchema)
});

/**
 * 获取当前应用配置，环境变量优先于配置文件。
 */
export function getAppConfig(): FullAppConfig {
  const file = readConfigFile();
  const maxWorkers = intField(DEFAULT_CONFIG.runner.maxWorkers, 1, 64).parse(
    envOrFile('PLAYWRIGHT_AUTO_MAX_WORKERS', getValue(file, 'runner', 'maxWorkers'))
  );
  const schema = createConfigSchema(maxWorkers);
  const config = schema.parse({
    server: {
      port: envOrFile('PORT', getValue(file, 'server', 'port')),
      dataRoot: envOrFile('DATA_ROOT', getValue(file, 'server', 'dataRoot')),
      corsOrigins: envOrFile('PLAYWRIGHT_AUTO_CORS_ORIGINS', getValue(file, 'server', 'corsOrigins'))
    },
    web: {
      origin: getValue(file, 'web', 'origin'),
      apiBase: envOrFile('VITE_API_BASE', getValue(file, 'web', 'apiBase'))
    },
    runner: {
      headlessWorkers: envOrFile('PLAYWRIGHT_AUTO_HEADLESS_WORKERS', getValue(file, 'runner', 'headlessWorkers')),
      headedWorkers: envOrFile('PLAYWRIGHT_AUTO_HEADED_WORKERS', getValue(file, 'runner', 'headedWorkers')),
      maxWorkers
    },
    browser: {
      openTimeoutMs: getValue(file, 'browser', 'openTimeoutMs')
    },
    steps: {
      timeouts: {
        navigation: getValue(file, 'steps', 'timeouts', 'navigation'),
        action: getValue(file, 'steps', 'timeouts', 'action'),
        wait: getValue(file, 'steps', 'timeouts', 'wait')
      }
    }
  });

  config.server.corsOrigins = Array.from(new Set([
    ...DEFAULT_CONFIG.server.corsOrigins,
    config.web.origin,
    ...config.server.corsOrigins
  ]));

  return {
    ...config,
    ai: parseAiConfig(getValue(file, 'ai'))
  };
}

/**
 * 读取脱敏后的 AI 模型配置视图，供前端展示与编辑。
 */
export function getAiConfigView(): AiConfigView {
  return toAiConfigView(getAppConfig().ai);
}

function buildAiModel(item: z.infer<typeof saveAiModelSchema>, previousKey: string): AiModelConfig {
  const baseUrl = normalizeBaseUrl(item.baseUrl ?? '');
  const apiKey = resolveNextApiKey(item, previousKey);
  const nextModel: AiModelConfig = {
    id: item.id,
    name: item.name || item.model,
    provider: item.provider || DEFAULT_AI_MODEL_PROVIDER,
    baseUrl,
    apiKey,
    model: item.model,
    reasoningEffort: item.reasoningEffort ?? DEFAULT_AI_REASONING_EFFORT
  };

  if (typeof item.contextWindow === 'number') {
    nextModel.contextWindow = item.contextWindow;
  }

  return nextModel;
}

export function resolveTestModel(input: unknown): AiModelConfig {
  const item = saveAiModelSchema.parse(input);
  const previous = getAppConfig().ai.models.find((model) => model.id === item.id);
  const draft = buildAiModel(item, previous?.apiKey ?? '');
  // 禁止将已保存的密钥转发到草稿指定的新地址。
  if (previous && draft.apiKey && !item.apiKey?.trim() &&
      (draft.provider !== previous.provider || draft.baseUrl !== previous.baseUrl)) {
    throw badRequest('提供方或接口地址已更改，请重新输入 API Key 后测试');
  }
  return draft;
}

/**
 * 合并保存 AI 模型配置到 playwright-auto.config.json，不影响其它配置段。
 */
export function saveAiConfig(input: AiConfigInput): AiConfigView {
  const parsed = saveAiConfigSchema.parse(input);
  const configPath = resolveConfigPath();
  const rawFile = existsSync(configPath) ? readConfigFileRecord(configPath) : createDefaultFileObject();
  const existingAi = parseAiConfig(rawFile.ai);
  const existingKeyById = new Map(existingAi.models.map((item) => [item.id, item.apiKey]));
  const seenIds = new Set<string>();

  const models: AiModelConfig[] = parsed.models.map((item) => {
    if (seenIds.has(item.id)) {
      throw badRequest(`模型配置 ID 重复：${item.id}`);
    }
    seenIds.add(item.id);

    return buildAiModel(item, existingKeyById.get(item.id) ?? '');
  });

  const requestedDefaultId = parsed.defaultModelId ?? existingAi.defaultModelId;
  const defaultModelId = resolveDefaultModelId(requestedDefaultId, models);
  const nextAi: AiConfig = {
    defaultModelId,
    maxSteps: parsed.maxSteps ?? existingAi.maxSteps,
    caseTimeoutMs: parsed.caseTimeoutMs ?? existingAi.caseTimeoutMs,
    models
  };

  const nextFile = {
    ...rawFile,
    ai: nextAi
  };

  mkdirSync(dirname(configPath), { recursive: true });
  const tempPath = `${configPath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(nextFile, null, 2)}\n`, 'utf8');
  renameSync(tempPath, configPath);

  return toAiConfigView(nextAi);
}

/**
 * 将含明文密钥的 AI 配置转换为前端脱敏视图。
 */
export function toAiConfigView(config: AiConfig): AiConfigView {
  return {
    defaultModelId: config.defaultModelId,
    maxSteps: config.maxSteps,
    caseTimeoutMs: config.caseTimeoutMs,
    models: config.models.map(toAiModelConfigView)
  };
}

/**
 * 将单个模型配置转换为脱敏视图。
 */
function toAiModelConfigView(item: AiModelConfig): AiModelConfigView {
  const { apiKey, ...rest } = item;
  const trimmedKey = apiKey.trim();

  return {
    ...rest,
    hasApiKey: trimmedKey.length > 0,
    apiKeyMasked: maskApiKey(trimmedKey)
  };
}

/**
 * 对 API 密钥进行脱敏展示，仅保留首尾少量字符。
 */
function maskApiKey(apiKey: string): string {
  if (!apiKey) {
    return '';
  }

  if (apiKey.length <= 8) {
    return '****';
  }

  return `${apiKey.slice(0, 3)}***${apiKey.slice(-4)}`;
}

/**
 * 解析配置文件中的 ai 段，容错补齐默认值。
 */
function parseAiConfig(source: unknown): AiConfig {
  if (!isRecord(source)) {
    return {
      ...DEFAULT_AI_CONFIG,
      models: []
    };
  }

  const maxSteps = intField(DEFAULT_AI_CONFIG.maxSteps, 1, 200).parse(source.maxSteps);
  const caseTimeoutMs = intField(DEFAULT_AI_CONFIG.caseTimeoutMs, 10000, 1800000).parse(source.caseTimeoutMs);
  const rawModels = Array.isArray(source.models) ? source.models : [];
  const seenIds = new Set<string>();
  const models: AiModelConfig[] = [];

  for (const rawItem of rawModels) {
    const parsedItem = parseAiModelConfig(rawItem);
    if (!parsedItem || seenIds.has(parsedItem.id)) {
      continue;
    }

    seenIds.add(parsedItem.id);
    models.push(parsedItem);
  }

  const rawDefaultId = typeof source.defaultModelId === 'string' ? source.defaultModelId.trim() : '';

  return {
    defaultModelId: resolveDefaultModelId(rawDefaultId, models),
    maxSteps,
    caseTimeoutMs,
    models
  };
}

/**
 * 解析单条模型配置，缺少 id 或 model 的残缺项会被忽略。
 */
function parseAiModelConfig(raw: unknown): AiModelConfig | null {
  if (!isRecord(raw)) {
    return null;
  }

  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const model = typeof raw.model === 'string' ? raw.model.trim() : '';

  if (!id || !model) {
    return null;
  }

  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : model;
  const provider = typeof raw.provider === 'string' && raw.provider.trim()
    ? raw.provider.trim()
    : DEFAULT_AI_MODEL_PROVIDER;
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '';
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  const effortResult = reasoningEffortSchema.safeParse(raw.reasoningEffort);
  const reasoningEffort = effortResult.success ? effortResult.data : DEFAULT_AI_REASONING_EFFORT;
  const contextWindow = parseOptionalContextWindow(raw.contextWindow);

  const item: AiModelConfig = {
    id,
    name,
    provider,
    baseUrl,
    apiKey,
    model,
    reasoningEffort
  };

  if (contextWindow !== undefined) {
    item.contextWindow = contextWindow;
  }

  return item;
}

/**
 * 解析可选上下文窗口长度，非法或留空时返回 undefined（走模型自带或 256k 兜底）。
 */
function parseOptionalContextWindow(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const num = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof num === 'number' && Number.isInteger(num) && num >= 1024 && num <= 2000000) {
    return num;
  }

  return undefined;
}

/**
 * 确定保存后的模型密钥：留空时按 id 保留原值，显式 clearApiKey 时清空。
 */
function resolveNextApiKey(item: { apiKey?: string; clearApiKey?: boolean }, previousKey: string): string {
  if (item.clearApiKey) {
    return '';
  }

  const nextKey = typeof item.apiKey === 'string' ? item.apiKey.trim() : '';
  return nextKey || previousKey;
}

/**
 * 校验并标准化可选的 baseUrl。
 */
function normalizeBaseUrl(raw: string): string {
  const value = raw.trim();
  if (!value) {
    return '';
  }

  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('协议必须为 http 或 https');
    }
  } catch {
    throw badRequest(`接口地址不合法：${value}`);
  }

  return value;
}

/**
 * 保证默认模型 ID 始终指向有效模型；无模型时置为空字符串。
 */
function resolveDefaultModelId(requestedId: string, models: AiModelConfig[]): string {
  if (models.length === 0) {
    return '';
  }

  if (requestedId && models.some((item) => item.id === requestedId)) {
    return requestedId;
  }

  return models[0].id;
}

/**
 * 创建包含当前 worker 上限的配置校验规则。
 */
function createConfigSchema(maxWorkers: number) {
  return z.object({
    server: z.object({
      port: intField(DEFAULT_CONFIG.server.port, 1, 65535),
      dataRoot: textField(DEFAULT_CONFIG.server.dataRoot),
      corsOrigins: listField
    }),
    web: z.object({
      origin: textField(DEFAULT_CONFIG.web.origin),
      apiBase: textField(DEFAULT_CONFIG.web.apiBase, true)
    }),
    runner: z.object({
      headlessWorkers: intField(DEFAULT_CONFIG.runner.headlessWorkers, 1, maxWorkers),
      headedWorkers: intField(DEFAULT_CONFIG.runner.headedWorkers, 1, maxWorkers),
      maxWorkers: z.literal(maxWorkers)
    }),
    browser: z.object({
      openTimeoutMs: intField(DEFAULT_CONFIG.browser.openTimeoutMs, 1000, 300000)
    }),
    steps: z.object({
      timeouts: z.object({
        navigation: intField(DEFAULT_CONFIG.steps.timeouts.navigation, 0, 600000),
        action: intField(DEFAULT_CONFIG.steps.timeouts.action, 0, 600000),
        wait: intField(DEFAULT_CONFIG.steps.timeouts.wait, 0, 600000)
      })
    })
  });
}

/**
 * 创建整数配置规则，非法值回退到默认值。
 */
function intField(fallback: number, min: number, max: number) {
  return z.preprocess(
    (value) => typeof value === 'string' && value.trim() ? Number(value) : value,
    z.number().int().min(min).max(max)
  ).catch(fallback);
}

/**
 * 创建文本配置规则，空文本按字段需要回退默认值或保留为空。
 */
function textField(fallback: string, allowEmpty = false) {
  return z.preprocess(
    (value) => typeof value === 'string' && (allowEmpty || value.trim()) ? value : fallback,
    z.string()
  );
}

const listField = z.preprocess(
  (value) => typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [],
  z.array(z.string()).transform((items) => items.map((item) => item.trim()).filter(Boolean))
);

/**
 * 获取当前配置文件的绝对路径。
 */
function resolveConfigPath(): string {
  return resolve(process.env.PLAYWRIGHT_AUTO_CONFIG ?? 'playwright-auto.config.json');
}

/**
 * 读取配置文件并保留统一的路径错误信息。
 */
function readConfigFile(): unknown {
  const configPath = resolveConfigPath();

  if (!existsSync(configPath)) {
    return {};
  }

  return readConfigFileRecord(configPath);
}

/**
 * 读取并校验配置文件顶层必须是对象。
 */
function readConfigFileRecord(configPath: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(readFileSync(configPath, 'utf8'));

    if (!isRecord(value)) {
      throw new Error('配置文件必须是对象');
    }

    return value;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`配置文件解析失败：${configPath}（${message}）`);
  }
}

/**
 * 当配置文件尚不存在时，基于默认配置构造初始 JSON 对象。
 */
function createDefaultFileObject(): Record<string, unknown> {
  return {
    server: { ...DEFAULT_CONFIG.server, corsOrigins: [...DEFAULT_CONFIG.server.corsOrigins] },
    web: { ...DEFAULT_CONFIG.web },
    runner: { ...DEFAULT_CONFIG.runner },
    browser: { ...DEFAULT_CONFIG.browser },
    steps: { timeouts: { ...DEFAULT_CONFIG.steps.timeouts } },
    ai: { ...DEFAULT_AI_CONFIG, models: [] }
  };
}

/**
 * 沿对象路径读取未知配置值。
 */
function getValue(source: unknown, ...path: string[]): unknown {
  let value = source;

  for (const key of path) {
    if (!isRecord(value)) {
      return undefined;
    }

    value = value[key];
  }

  return value;
}

/**
 * 读取环境变量；空值继续使用配置文件值。
 */
function envOrFile(name: string, fileValue: unknown) {
  return process.env[name] || fileValue;
}

/**
 * 判断未知值是否为普通对象。
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
