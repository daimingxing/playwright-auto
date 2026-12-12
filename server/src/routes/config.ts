import { testModelConnection } from '../services/ai/test-model-connection';
import { Router } from 'express';
import { getAiConfigView, resolveTestModel, saveAiConfig } from '../lib/app-config';

export const configRouter = Router();

configRouter.get('/ai', (_req, res, next) => {
  try {
    res.json(getAiConfigView());
  } catch (error) {
    next(error);
  }
});

configRouter.put('/ai', (req, res, next) => {
  try {
    res.json(saveAiConfig(req.body));
  } catch (error) {
    next(error);
  }
});

configRouter.post('/ai/test', async (req, res, next) => {
  try {
    res.json(await testModelConnection(resolveTestModel(req.body)));
  } catch (error) {
    next(error);
  }
});
