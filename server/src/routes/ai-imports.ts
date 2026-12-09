import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AiImportPreviewResult, ProjectMeta, RunMode } from '../../../shared/types';
import {
  createAiImportBatch,
  getAiImportBatchDetail,
  getAiImportItemDetail,
  listAiImportBatches
} from '../lib/ai-import-store';
import { getAppConfig } from '../lib/app-config';
import { badRequest, notFound } from '../lib/http-error';
import { getAiImportArtifactFile } from '../lib/path';
import { getProject } from '../lib/project-store';
import { selectAiModelConfig } from '../services/ai/pi-model';
import { aiImportQueue, type AiImportQueueManager } from '../services/import/ai-import-queue';
import { dedupImportRows } from '../services/import/dedup';
import { parseAiImportExcel } from '../services/import/excel-parser';
import { buildAiImportTemplateBuffer } from '../services/import/excel-template';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024
  }
});

const singleAiImportSchema = z.object({
  name: z.string().trim().min(1, '用例名称不能为空'),
  entry: z.string().trim().min(1, '入口页面不能为空'),
  stepsText: z.string().trim().min(1, '测试步骤不能为空'),
  expected: z.string().trim().min(1, '预期结果不能为空'),
  externalId: z.string().trim().optional(),
  module: z.string().trim().optional(),
  precondition: z.string().trim().optional(),
  testData: z.string().trim().optional(),
  note: z.string().trim().optional(),
  envKey: z.string().trim().optional(),
  modelId: z.string().trim().optional(),
  mode: z.enum(['headless', 'headed']).optional()
});

/**
 * 顶层 AI 导入全局路由（模板下载）。
 */
export function createAiImportGlobalRouter() {
  const router = Router();

  router.get('/template', async (_req, res, next) => {
    try {
      const buffer = await buildAiImportTemplateBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ai-import-template.xlsx"; filename*=UTF-8''${encodeURIComponent('AI测试用例导入模板.xlsx')}`
      );
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

/**
 * 项目级 AI 导入路由（预览、创建批次、查询报告、中止、单条重试、受控附件读取）。
 */
export function createProjectAiImportsRouter(queue: AiImportQueueManager = aiImportQueue) {
  const router = Router({ mergeParams: true });

  router.post('/preview', upload.single('file'), async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      await getProject(projectKey);
      const file = requireUploadedFile(req);
      const preview = await parseAndDedupFile(projectKey, file);
      res.json(preview);
    } catch (error) {
      next(error);
    }
  });

  router.post('/single', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const project = await getProject(projectKey);
      const parsed = singleAiImportSchema.safeParse(req.body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw badRequest(firstIssue?.message || '单条 AI 生成参数不完整');
      }

      const data = parsed.data;
      const { envMeta, selectedModel } = resolveBatchExecutionConfig(project, data.envKey, data.modelId);
      const mode: RunMode = data.mode === 'headed' ? 'headed' : 'headless';
      const externalId = data.externalId || createGeneratedExternalId();

      const deduped = await dedupImportRows(projectKey, [
        {
          rowNumber: 1,
          externalId,
          module: data.module || undefined,
          name: data.name,
          entry: data.entry,
          precondition: data.precondition || undefined,
          stepsText: data.stepsText,
          testData: data.testData || undefined,
          expected: data.expected,
          note: data.note || undefined
        }
      ]);

      if (deduped[0]?.willSkip) {
        throw badRequest(
          `项目中已存在相同编号的正式用例（${deduped[0].duplicateCaseKey}），请更换用例编号后重试`
        );
      }

      const detail = await createAiImportBatch({
        projectKey,
        fileName: `单条生成：${data.name}`,
        envKey: envMeta.key,
        envBaseUrl: envMeta.baseUrl,
        modelId: selectedModel.id,
        modelName: selectedModel.name,
        mode,
        items: deduped
      });

      if (detail.batch.counts.pending > 0) {
        queue.enqueueBatch(projectKey, detail.batch.id);
      }

      res.status(201).json(detail);
    } catch (error) {
      next(error);
    }
  });

  router.post('/', upload.single('file'), async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const project = await getProject(projectKey);
      const file = requireUploadedFile(req);
      const { envMeta, selectedModel } = resolveBatchExecutionConfig(
        project,
        typeof req.body?.envKey === 'string' ? req.body.envKey : undefined,
        typeof req.body?.modelId === 'string' ? req.body.modelId : undefined
      );

      const mode: RunMode = req.body?.mode === 'headed' ? 'headed' : 'headless';
      const preview = await parseAndDedupFile(projectKey, file);

      if (preview.errors.length > 0) {
        throw badRequest(`Excel 存在 ${preview.errors.length} 处格式问题，请修正后再提交`, {
          errors: preview.errors
        });
      }

      if (preview.items.length === 0) {
        throw badRequest('Excel 中没有可导入的测试用例');
      }

      const detail = await createAiImportBatch({
        projectKey,
        fileName: preview.fileName,
        envKey: envMeta.key,
        envBaseUrl: envMeta.baseUrl,
        modelId: selectedModel.id,
        modelName: selectedModel.name,
        mode,
        items: preview.items
      });

      if (detail.batch.counts.pending > 0) {
        queue.enqueueBatch(projectKey, detail.batch.id);
      }

      res.status(201).json(detail);
    } catch (error) {
      next(error);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      await getProject(projectKey);
      const batches = await listAiImportBatches(projectKey);
      res.json({ batches });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:batchId', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const batchId = readRouteParam(req, 'batchId');
      await getProject(projectKey);
      const detail = await getAiImportBatchDetail(projectKey, batchId);
      res.json(detail);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:batchId/items/:itemId', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const batchId = readRouteParam(req, 'batchId');
      const itemId = readRouteParam(req, 'itemId');
      await getProject(projectKey);
      const item = await getAiImportItemDetail(projectKey, batchId, itemId);
      res.json(item);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:batchId/cancel', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const batchId = readRouteParam(req, 'batchId');
      await getProject(projectKey);
      const batch = await queue.cancelBatch(projectKey, batchId);
      res.json({ batch });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:batchId/items/:itemId/retry', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const batchId = readRouteParam(req, 'batchId');
      const itemId = readRouteParam(req, 'itemId');
      await getProject(projectKey);
      const extraHint = typeof req.body?.extraHint === 'string' ? req.body.extraHint : undefined;
      const requestedModelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : '';
      const requestedMode: RunMode | undefined =
        req.body?.mode === 'headed' ? 'headed' : req.body?.mode === 'headless' ? 'headless' : undefined;

      if (requestedModelId) {
        const selectedModel = selectAiModelConfig(getAppConfig().ai, requestedModelId);
        if (!selectedModel.apiKey.trim()) {
          throw badRequest(`模型“${selectedModel.name}”未配置 API Key`);
        }
      }

      const item = await queue.retryItem(projectKey, batchId, itemId, {
        extraHint,
        modelId: requestedModelId || undefined,
        mode: requestedMode
      });
      res.json({ item });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:batchId/items/:itemId/artifacts/:fileName', async (req, res, next) => {
    try {
      const projectKey = readRouteParam(req, 'projectKey');
      const batchId = readRouteParam(req, 'batchId');
      const itemId = readRouteParam(req, 'itemId');
      const fileName = readRouteParam(req, 'fileName');
      await getProject(projectKey);
      const filePath = getAiImportArtifactFile(projectKey, batchId, itemId, fileName);

      if (!existsSync(filePath)) {
        throw notFound('截图附件不存在');
      }

      const ext = extname(fileName).toLowerCase();
      if (ext === '.png') {
        res.setHeader('Content-Type', 'image/png');
      } else if (ext === '.jpg' || ext === '.jpeg') {
        res.setHeader('Content-Type', 'image/jpeg');
      } else if (ext === '.webp') {
        res.setHeader('Content-Type', 'image/webp');
      } else {
        throw badRequest('仅允许读取图片附件');
      }

      res.sendFile(filePath);
    } catch (error) {
      next(error);
    }
  });

  router.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(badRequest('上传文件不能超过 10MB'));
        return;
      }
      next(badRequest(`文件上传失败：${error.message}`));
      return;
    }
    next(error);
  });

  return router;
}

export const aiImportGlobalRouter = createAiImportGlobalRouter();
export const aiImportsRouter = createProjectAiImportsRouter();

function readRouteParam(req: Request, key: string): string {
  const value = (req.params as Record<string, string | string[] | undefined>)[key];
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && value.length > 0) {
    return value[0];
  }
  return '';
}

function requireUploadedFile(req: Request): Express.Multer.File {
  const file = req.file;
  if (!file) {
    throw badRequest('请先上传 Excel（.xlsx）文件');
  }
  return file;
}

async function parseAndDedupFile(projectKey: string, file: Express.Multer.File): Promise<AiImportPreviewResult> {
  const fileName = decodeUploadedFileName(file.originalname || 'import.xlsx');
  const parsed = await parseAiImportExcel(file.buffer, fileName);
  const deduped = await dedupImportRows(projectKey, parsed.rows);
  const skippedCount = deduped.filter((item) => item.willSkip).length;

  return {
    fileName: parsed.fileName,
    sheetName: parsed.sheetName,
    totalCount: deduped.length,
    runnableCount: deduped.length - skippedCount,
    skippedCount,
    items: deduped,
    errors: parsed.errors
  };
}

/**
 * 校验并解析批次执行所需的目标环境与 AI 模型配置。
 */
function resolveBatchExecutionConfig(project: ProjectMeta, rawEnvKey?: string, rawModelId?: string) {
  const envKey = String(rawEnvKey || project.defaultEnv).trim();
  const envMeta = project.envs.find((env) => env.key === envKey);
  if (!envMeta) {
    throw notFound(`运行环境不存在：${envKey}`);
  }

  const requestedModelId = rawModelId?.trim() || '';
  const aiConfig = getAppConfig().ai;
  const selectedModel = selectAiModelConfig(aiConfig, requestedModelId || undefined);
  if (!selectedModel.apiKey.trim()) {
    throw badRequest(`模型“${selectedModel.name}”未配置 API Key，请先在右上角「模型配置」中补充`);
  }

  return { envMeta, selectedModel };
}

/**
 * 为未填写编号的单条自然语言生成任务构造唯一用例编号。
 */
function createGeneratedExternalId(): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, '')
    .slice(0, 14);
  return `AI-${stamp}-${randomBytes(2).toString('hex')}`;
}

/**
 * 修正 multer 在 multipart 头中按 latin1 解码中文文件名的问题。
 */
function decodeUploadedFileName(raw: string): string {
  try {
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    return /[\u4e00-\u9fa5]/.test(decoded) ? decoded : raw;
  } catch {
    return raw;
  }
}
