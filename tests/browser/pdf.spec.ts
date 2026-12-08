import { expect, test } from '@playwright/test';
import { samplePdf } from '../fixtures/pdf';
import { createTestDirectory, startTestServer } from './server';

test('renders a local multi-column PDF and extracts the correct page text', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.route('**/*', route => route.request().url().startsWith(server.baseURL) ? route.continue() : route.abort());
    await page.goto(server.baseURL);
    await expect(page.getByRole('heading', { name: '首页' })).toBeVisible();
    await page.getByRole('link', { name: '阅读', exact: true }).click();
    await page.getByLabel('选择 PDF').setInputFiles({
      name: '样例 论文.pdf', mimeType: 'application/pdf', buffer: await samplePdf('columns'),
    });
    await expect(page.getByText('第 1 页 / 4')).toBeVisible();
    await expect(page.locator('.textLayer')).toContainText('Left column 1');
    await expect(page.locator('.textLayer')).toContainText('Right column 1');
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.getByText('第 2 页 / 4')).toBeVisible();
    await expect(page.locator('.textLayer')).toContainText('Page 2 evidence');
    await expect(page.locator('.textLayer')).not.toContainText('Page 1 evidence');
    await expect.poll(() => page.getByLabel('原文第 2 页').locator('canvas').evaluate(canvas => {
      const surface = canvas as HTMLCanvasElement;
      const data = surface.getContext('2d')!.getImageData(0, 0, surface.width, surface.height).data;
      return data.some((value, index) => index % 4 === 0 && value < 100);
    })).toBe(true);
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('opens image-only PDFs and reports unreadable files', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL);
    await page.getByRole('link', { name: '阅读', exact: true }).click();
    const input = page.getByLabel('选择 PDF');
    await input.setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: await samplePdf('image') });
    await expect(page.getByText('该页没有可提取文字')).toBeVisible();
    await expect(page.getByLabel('原文第 1 页').locator('canvas')).toBeVisible();
    await page.getByRole('link', { name: '返回文献库' }).click();
    await input.setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-corrupt') });
    await expect(page.getByRole('alert')).toContainText('无法读取 PDF');
  } finally {
    await server.close();
    temporary.clean();
  }
});
