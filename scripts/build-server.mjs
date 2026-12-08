import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const rootDir = process.cwd();
const outDir = resolve(rootDir, 'dist');

async function buildServer() {
  await mkdir(resolve(outDir, 'server'), { recursive: true });

  await Promise.all([
    build({
      entryPoints: [resolve(rootDir, 'server/src/index.ts')],
      outfile: resolve(outDir, 'server/index.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      packages: 'external',
      sourcemap: false,
      logLevel: 'info'
    }),
    build({
      entryPoints: [resolve(rootDir, 'playwright.config.ts')],
      outfile: resolve(outDir, 'playwright.config.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      packages: 'external',
      sourcemap: false,
      logLevel: 'info'
    })
  ]);

  console.log('后端与独立 Playwright 配置构建完成：dist/server/index.mjs, dist/playwright.config.mjs');
}

buildServer().catch((error) => {
  console.error('后端构建失败：', error);
  process.exit(1);
});
