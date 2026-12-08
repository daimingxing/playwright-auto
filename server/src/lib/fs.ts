import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * 确保目录存在。
 */
export async function ensureDir(path: string) {
  await mkdir(path, { recursive: true });
}

const writeQueues = new Map<string, Promise<void>>();

/**
 * 写入格式化 JSON 文件（同路径串行化写入，避免 Windows 下并发 rename 触发 EPERM）。
 */
export async function writeJson(path: string, value: unknown) {
  const previous = writeQueues.get(path) ?? Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    await ensureDir(dirname(path));
    const tempPath = `${path}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;

    try {
      await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      await rename(tempPath, path);
    } catch (error) {
      await rm(tempPath, { force: true });
      throw error;
    }
  });

  writeQueues.set(path, task);
  try {
    await task;
  } finally {
    if (writeQueues.get(path) === task) {
      writeQueues.delete(path);
    }
  }
}

/**
 * 读取 JSON 文件。
 */
export async function readJson<T>(path: string) {
  const text = await readFile(path, 'utf8');
  return JSON.parse(text) as T;
}

/**
 * 移动文件或目录。
 */
export async function movePath(from: string, to: string) {
  await ensureDir(dirname(to));
  await rename(from, to);
}
