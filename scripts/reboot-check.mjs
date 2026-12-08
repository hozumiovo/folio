import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { samplePdf } from '../tests/fixtures/pdf.ts';

const phase = process.argv[2];
assert(process.platform === 'win32' && ['prepare', 'verify'].includes(phase), 'Use prepare or verify on Windows');
const folder = resolve('release/reboot-check');
const marker = join(folder, 'test-state.json');
const database = join(folder, 'workspace', 'workspace.sqlite');
const address = 'http://127.0.0.1:4381';
const note = '系统重启后应保留这条第 4 页笔记';
const body = '这段中文正文必须在 Windows 重启后保留。';
const boot = spawnSync('powershell.exe', ['-NoProfile', '-Command',
  '(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString("o")',
], { encoding: 'utf8', windowsHide: true });
assert.equal(boot.status, 0, boot.stderr);
const bootTime = boot.stdout.trim();
assert(Number.isFinite(Date.parse(bootTime)), 'Could not read Windows boot time');
if (phase === 'prepare') {
  assert(!existsSync(folder), 'An existing reboot check workspace is already present');
  mkdirSync(folder, { recursive: true });
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const archive = resolve(`release/PaperWorkbench-${version}-windows-${process.arch}.zip`);
  writeFileSync(join(folder, 'distribution.zip'), readFileSync(archive));
  const extracted = spawnSync('tar.exe', ['-xf', 'distribution.zip'], { cwd: folder, windowsHide: true });
  assert.equal(extracted.status, 0, extracted.stderr.toString());
} else {
  const before = JSON.parse(readFileSync(marker, 'utf8'));
  assert(Date.parse(bootTime) > Date.parse(before.bootTime), 'Windows has not been restarted since prepare');
  for (const url of ['https://api.crossref.org/', 'https://www.microsoft.com/']) {
    const reachable = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(4000) }).then(() => true, () => false);
    assert(!reachable, 'Disconnect Wi-Fi and Ethernet, then run verify again');
  }
}

const child = spawn('cmd.exe', ['/d', '/c', 'Start.cmd'], {
  cwd: join(folder, 'PaperWorkbench'), windowsHide: true,
  env: { ...process.env, PAPER_PORT: '4381', PAPER_DATA_DIR: join(folder, 'workspace'), PAPER_NO_BROWSER: '1' },
  stdio: 'ignore',
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    const response = await fetch(address + '/api/health').catch(() => null);
    if (response?.ok && (await response.json()).app === 'paper-workbench') { ready = true; break; }
    await setTimeout(200);
  }
  assert(ready, 'The extracted app could not start on port 4381');
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  if (phase === 'prepare') {
    await page.goto(address + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles({ name: '重启验收.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
    await page.getByRole('button', { name: '精读', exact: true }).click();
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '下一页' }).click();
    await page.getByLabel('本页笔记').fill(note);
    await page.getByRole('button', { name: '保存笔记' }).click();
    await page.getByText('笔记已保存').waitFor();
    const paperId = new URL(page.url()).pathname.split('/').at(-1);
    await page.goto(address + '/writing?new=1');
    await page.getByLabel('稿件标题').fill('Windows 重启验收稿');
    await page.getByRole('button', { name: '创建草稿' }).click();
    await page.getByRole('textbox', { name: '正文', exact: true }).fill(body);
    await page.getByText('已保存', { exact: true }).waitFor();
    await page.getByRole('button', { name: '送去修改 →' }).click();
    await page.getByRole('heading', { name: '原文', exact: true }).waitFor();
    const reviewId = new URL(page.url()).pathname.split('/').at(-1);
    const db = new DatabaseSync(database);
    try {
      const save = db.prepare('INSERT INTO records VALUES (?, ?, ?)');
      const names = ['论文大框架', '逻辑链', '方法论', '核心结论'];
      save.run('guide', paperId, JSON.stringify(Object.fromEntries(names.map(name => [name,
        [{ detail: name + '重启验收样本', page: 4, quote: 'Page 4 evidence' }],
      ]))));
      const getReview = db.prepare("SELECT value FROM records WHERE kind = 'review' AND id = ?");
      const review = JSON.parse(getReview.get(reviewId).value);
      review.suggestions.push({ id: crypto.randomUUID(), category: '结构', explanation: '查看重启前保存的审阅状态。', status: 'skipped' });
      review.activeId = review.suggestions[0].id;
      db.prepare("UPDATE records SET value = ? WHERE kind = 'review' AND id = ?").run(JSON.stringify(review), reviewId);
      const subscription = { id: crypto.randomUUID(), kind: '关键词', query: 'reboot-check-fixture' };
      save.run('subscription', subscription.id, JSON.stringify(subscription));
    } finally { db.close(); }
    writeFileSync(marker, JSON.stringify({ bootTime }, null, 2));
    console.log('READY. Restart Windows, disconnect the external network, then run verify.');
  } else {
    await page.goto(address);
    await page.getByRole('link', { name: '继续修改' }).click();
    await page.getByText('已跳过', { exact: true }).waitFor();
    await page.getByRole('link', { name: '回到撰写' }).click();
    assert.equal(await page.getByRole('textbox', { name: /^(章节)?正文$/ }).inputValue(), body);
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: /^(论文)?阅读$/ }).click();
    await page.getByRole('link', { name: '精读', exact: true }).click();
    await page.getByText(note, { exact: true }).waitFor();
    await page.locator('.textLayer').getByText('Page 4 evidence').waitFor();
    await page.getByRole('button', { name: '粗读', exact: true }).click();
    await page.getByRole('button', { name: '核心结论', exact: true }).click();
    await page.getByText('核心结论重启验收样本').waitFor();
    await page.getByRole('link', { name: '数据与设置' }).click();
    await page.getByRole('heading', { name: 'reboot-check-fixture' }).waitFor();
    const result = { status: 'PASS', verifiedAt: new Date().toISOString(), bootTime };
    writeFileSync(join(folder, 'result.json'), JSON.stringify(result, null, 2));
    console.log('PASS: Windows reboot, offline startup, PDF, note, guide, draft, review and subscription.');
  }
} finally {
  await browser?.close();
  if (child.pid && child.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
}
