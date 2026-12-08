import { rm } from 'node:fs/promises';
import { Router } from 'express';
import {
  batchUpdateCaseStatus,
  copyCase,
  createCase,
  deleteCase,
  getCase,
  listCases,
  listTrash,
  readCaseScript,
  removeTrashCase,
  restoreTrashCase,
  updateCase,
  updateCaseDraft,
  updateCaseScript,
  updateCaseStatus
} from '../lib/case-store';
import type { CaseStatus } from '../../../shared/types';
import { listPracticalReviewRecords, readPracticalReviewRecord } from '../lib/practical-review-store';
import { getCasePath, getPracticalReviewPath } from '../lib/path';
import { practicalReviewInputSchema } from '../lib/schema';
import { zipDir } from '../services/export';
import { runPracticalReview } from '../services/practical-review/practical-review';
import { badRequest, notFound } from '../lib/http-error';

interface ProjectParams {
  projectKey: string;
}

interface CaseParams extends ProjectParams {
  caseKey: string;
}

interface ReviewParams extends CaseParams {
  reviewId: string;
}

export const casesRouter = Router({ mergeParams: true });

casesRouter.get<ProjectParams>('/', async (req, res, next) => {
  try {
    res.json(await listCases(req.params.projectKey));
  } catch (error) {
    next(error);
  }
});

casesRouter.post<ProjectParams>('/', async (req, res, next) => {
  try {
    const item = await createCase(req.params.projectKey, req.body);
    res.status(201).json(item);
  } catch (error) {
    next(error);
  }
});

casesRouter.patch<ProjectParams>('/status', async (req, res, next) => {
  try {
    const { caseKeys, status } = parseStatusBatchInput(req.body);

    res.json(await batchUpdateCaseStatus(req.params.projectKey, caseKeys, status));
  } catch (error) {
    next(error);
  }
});

casesRouter.post<CaseParams>('/:caseKey/copy', async (req, res, next) => {
  try {
    res.status(201).json(await copyCase(req.params.projectKey, req.params.caseKey));
  } catch (error) {
    next(error);
  }
});

casesRouter.patch<CaseParams>('/:caseKey/status', async (req, res, next) => {
  try {
    const status = parseCaseStatus(req.body?.status);

    res.json(await updateCaseStatus(req.params.projectKey, req.params.caseKey, status));
  } catch (error) {
    next(error);
  }
});

casesRouter.get<CaseParams>('/:caseKey/practical-reviews', async (req, res, next) => {
  try {
    await getCase(req.params.projectKey, req.params.caseKey);
    res.json(await listPracticalReviewRecords(req.params.projectKey, req.params.caseKey));
  } catch (error) {
    next(error);
  }
});

casesRouter.post<CaseParams>('/:caseKey/practical-reviews', async (req, res, next) => {
  try {
    const input = parsePracticalReviewInput(req.body);

    res.status(201).json(await runPracticalReview(req.params.projectKey, req.params.caseKey, input));
  } catch (error) {
    next(error);
  }
});

casesRouter.get<ReviewParams>('/:caseKey/practical-reviews/:reviewId', async (req, res, next) => {
  try {
    await getCase(req.params.projectKey, req.params.caseKey);
    const record = await readPracticalReviewRecord(req.params.projectKey, req.params.reviewId);

    if (record.caseKey !== req.params.caseKey) {
      throw notFound('实测检查记录不存在');
    }

    res.json(record);
  } catch (error) {
    next(error);
  }
});

casesRouter.delete<CaseParams>('/:caseKey/practical-reviews', async (req, res, next) => {
  try {
    await getCase(req.params.projectKey, req.params.caseKey);
    const records = await listPracticalReviewRecords(req.params.projectKey, req.params.caseKey);

    await Promise.all(
      records.map((record) => rm(getPracticalReviewPath(req.params.projectKey, record.id), { recursive: true, force: true }))
    );
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

casesRouter.get<CaseParams>('/:caseKey/script', async (req, res, next) => {
  try {
    res.json(await readCaseScript(req.params.projectKey, req.params.caseKey));
  } catch (error) {
    next(error);
  }
});

casesRouter.put<CaseParams>('/:caseKey/script', async (req, res, next) => {
  try {
    if (typeof req.body?.script !== 'string') {
      throw badRequest('请求参数不合法：请提供脚本源码');
    }

    res.json(await updateCaseScript(req.params.projectKey, req.params.caseKey, req.body.script));
  } catch (error) {
    next(error);
  }
});

casesRouter.get<CaseParams>('/:caseKey', async (req, res, next) => {
  try {
    res.json(await getCase(req.params.projectKey, req.params.caseKey));
  } catch (error) {
    next(error);
  }
});

casesRouter.get<CaseParams>('/:caseKey/export', async (req, res, next) => {
  try {
    const casePath = getCasePath(req.params.projectKey, req.params.caseKey);
    await getCase(req.params.projectKey, req.params.caseKey);
    const file = await zipDir(casePath, `${req.params.projectKey}-${req.params.caseKey}`);

    res.download(file.zipPath, `${req.params.projectKey}-${req.params.caseKey}.zip`, (error) => {
      file.dispose().catch(next);

      if (error) {
        next(error);
      }
    });
  } catch (error) {
    next(error);
  }
});

casesRouter.delete<CaseParams>('/:caseKey', async (req, res, next) => {
  try {
    await deleteCase(req.params.projectKey, req.params.caseKey);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

casesRouter.put<CaseParams>('/:caseKey', async (req, res, next) => {
  try {
    res.json(await updateCase(req.params.projectKey, req.params.caseKey, req.body));
  } catch (error) {
    next(error);
  }
});

casesRouter.put<CaseParams>('/:caseKey/draft', async (req, res, next) => {
  try {
    res.json(await updateCaseDraft(req.params.projectKey, req.params.caseKey, req.body));
  } catch (error) {
    next(error);
  }
});

/**
 * 校验实测检查请求参数。
 */
function parsePracticalReviewInput(body: unknown) {
  const result = practicalReviewInputSchema.safeParse(body);

  if (!result.success) {
    throw badRequest('请求参数不合法：请检查 envKey、mode 和 testFailure');
  }

  return result.data;
}

/**
 * 校验单条用例状态。
 */
function parseCaseStatus(value: unknown): CaseStatus {
  if (value === 'draft' || value === 'ready' || value === 'active') {
    return value;
  }

  throw badRequest('用例状态不合法');
}

/**
 * 校验批量状态切换请求。
 */
function parseStatusBatchInput(body: unknown) {
  if (!body || typeof body !== 'object') {
    throw badRequest('请求参数不合法：请检查用例和状态');
  }

  const value = body as { caseKeys?: unknown; status?: unknown };
  if (!Array.isArray(value.caseKeys) || !value.caseKeys.every((item) => typeof item === 'string')) {
    throw badRequest('请求参数不合法：请检查用例列表');
  }

  return {
    caseKeys: value.caseKeys,
    status: parseCaseStatus(value.status)
  };
}

export const trashRouter = Router({ mergeParams: true });

trashRouter.get<ProjectParams>('/', async (req, res, next) => {
  try {
    res.json(await listTrash(req.params.projectKey));
  } catch (error) {
    next(error);
  }
});

trashRouter.post<CaseParams>('/:caseKey/restore', async (req, res, next) => {
  try {
    res.json(await restoreTrashCase(req.params.projectKey, req.params.caseKey));
  } catch (error) {
    next(error);
  }
});

trashRouter.delete<CaseParams>('/:caseKey', async (req, res, next) => {
  try {
    await removeTrashCase(req.params.projectKey, req.params.caseKey);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
