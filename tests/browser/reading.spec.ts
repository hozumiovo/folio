import { writeFileSync, unlinkSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { samplePdf } from '../fixtures/pdf';
import { aiResponse } from '../fixtures/providers';
import { dimensions } from '../../shared/ai';
import { createTestDirectory, startTestServer } from './server';

test('stored PDF, normalized highlight, notes and page survive navigation and service restart', async ({ page }) => {
  const temporary = createTestDirectory();
  let server = await startTestServer(temporary.directory);
  try {
    const file = join(temporary.directory, '原始 论文.pdf');
    writeFileSync(file, await samplePdf());
    await page.goto(server.baseURL + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles(file);
    await expect(page.locator('.textLayer')).toContainText('Page 1 evidence');
    unlinkSync(file);
    await page.getByRole('button', { name: '精读', exact: true }).click();
    await page.getByRole('button', { name: '下一页' }).click();
    const text = page.locator('.textLayer span').filter({ hasText: 'Page 2 evidence' });
    await expect(text).toHaveCount(1);
    await text.evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
    await page.getByRole('button', { name: '高亮选中文字' }).click();
    await expect(page.getByText('高亮已保存')).toBeVisible();
    const mark = page.locator('.pdf-highlights span').first();
    const before = await mark.boundingBox();
    await page.getByLabel('缩放').selectOption('1.5');
    await expect.poll(async () => (await mark.boundingBox())!.width / before!.width).toBeCloseTo(1.5, 1);
    await page.getByLabel('本页笔记').fill('核对第 2 页');
    await page.getByRole('button', { name: '保存笔记' }).click();
    await expect(page.getByText('笔记已保存')).toBeVisible();
    await page.getByRole('button', { name: '标记为待精读' }).click();
    await expect(page.getByRole('button', { name: '已标记待精读' })).toBeVisible();
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.locator('.pdf-highlights span')).toHaveCount(0);
    await expect(page.getByText('核对第 2 页')).toHaveCount(0);
    await page.getByRole('button', { name: '上一页' }).click();
    await expect(page.getByText('核对第 2 页')).toBeVisible();
    await expect.poll(async () => {
      const response = await page.request.get(server.baseURL + '/api/workspace/resume');
      return (await response.json()).page;
    }).toBe(2);
    await server.close();
    server = await startTestServer(temporary.directory);
    await page.goto(server.baseURL);
    await page.getByRole('link', { name: '继续阅读' }).click();
    await expect(page.getByRole('button', { name: '精读', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.textLayer')).toContainText('Page 2 evidence');
    await expect(mark).toBeVisible();
    await expect(page.getByText('核对第 2 页')).toBeVisible();
    await page.getByRole('link', { name: '返回文献库' }).click();
    await expect(page.getByText('第 2 页 / 4 · 待精读')).toBeVisible();
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('switches layouts on the current page, scrolls by wheel and retains direct page jumps', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles({ name: 'layout.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
    await expect(page.getByRole('heading', { name: '原文', exact: true })).toBeVisible();
    const next = page.getByRole('button', { name: '下一页' });
    await expect(next).toHaveText('→');
    await next.click();
    await expect(page.getByText('第 2 页 / 4', { exact: true })).toBeVisible();
    const layout = page.getByLabel('阅读方式');
    await layout.selectOption('scroll');
    const scroll = page.getByLabel('上下滚动原文');
    await expect(page.getByText('第 2 页 / 4', { exact: true })).toBeVisible();
    await expect(scroll.locator('[data-page="2"] .textLayer')).toContainText('Page 2 evidence');
    await scroll.hover();
    await page.mouse.wheel(0, 485);
    await expect(page.getByText('第 3 页 / 4', { exact: true })).toBeVisible();
    const jump = page.getByRole('spinbutton', { name: /跳到第/ });
    await jump.fill('4');
    await jump.press('Enter');
    await expect(page.getByText('第 4 页 / 4', { exact: true })).toBeVisible();
    await expect(scroll.locator('[data-page="4"] .textLayer')).toContainText('Page 4 evidence');
    await expect.poll(async () => scroll.evaluate(node => {
      const last = node.querySelector<HTMLElement>('[data-page="4"]')!;
      return Math.abs(last.getBoundingClientRect().top - node.getBoundingClientRect().top);
    })).toBeLessThan(12);
    await page.reload();
    await expect(layout).toHaveValue('scroll');
    await expect(page.getByText('第 4 页 / 4', { exact: true })).toBeVisible();
    await layout.selectOption('paged');
    await expect(page.getByRole('button', { name: '上一页' })).toHaveText('←');
    await expect(next).toBeDisabled();
    await jump.fill('1');
    await jump.press('Enter');
    await expect(page.locator('.textLayer')).toContainText('Page 1 evidence');
  } finally { await server.close(); temporary.clean(); }
});

test('unconfigured AI shows a setup link and returns to the same reading page', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
    await page.getByRole('button', { name: '下一页' }).click();
    await page.getByRole('button', { name: '生成导读' }).click();
    await page.getByRole('button', { name: '提交并生成' }).click();
    await expect(page.getByRole('alert')).toContainText('请先配置在线 AI');
    await page.getByRole('link', { name: '前往配置在线 AI' }).click();
    await expect(page.getByLabel('兼容接口地址')).toBeVisible();
    await expect(page.getByLabel('访问密钥')).toHaveAttribute('type', 'password');
    await page.getByRole('link', { name: '返回原页面' }).click();
    await expect(page.getByText('第 2 页 / 4', { exact: true })).toBeVisible();
  } finally { await server.close(); temporary.clean(); }
});

test('guide reports live batches and summary, cancels upstream, and saves a successful retry', async ({ page }) => {
  const temporary = createTestDirectory();
  const replies: ServerResponse[] = [];
  const provider = createServer((req, res) => {
    req.resume();
    req.once('end', () => replies.push(res));
  }).listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const address = provider.address();
  if (!address || typeof address === 'string') throw Error('Missing provider');
  const server = await startTestServer(temporary.directory, { PAPER_AI_TIMEOUT_MS: '12000' });
  const outcome = Object.fromEntries(dimensions.map(label => [label, [{ detail: `测试${label}` }]]));
  async function reply(count: number) {
    await expect.poll(() => replies.length).toBe(count);
    replies[count - 1].setHeader('Content-Type', 'application/json');
    replies[count - 1].end(JSON.stringify(aiResponse(JSON.stringify(outcome))));
  }
  async function generate() {
    await page.getByRole('button', { name: '生成导读', exact: true }).click();
    await page.getByRole('button', { name: '提交并生成' }).click();
  }
  try {
    const settings = await page.request.put(server.baseURL + '/api/ai/settings', {
      data: { endpoint: `http://127.0.0.1:${address.port}/chat`, model: 'test' },
    });
    expect(settings.ok()).toBe(true);
    await page.goto(server.baseURL + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer: await samplePdf('long') });
    await generate();
    await expect(page.getByRole('status').filter({ hasText: '在线 AI 正在处理第 1 / 2 批' })).toBeVisible();
    await expect.poll(() => replies.length).toBe(1);
    await page.getByRole('button', { name: '取消生成' }).click();
    await expect(page.getByText('已取消生成')).toBeVisible();
    await expect.poll(() => replies[0]?.destroyed).toBe(true);
    const guideURL = page.url().replace('/reading/', '/api/ai/guide/').split('?')[0];
    expect(await (await page.request.get(guideURL)).json()).toBeNull();

    await generate();
    await expect(page.getByText('在线 AI 正在处理第 1 / 2 批')).toBeVisible();
    await reply(2);
    await expect(page.getByText('在线 AI 正在处理第 2 / 2 批')).toBeVisible();
    await reply(3);
    await expect(page.getByText('已完成 2 批，正在汇总导读')).toBeVisible();
    await reply(4);
    await expect(page.getByText('导读已生成')).toBeVisible();
    await expect(page.getByText('测试论文大框架')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('粗读维度').getByRole('button')).toHaveCount(4);
    await expect(page.getByText('测试论文大框架')).toBeVisible();
    expect(await (await page.request.get(guideURL)).json()).toEqual(outcome);
  } finally {
    await server.close();
    provider.closeAllConnections();
    await new Promise<void>(resolve => provider.close(() => resolve()));
    temporary.clean();
  }
});
