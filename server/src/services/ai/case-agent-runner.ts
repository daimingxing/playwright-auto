import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Agent, type AgentTool, type AgentToolResult } from '@earendil-works/pi-agent-core';
import type {
  AiCaseInput,
  AiCaseRunResult,
  AiFailureCategory,
  AiTimelineEvent,
  CaseImportSource,
  CaseMeta
} from '../../../../shared/types';
import { getAppConfig } from '../../lib/app-config';
import { createScriptCase } from '../../lib/case-store';
import { getProject } from '../../lib/project-store';
import { notFound } from '../../lib/http-error';
import { buildAiCaseUserPrompt, buildAiTestSystemPrompt } from '../../prompts/ai-test-agent';
import { getProjectAuthPath, hasProjectAuth } from '../auth-session';
import { AiBrowserSession } from './browser-session';
import { createBrowserTools } from './browser-tools';
import { resolveAiModelRuntime, type ResolvedAiModelRuntime } from './pi-model';
import { readProjectAiPrompt } from './project-prompt';
import { verifySpecCode, type VerifySpecOptions, type VerifySpecResult } from './spec-verifier';
import { toDetectedUiFrameworks, type UiFrameworkAdapter } from './ui-adapters';

export interface RunAiCaseOptions {
  projectKey: string;
  envKey?: string;
  modelId?: string;
  headless?: boolean;
  batchId?: string;
  artifactDir: string;
  caseInput: AiCaseInput;
  maxSteps?: number;
  caseTimeoutMs?: number;
  maxVerifyAttempts?: number;
  autoSave?: boolean;
  signal?: AbortSignal;
  onEvent?: (event: AiTimelineEvent) => void;
  /** 以下可选项主要用于自动化测试注入替身 */
  overrides?: {
    baseUrl?: string;
    storageStatePath?: string;
    projectPrompt?: string;
    runtime?: ResolvedAiModelRuntime;
    session?: Pick<AiBrowserSession, 'start' | 'getPage' | 'getRecentErrors' | 'close'>;
    browserTools?: AgentTool<any>[];
    verifySpec?: (options: VerifySpecOptions) => Promise<VerifySpecResult>;
    saveScriptCase?: (
      projectKey: string,
      input: {
        name: string;
        startPath: string;
        script: string;
        status: 'active';
        caseKey: string;
        source: CaseImportSource;
      }
    ) => Promise<CaseMeta>;
  };
}

interface FinishDecision {
  status: 'passed' | 'failed';
  summary: string;
  failureCategory?: AiFailureCategory;
}

const DEFAULT_MAX_VERIFY_ATTEMPTS = 4;

/**
 * 执行单条 AI 测试用例的完整闭环：浏览器探索 -> 独立复跑自证 -> 通过自动入库 / 失败输出诊断。
 */
export async function runAiCase(options: RunAiCaseOptions): Promise<AiCaseRunResult> {
  const startedAt = Date.now();
  const appConfig = getAppConfig();
  const maxSteps = options.maxSteps ?? appConfig.ai.maxSteps;
  const caseTimeoutMs = options.caseTimeoutMs ?? appConfig.ai.caseTimeoutMs;
  const maxVerifyAttempts = options.maxVerifyAttempts ?? DEFAULT_MAX_VERIFY_ATTEMPTS;
  const headless = options.headless ?? true;
  const autoSave = options.autoSave ?? true;

  await mkdir(options.artifactDir, { recursive: true });

  const timeline: AiTimelineEvent[] = [];
  const screenshots: string[] = [];
  let eventSeq = 0;

  const pushEvent = (event: Omit<AiTimelineEvent, 'id' | 'timestamp'>) => {
    eventSeq += 1;
    const fullEvent: AiTimelineEvent = {
      id: `evt-${eventSeq}`,
      timestamp: new Date().toISOString(),
      ...event
    };
    timeline.push(fullEvent);
    options.onEvent?.(fullEvent);
  };

  const recordScreenshot = (fileName: string, label?: string) => {
    if (!screenshots.includes(fileName)) {
      screenshots.push(fileName);
    }
    pushEvent({
      type: 'screenshot',
      title: label ? `已截取截图：${label}` : `已截取截图：${fileName}`,
      screenshotFile: fileName
    });
  };

  const { baseUrl, storageStatePath } = await resolveTargetEnvironment(options);
  const runtime = options.overrides?.runtime ?? resolveAiModelRuntime(appConfig.ai, options.modelId);
  const projectPrompt =
    options.overrides?.projectPrompt !== undefined
      ? options.overrides.projectPrompt
      : await readProjectAiPrompt(options.projectKey);

  const session =
    options.overrides?.session ??
    new AiBrowserSession({
      baseUrl,
      storageStatePath,
      headless
    });

  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = Boolean(options.signal?.aborted);
  let stepLimitReached = false;

  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, caseTimeoutMs);

  let stepsUsed = 0;
  let verifyAttempts = 0;
  let lastVerifiedSpec: string | null = null;
  let lastAttemptedSpec: string | null = null;
  let finishDecision: FinishDecision | null = null;
  const detectedAdapters: UiFrameworkAdapter[] = [];
  let appliedAdapterCount = 0;

  const registerDetectedAdapters = (matched: UiFrameworkAdapter[]): UiFrameworkAdapter[] => {
    const newlyDetected: UiFrameworkAdapter[] = [];
    for (const adapter of matched) {
      if (!detectedAdapters.some((existing) => existing.id === adapter.id)) {
        detectedAdapters.push(adapter);
        newlyDetected.push(adapter);
      }
    }
    if (newlyDetected.length > 0) {
      const labels = newlyDetected.map((item) => item.label).join('、');
      pushEvent({
        type: 'status',
        title: `自动识别 UI 框架：${labels}`,
        detail: `已动态注入 ${labels} 专属控件适配指引`
      });
    }
    return newlyDetected;
  };

  const getDetectedUiFrameworks = () => toDetectedUiFrameworks(detectedAdapters);

  const verifyFn = options.overrides?.verifySpec ?? verifySpecCode;

  pushEvent({
    type: 'status',
    title: `开始执行用例 ${options.caseInput.externalId}`,
    detail: `模型：${runtime.config.name}（${runtime.model.id}），模式：${headless ? '无头' : '有头'}`
  });

  try {
    if (controller.signal.aborted) {
      return buildAbortedResult(startedAt, timeline, screenshots, stepsUsed, verifyAttempts, timedOut);
    }

    await session.start();

    const includeImages = runtime.model.input.includes('image');
    const browserTools =
      options.overrides?.browserTools ??
      createBrowserTools({
        session: session as AiBrowserSession,
        artifactDir: options.artifactDir,
        includeImagesInToolResult: includeImages,
        onScreenshotSaved: (fileName, label) => recordScreenshot(fileName, label),
        onUiAdaptersDetected: registerDetectedAdapters,
        getDetectedAdapters: () => detectedAdapters
      });

    const saveAndVerifyTool: AgentTool<any> = {
      name: 'save_and_verify_spec',
      label: '保存并独立复跑脚本',
      description:
        '写入完整 case.spec.ts 并脱离 AI 独立运行 playwright test 验证。只有独立复跑通过后才能调用 finish_case(passed)。',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string', description: '完整的 Playwright TypeScript 测试脚本（case.spec.ts）源码' }
        },
        required: ['code']
      },
      async execute(_id, params: { code: string }, signal) {
        if (verifyAttempts >= maxVerifyAttempts) {
          return errorToolResult(
            `已达到独立复跑最大重试次数（${maxVerifyAttempts} 次），请停止继续重试并调用 finish_case 上报失败。`
          );
        }

        verifyAttempts += 1;
        const code = typeof params.code === 'string' ? params.code : '';
        lastAttemptedSpec = code;
        // 每次重新提交脚本都会清空上一次通过标记，防止修改后未经复跑直接通过
        lastVerifiedSpec = null;

        pushEvent({
          type: 'verify',
          title: `开始第 ${verifyAttempts} 次独立复跑验证`
        });

        const result = await verifyFn({
          code,
          attempt: verifyAttempts,
          artifactDir: options.artifactDir,
          baseUrl,
          storageStatePath,
          headless,
          signal: signal ?? controller.signal
        });

        if (result.screenshotFile) {
          recordScreenshot(result.screenshotFile, `第 ${verifyAttempts} 次复跑失败截图`);
        }

        pushEvent({
          type: 'verify',
          title: result.passed
            ? `第 ${verifyAttempts} 次独立复跑通过（${Math.round(result.durationMs / 100) / 10}s）`
            : `第 ${verifyAttempts} 次独立复跑失败`,
          detail: result.passed ? undefined : result.errorMessage || result.output.slice(0, 300),
          isError: !result.passed,
          durationMs: result.durationMs,
          screenshotFile: result.screenshotFile
        });

        if (result.passed) {
          lastVerifiedSpec = code;
          return {
            content: [
              {
                type: 'text',
                text: `独立复跑验证通过（耗时 ${result.durationMs}ms）。现在可以调用 finish_case({ status: "passed", summary: "..." }) 结束本次用例。`
              }
            ],
            details: { passed: true, attempt: verifyAttempts, durationMs: result.durationMs }
          };
        }

        const remaining = maxVerifyAttempts - verifyAttempts;
        return errorToolResult(
          `独立复跑验证失败（剩余重试次数 ${remaining}）。请分析以下报错并修复脚本后重试：\n\n${result.output}`
        );
      }
    };

    const finishCaseTool: AgentTool<any> = {
      name: 'finish_case',
      label: '提交用例结论',
      description: '显式提交当前用例的最终结果（passed 或 failed）、失败归因和面向测试人员的中文摘要。',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['passed', 'failed'], description: '用例最终结果' },
          failureCategory: {
            type: 'string',
            enum: ['app-bug', 'case-or-data', 'agent-blocked'],
            description: '仅当 status 为 failed 时必填：app-bug（疑似系统缺陷）/ case-or-data（用例或数据问题）/ agent-blocked（AI 操作受阻）'
          },
          summary: { type: 'string', description: '面向测试人员的简洁中文结论摘要' }
        },
        required: ['status', 'summary']
      },
      async execute(_id, params: { status: 'passed' | 'failed'; failureCategory?: AiFailureCategory; summary: string }) {
        const summary = params.summary?.trim() || (params.status === 'passed' ? '用例执行并通过独立复跑验证' : '用例执行失败');

        if (params.status === 'passed') {
          if (!lastVerifiedSpec) {
            pushEvent({
              type: 'error',
              title: '已拦截未通过独立复跑的 passed 结论',
              detail: '服务端要求必须先调用 save_and_verify_spec 且最近一次复跑通过',
              isError: true
            });
            return errorToolResult(
              '拒绝通过：你尚未通过 save_and_verify_spec 完成独立复跑验证（或最近一次复跑未通过）。请先调用 save_and_verify_spec 并确保返回通过，再调用 finish_case(passed)。'
            );
          }

          finishDecision = {
            status: 'passed',
            summary
          };

          return {
            content: [{ type: 'text', text: '已接受通过结论，准备入库正式用例。' }],
            details: finishDecision,
            terminate: true
          };
        }

        finishDecision = {
          status: 'failed',
          summary,
          failureCategory: params.failureCategory ?? 'agent-blocked'
        };

        return {
          content: [{ type: 'text', text: '已记录失败结论与归因。' }],
          details: finishDecision,
          terminate: true
        };
      }
    };

    const agent = new Agent({
      initialState: {
        systemPrompt: buildAiTestSystemPrompt(projectPrompt),
        model: runtime.model,
        thinkingLevel: runtime.thinkingLevel,
        tools: [...browserTools, saveAndVerifyTool, finishCaseTool]
      },
      streamFn: runtime.streamFn,
      getApiKey: () => runtime.apiKey,
      toolExecution: 'sequential',
      prepareRequest: ({ context }) => {
        if (detectedAdapters.length === appliedAdapterCount) {
          return undefined;
        }
        appliedAdapterCount = detectedAdapters.length;
        return {
          context: {
            ...context,
            systemPrompt: buildAiTestSystemPrompt(
              projectPrompt,
              detectedAdapters.map((adapter) => adapter.promptSection)
            )
          }
        };
      },
      beforeToolCall: async ({ toolCall }) => {
        if (finishDecision) {
          return { block: true, reason: '用例已提交最终结论', terminate: true };
        }
        if (controller.signal.aborted) {
          return { block: true, reason: timedOut ? '单条用例执行超时' : '任务已中止', terminate: true };
        }
        if (stepsUsed >= maxSteps) {
          stepLimitReached = true;
          return {
            block: true,
            reason: `已达到单条用例最大工具调用步数上限（${maxSteps} 步）`,
            terminate: true
          };
        }
        stepsUsed += 1;
        pushEvent({
          type: 'tool_start',
          toolName: toolCall.name,
          title: `步骤 ${stepsUsed}: 调用 ${toolCall.name}`,
          detail: summarizeToolArgs(toolCall.name, toolCall.arguments)
        });
        return undefined;
      },
      afterToolCall: async ({ toolCall, result, isError }) => {
        const textPreview = extractToolResultPreview(result);
        pushEvent({
          type: 'tool_end',
          toolName: toolCall.name,
          title: isError ? `${toolCall.name} 失败` : `${toolCall.name} 完成`,
          detail: textPreview,
          isError
        });
        return undefined;
      }
    });

    const onAbortAgent = () => {
      agent.abort();
      // 立即关闭浏览器会话以打断正在挂起的 page.goto / locator 操作
      void session.close().catch(() => {});
    };
    controller.signal.addEventListener('abort', onAbortAgent, { once: true });

    try {
      await agent.prompt(buildAiCaseUserPrompt(options.caseInput, baseUrl));
      await agent.waitForIdle();
    } finally {
      controller.signal.removeEventListener('abort', onAbortAgent);
    }

    if (externallyAborted) {
      await captureFallbackScreenshot(session, options.artifactDir, recordScreenshot);
      return buildAbortedResult(startedAt, timeline, screenshots, stepsUsed, verifyAttempts, false);
    }

    if (timedOut) {
      await captureFallbackScreenshot(session, options.artifactDir, recordScreenshot);
      const summary = `单条用例执行超时（超过 ${Math.round(caseTimeoutMs / 1000)} 秒），已中止且未入库`;
      pushEvent({ type: 'error', title: summary, isError: true });
      return {
        status: 'failed',
        summary,
        failureCategory: 'agent-blocked',
        specCode: lastAttemptedSpec ?? undefined,
        detectedUiFrameworks: getDetectedUiFrameworks(),
        screenshots,
        timeline,
        stepsUsed,
        verifyAttempts,
        durationMs: Date.now() - startedAt
      };
    }

    const decision = finishDecision as FinishDecision | null;

    if (decision?.status === 'passed' && lastVerifiedSpec) {
      let savedCaseKey: string | undefined;
      if (autoSave) {
        const saveFn = options.overrides?.saveScriptCase ?? createScriptCase;
        const saved = await saveFn(options.projectKey, {
          name: options.caseInput.name,
          startPath: normalizeStartPath(options.caseInput.entry),
          script: lastVerifiedSpec,
          status: 'active',
          caseKey: options.caseInput.externalId,
          source: buildCaseImportSource(options.caseInput, options.batchId)
        });
        savedCaseKey = saved.key;
        pushEvent({
          type: 'status',
          title: `已自动入库正式用例：${saved.key}`,
          detail: '状态已置为 active，可直接进入运行中心回归'
        });
      }

      return {
        status: 'passed',
        summary: decision.summary,
        caseKey: savedCaseKey,
        specCode: lastVerifiedSpec,
        detectedUiFrameworks: getDetectedUiFrameworks(),
        screenshots,
        timeline,
        stepsUsed,
        verifyAttempts,
        durationMs: Date.now() - startedAt
      };
    }

    await captureFallbackScreenshot(session, options.artifactDir, recordScreenshot);

    if (decision?.status === 'failed') {
      return {
        status: 'failed',
        summary: decision.summary,
        failureCategory: decision.failureCategory ?? 'agent-blocked',
        specCode: lastAttemptedSpec ?? undefined,
        detectedUiFrameworks: getDetectedUiFrameworks(),
        screenshots,
        timeline,
        stepsUsed,
        verifyAttempts,
        durationMs: Date.now() - startedAt
      };
    }

    const fallbackSummary = stepLimitReached
      ? `达到最大操作步数上限（${maxSteps} 步）仍未完成验证，未入库`
      : agent.state.errorMessage
        ? `AI 模型调用异常：${agent.state.errorMessage}`
        : 'AI 结束执行但未通过独立复跑自证，未入库';

    pushEvent({
      type: 'error',
      title: fallbackSummary,
      isError: true
    });

    return {
      status: 'failed',
      summary: fallbackSummary,
      failureCategory: 'agent-blocked',
      specCode: lastAttemptedSpec ?? undefined,
      detectedUiFrameworks: getDetectedUiFrameworks(),
      screenshots,
      timeline,
      stepsUsed,
      verifyAttempts,
      durationMs: Date.now() - startedAt
    };
  } catch (error) {
    await captureFallbackScreenshot(session, options.artifactDir, recordScreenshot);
    const message = error instanceof Error ? error.message : String(error);
    pushEvent({
      type: 'error',
      title: '执行异常',
      detail: message,
      isError: true
    });

    if (externallyAborted) {
      return buildAbortedResult(startedAt, timeline, screenshots, stepsUsed, verifyAttempts, false);
    }

    return {
      status: 'failed',
      summary: `执行异常：${message}`,
      failureCategory: 'agent-blocked',
      specCode: lastAttemptedSpec ?? undefined,
      detectedUiFrameworks: getDetectedUiFrameworks(),
      screenshots,
      timeline,
      stepsUsed,
      verifyAttempts,
      durationMs: Date.now() - startedAt
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
    await session.close().catch(() => {});
  }
}

async function resolveTargetEnvironment(options: RunAiCaseOptions): Promise<{ baseUrl: string; storageStatePath?: string }> {
  if (options.overrides?.baseUrl) {
    return {
      baseUrl: options.overrides.baseUrl,
      storageStatePath: options.overrides.storageStatePath
    };
  }

  const project = await getProject(options.projectKey);
  const envKey = options.envKey ?? project.defaultEnv;
  const envMeta = project.envs.find((item) => item.key === envKey);
  if (!envMeta) {
    throw notFound(`运行环境不存在：${envKey}`);
  }

  const hasAuth = await hasProjectAuth(options.projectKey, envKey);
  const storageStatePath = hasAuth ? getProjectAuthPath(options.projectKey, envKey) : undefined;

  return {
    baseUrl: envMeta.baseUrl,
    storageStatePath
  };
}

async function captureFallbackScreenshot(
  session: Pick<AiBrowserSession, 'getPage'>,
  artifactDir: string,
  recordScreenshot: (fileName: string, label?: string) => void
) {
  try {
    const page = session.getPage();
    if (page.isClosed()) {
      return;
    }
    const fileName = 'final-state.png';
    await mkdir(artifactDir, { recursive: true });
    const buffer = await page.screenshot({ fullPage: false, timeout: 5000 });
    await writeFile(join(artifactDir, fileName), buffer);
    recordScreenshot(fileName, '最终页面现场');
  } catch {
    // 浏览器已关闭或页面不可截图时静默跳过
  }
}

function buildAbortedResult(
  startedAt: number,
  timeline: AiTimelineEvent[],
  screenshots: string[],
  stepsUsed: number,
  verifyAttempts: number,
  timedOut: boolean
): AiCaseRunResult {
  return {
    status: 'aborted',
    summary: timedOut ? '单条用例执行超时已中止' : '任务已被手动中止',
    screenshots,
    timeline,
    stepsUsed,
    verifyAttempts,
    durationMs: Date.now() - startedAt
  };
}

function buildCaseImportSource(input: AiCaseInput, batchId?: string): CaseImportSource {
  return {
    externalId: input.externalId,
    module: input.module,
    entry: input.entry,
    precondition: input.precondition,
    stepsText: input.stepsText,
    testData: input.testData,
    expected: input.expected,
    note: input.note,
    batchId
  };
}

function normalizeStartPath(entry: string): string {
  const trimmed = entry.trim();
  if (!trimmed) {
    return '/';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
    } catch {
      return '/';
    }
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function summarizeToolArgs(toolName: string, args: unknown): string {
  if (!args || typeof args !== 'object') {
    return '';
  }
  const record = args as Record<string, unknown>;
  if (toolName === 'save_and_verify_spec' && typeof record.code === 'string') {
    return `脚本长度 ${record.code.length} 字符`;
  }
  const pairs = Object.entries(record)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => {
      const raw = typeof value === 'string' ? value : JSON.stringify(value);
      return `${key}=${raw.slice(0, 60)}`;
    });
  return pairs.join(', ').slice(0, 180);
}

function extractToolResultPreview(result: AgentToolResult<any>): string {
  const textBlock = result.content.find((item) => item.type === 'text');
  if (!textBlock || textBlock.type !== 'text') {
    return '';
  }
  return textBlock.text.replace(/\s+/g, ' ').trim().slice(0, 220);
}

function errorToolResult(message: string): AgentToolResult<unknown> {
  return {
    content: [{ type: 'text', text: message }],
    details: { error: message },
    isError: true
  };
}
