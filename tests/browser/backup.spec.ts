import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { samplePdf } from '../fixtures/pdf';
import { createTestDirectory, startTestServer } from './server';

test('backups persist documents and annotations, exclude credentials, and reject corrupt or incomplete archives', async ({ page }) => {
  const first = createTestDirectory();
  const second = createTestDirectory();
  const source = await startTestServer(first.directory);
  const destination = await startTestServer(second.directory);
  try {
    const response = await page.request.put(source.baseURL + '/api/ai/settings', { data: {
      endpoint: 'https://example.org/v1/chat/completions', model: 'test', key: 'must-not-be-in-backup',
    } });
    expect(response.ok()).toBe(true);
    const originalPdf = await samplePdf();
    await page.goto(source.baseURL + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles({ name: 'original.pdf', mimeType: 'application/pdf', buffer: originalPdf });
    await page.getByRole('button', { name: '精读', exact: true }).click();
    await page.getByRole('button', { name: '下一页' }).click();
    await page.getByLabel('本页笔记').fill('从备份恢复的页内批注');
    await page.getByRole('button', { name: '保存笔记' }).click();
    await expect(page.getByText('笔记已保存')).toBeVisible();
    await page.goto(source.baseURL + '/writing?new=1');
    await page.getByLabel('稿件标题').fill('备份测试稿');
    await page.getByRole('button', { name: '创建草稿' }).click();
    await page.getByRole('textbox', { name: '正文', exact: true }).fill('这段文字在备份中。');
    await expect(page.getByText('已保存', { exact: true })).toBeVisible();
    await page.goto(source.baseURL + '/settings?tab=backup');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: '备份全部数据' }).click();
    const content = readFileSync((await (await download).path())!);
    const unpacked = unzipSync(content);
    const pdfPath = Object.keys(unpacked).find(path => path.startsWith('pdf/'))!;
    expect(Buffer.from(unpacked[pdfPath])).toEqual(originalPdf);
    expect(strFromU8(unpacked['workspace.json'])).not.toContain('must-not-be-in-backup');
    expect(Object.keys(unpacked)).toHaveLength(3);
    await page.goto(destination.baseURL + '/settings?tab=backup');
    const picker = page.getByLabel('从备份恢复');
    const upload = (buffer: Buffer) => picker.setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer });
    await upload(content);
    await expect(page.getByText('1 篇文献、1 份 PDF、1 份稿件', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: '确认恢复' }).click();
    await expect(page.getByText('工作区已恢复。', { exact: false })).toBeVisible();
    const settings = await page.request.get(destination.baseURL + '/api/ai/settings');
    expect(await settings.json()).toEqual({
      endpoint: 'https://example.org/v1/chat/completions', model: 'test', configured: true, hasKey: false,
    });
    await upload(Buffer.from('not a zip'));
    await expect(page.getByRole('alert')).toContainText('无法读取备份');
    delete unpacked[pdfPath];
    await upload(Buffer.from(zipSync(unpacked)));
    await expect(page.getByRole('alert')).toContainText('无法读取备份');
    await page.getByRole('link', { name: '首页' }).click();
    await page.getByRole('link', { name: '继续撰写' }).click();
    await expect(page.getByRole('textbox', { name: '正文', exact: true })).toHaveValue('这段文字在备份中。');
    await page.getByRole('link', { name: '阅读', exact: true }).click();
    await page.getByRole('link', { name: '精读', exact: true }).click();
    await expect(page.getByText('从备份恢复的页内批注')).toBeVisible();
    await expect(page.locator('.textLayer')).toContainText('Page 2 evidence');
  } finally {
    await source.close(); await destination.close();
    first.clean(); second.clean();
  }
});
