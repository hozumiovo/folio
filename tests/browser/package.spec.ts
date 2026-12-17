import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type Browser } from '@playwright/test';
import { samplePdf } from '../fixtures/pdf';
import { createTestDirectory } from './server';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

test('Windows desktop executable opens a single native window and restores saved work after an offline restart', async () => {
  test.setTimeout(60000);
  const temporary = createTestDirectory();
  const app = join(temporary.directory, '新位置 PaperWorkbench');
  const workspace = join(temporary.directory, '独立 工作区');
  mkdirSync(app);
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  writeFileSync(join(app, 'distribution.zip'), readFileSync(resolve(`release/Folio-${version}-windows-${process.arch}.zip`)));
  const unpacked = spawnSync('tar.exe', ['-xf', 'distribution.zip'], { cwd: app, windowsHide: true });
  expect(unpacked.status, unpacked.stderr.toString()).toBe(0);
  const installed = join(app, 'Folio');
  const runtime = join(installed, 'runtime', 'node.exe');
  const port = await freePort();
  const debugPort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const debuggerUrl = `http://127.0.0.1:${debugPort}`;
  const launch = () => spawn(join(installed, 'Folio.exe'), [], {
    cwd: temporary.directory,
    env: { ...process.env, PAPER_DATA_DIR: workspace, PAPER_PORT: String(port),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stop = () => new Promise<void>(resolve => {
    if (!child.pid || child.exitCode !== null) { resolve(); return; }
    const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.once('exit', () => resolve());
  });
  let browser: Browser | undefined;
  async function openWindow() {
    await expect.poll(async () => {
      const response = await fetch(debuggerUrl + '/json/list').catch(() => null);
      return response?.ok && (await response.json()).some((target: { url: string }) => target.url.startsWith(base));
    }, { timeout: 18000 }).toBe(true);
    browser = await chromium.connectOverCDP(debuggerUrl);
    const context = browser.contexts()[0];
    // Run the installed app without external page access.
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const page = context.pages().find(candidate => candidate.url().startsWith(base))!;
    await expect(page).toHaveTitle('Folio');
    expect(await page.evaluate(() => Reflect.get(window, 'folioDesktop'))).toBe(true);
    const titleCommand = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n(Get-Process -Id ${child.pid}).MainWindowTitle`;
    expect(spawnSync('powershell.exe', ['-NoProfile', '-Command', titleCommand], {
      encoding: 'utf8', windowsHide: true,
    }).stdout.trim()).toBe('Folio');
    return page;
  }
  let child = launch();
  try {
    expect(spawnSync(runtime, ['--version'], { encoding: 'utf8', windowsHide: true }).stdout).toMatch(/^v24\./);
    const page = await openWindow();
    await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await page.getByRole('link', { name: '首页', exact: true }).click();
    const secondLaunch = launch();
    expect((await once(secondLaunch, 'exit'))[0]).toBe(0);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 243)');
    await expect(page.locator('.home-view')).toHaveCSS('background-image', /rgb\(191, 207, 249\).*rgb\(182, 231, 221\)/);
    await expect(page.locator('.planet-globe img')).toHaveJSProperty('naturalWidth', 640);
    await expect.poll(() => page.evaluate(async () => (await document.fonts.load('32px Explora')).some(font => font.status === 'loaded'))).toBe(true);
    await page.getByRole('link', { name: '导入 PDF' }).click();
    await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 243)');
    await page.getByLabel('选择 PDF').setInputFiles({ name: '纸质样本.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
    await page.getByRole('button', { name: '精读', exact: true }).click();
    await page.getByRole('button', { name: '下一页' }).click();
    await page.getByLabel('本页笔记').fill('重开后仍应看到的笔记');
    await page.getByRole('button', { name: '保存笔记' }).click();
    await expect(page.getByText('笔记已保存')).toBeVisible();
    await page.getByRole('link', { name: '撰写', exact: true }).click();
    await page.getByRole('button', { name: '新建草稿' }).click();
    await page.getByLabel('稿件标题').fill('离线草稿');
    await page.getByRole('button', { name: '创建草稿' }).click();
    await expect(page.getByText('已保存', { exact: true })).toBeVisible();
    const now = new Date();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(now.getTime() + 1000));
    await page.getByRole('textbox', { name: '正文', exact: true }).fill('重开后仍应看到的草稿');
    await expect(page.getByText('待保存', { exact: true })).toBeVisible();
    const exited = once(child, 'exit');
    const closed = spawnSync('powershell.exe', ['-NoProfile', '-Command', `if (!(Get-Process -Id ${child.pid}).CloseMainWindow()) { exit 1 }`], { windowsHide: true });
    expect(closed.status, closed.stderr.toString()).toBe(0);
    expect((await exited)[0]).toBe(0);
    await expect.poll(() => fetch(base + '/api/health').then(() => false).catch(() => true)).toBe(true);
    await browser?.close();
    browser = undefined;
    child = launch();
    const reopened = await openWindow();
    await expect(reopened.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await reopened.getByRole('link', { name: '继续撰写' }).click();
    await expect(reopened.getByRole('textbox', { name: '正文', exact: true })).toHaveValue('重开后仍应看到的草稿');
    await reopened.getByRole('link', { name: '阅读', exact: true }).click();
    await reopened.getByRole('link', { name: '精读', exact: true }).click();
    await expect(reopened.locator('.textLayer')).toContainText('Page 2 evidence');
    await expect(reopened.getByText('重开后仍应看到的笔记')).toBeVisible();
  } finally { await browser?.close(); await stop(); temporary.clean(); }
});
