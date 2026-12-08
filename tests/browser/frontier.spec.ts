import { expect, test } from '@playwright/test';
import { samplePdf } from '../fixtures/pdf';
import { createTestDirectory, startTestServer } from './server';

test('settings lists research directions, journal choices and custom ISSN', async ({ page }) => {
  const temp = createTestDirectory();
  const server = await startTestServer(temp.directory);
  try {
    await page.goto(server.baseURL + '/settings?tab=subscriptions');
    const type = page.getByLabel('订阅类型');
    await type.selectOption('方向');
    await page.getByRole('combobox', { name: '研究方向', exact: true }).selectOption({ label: '物理信息神经网络（PINN）' });
    await page.getByRole('button', { name: '添加订阅' }).click();
    await expect(page.getByRole('heading', { name: '物理信息神经网络（PINN）' })).toBeVisible();
    await type.selectOption('期刊');
    await page.getByRole('combobox', { name: '期刊', exact: true }).selectOption({ label: 'Icarus' });
    await page.getByRole('button', { name: '添加订阅' }).click();
    await expect(page.getByRole('heading', { name: 'Icarus', exact: true })).toBeVisible();
    await type.selectOption('期刊');
    await page.getByRole('combobox', { name: '期刊', exact: true }).selectOption('custom');
    await page.getByLabel('期刊 ISSN').fill('0000-0001');
    await page.getByRole('button', { name: '添加订阅' }).click();
    await expect(page.getByRole('alert')).toContainText('请输入有效的期刊 ISSN');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Icarus', exact: true })).toBeVisible();
  } finally { await server.close(); temp.clean(); }
});

test('discovers a real arXiv or Crossref paper, previews it, and attaches a PDF to its library entry', async ({ page }) => {
  test.setTimeout(60000);
  const temp = createTestDirectory();
  const server = await startTestServer(temp.directory);
  try {
    await page.goto(server.baseURL + '/settings?tab=subscriptions');
    await page.getByLabel('订阅内容').fill('physics-informed neural networks');
    await page.getByRole('button', { name: '添加订阅' }).click();
    await expect(page.getByRole('heading', { name: 'physics-informed neural networks', exact: true })).toBeVisible();
    await page.getByRole('link', { name: '首页' }).click();
    const preview = page.getByRole('region', { name: '每日前沿预览' });
    await expect(preview.getByText('最近成功更新', { exact: false })).toBeVisible({ timeout: 25000 });
    const item = preview.getByRole('article').first();
    await expect(item).toBeVisible();
    await item.getByText('查看摘要').click();
    const rawLink = await item.getByRole('link', { name: '打开原文' }).getAttribute('href');
    expect(rawLink).toMatch(/^https:\/\/(arxiv\.org|doi\.org)\//);
    const title = await item.getByRole('heading').innerText();
    await preview.getByRole('link', { name: '查看全部 →' }).click();
    const found = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await found.getByRole('button', { name: '加入待阅读', exact: true }).click();
    await expect(found.getByRole('button', { name: '已加入待阅读' })).toBeDisabled();
    await page.getByRole('link', { name: '阅读', exact: true }).click();
    const saved = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await expect(saved).toHaveCount(1);
    await saved.getByLabel('补充 PDF').setInputFiles({ name: 'fixture.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
    await expect(page.locator('.textLayer')).toContainText('Page 1 evidence');
    await page.getByRole('link', { name: '返回文献库' }).click();
    await expect(saved).toContainText('第 1 页 / 4');
    await expect(saved).toHaveCount(1);
  } finally { await server.close(); temp.clean(); }
});
