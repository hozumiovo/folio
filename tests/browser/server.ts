import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function createTestDirectory() {
  const parent = realpathSync(tmpdir());
  const directory = mkdtempSync(join(parent, '论文 workbench-'));
  return {
    directory,
    clean() {
      if (dirname(realpathSync(directory)) !== parent) throw new Error('Unexpected test directory');
      rmSync(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
    },
  };
}

export async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'exit');
  child.kill();
  await closed;
}

export async function startTestServer(directory: string, extra: NodeJS.ProcessEnv = {}, development = false) {
  const child = spawn(process.execPath, development
    ? ['--import', 'tsx', 'server/index.ts']
    : ['dist-server/index.mjs'], {
    env: { ...process.env, PAPER_PORT: '0', PAPER_DATA_DIR: directory, ...extra },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let log = '';
  let baseURL: string;
  try {
    baseURL = await new Promise<string>((resolve, reject) => {
      const limit = setTimeout(() => reject(new Error(`Startup timed out: ${log}`)), 12000);
      child.stdout?.on('data', chunk => {
        log += String(chunk);
        const url = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (url) { clearTimeout(limit); resolve(url); }
      });
      child.stderr?.on('data', chunk => { log += String(chunk); });
      child.once('error', error => { clearTimeout(limit); reject(error); });
      child.once('exit', code => { clearTimeout(limit); reject(new Error(`Process exited (${code}): ${log}`)); });
    });
  } catch (error) {
    await stop(child);
    throw error;
  }
  return { baseURL, close: () => stop(child) };
}
