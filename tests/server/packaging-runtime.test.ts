import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app';
import { resolveNodeModulesPath, resolvePlaywrightConfigPath } from '../../server/src/services/playwright/playwright-cli';

describe('打包运行时单端口与路径解析', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    delete process.env.PLAYWRIGHT_AUTO_WEB_DIR;
    delete process.env.PLAYWRIGHT_AUTO_PW_CONFIG;

    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('在绿色包目录结构下自动识别 app/playwright.config.mjs 与 app/node_modules', async () => {
    const bundleDir = await mkdtemp(join(tmpdir(), 'playwright-auto-bundle-'));
    tempDirs.push(bundleDir);

    await mkdir(join(bundleDir, 'app', 'node_modules'), { recursive: true });
    await writeFile(join(bundleDir, 'app', 'playwright.config.mjs'), 'export default {};\n', 'utf8');

    expect(resolvePlaywrightConfigPath(bundleDir)).toBe(join(bundleDir, 'app', 'playwright.config.mjs'));
    expect(resolveNodeModulesPath(bundleDir)).toBe(join(bundleDir, 'app', 'node_modules'));
  });

  it('存在前端静态产物时支持单端口托管、SPA 路由回退及同源自定义端口访问', async () => {
    const webDir = await mkdtemp(join(tmpdir(), 'playwright-auto-web-'));
    tempDirs.push(webDir);

    await writeFile(join(webDir, 'index.html'), '<!doctype html><html><body>SPA_OK</body></html>', 'utf8');
    process.env.PLAYWRIGHT_AUTO_WEB_DIR = webDir;

    const app = createApp();

    const homeRes = await request(app).get('/');
    expect(homeRes.status).toBe(200);
    expect(homeRes.text).toContain('SPA_OK');

    const deepRouteRes = await request(app).get('/projects/demo/ai-imports');
    expect(deepRouteRes.status).toBe(200);
    expect(deepRouteRes.text).toContain('SPA_OK');

    const sameOriginRes = await request(app)
      .get('/health')
      .set('Host', 'localhost:3080')
      .set('Origin', 'http://localhost:3080');
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.body).toEqual({ ok: true });

    const api404Res = await request(app).get('/api/not-found-endpoint');
    expect(api404Res.status).toBe(404);
  });
});
