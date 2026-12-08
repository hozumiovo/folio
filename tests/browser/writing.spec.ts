import { expect, test } from '@playwright/test';
import { openWorkspace } from '../../server/db';
import { newReview } from '../../server/drafts';
import { records } from '../../server/records';
import type { Draft, Review } from '../../shared/drafts';
import { createTestDirectory, startTestServer } from './server';

test('outline and chapter edits are saved on navigation and exported in order', async ({ page }) => {
  const temp = createTestDirectory();
  const server = await startTestServer(temp.directory);
  try {
    await page.goto(server.baseURL);
    await page.getByRole('link', { name: '新建草稿' }).click();
    await page.getByLabel('稿件标题').fill('中文稿件');
    await page.getByRole('button', { name: '创建草稿' }).click();
    const editor = page.getByRole('textbox', { name: '正文', exact: true });
    await editor.fill('一段摘要');
    await page.getByRole('button', { name: '引言', exact: true }).click();
    await editor.fill('一段引言');
    await page.getByRole('button', { name: '调整框架' }).click();
    await page.getByRole('button', { name: '上移' }).click();
    await page.getByLabel('标题', { exact: true }).fill('研究背景');
    await page.getByRole('link', { name: '首页' }).click();
    await page.getByRole('link', { name: '继续撰写' }).click();
    await expect(editor).toHaveValue('一段引言');
    const outline = page.getByRole('navigation', { name: '章节框架' });
    await expect(outline.getByRole('button').first()).toHaveText('研究背景');
    await outline.getByRole('button', { name: '摘要' }).click();
    await expect(editor).toHaveValue('一段摘要');
    const response = await page.request.get(page.url().replace('/writing/', '/api/drafts/').split('?')[0] + '/export');
    expect(await response.text()).toContain('# 中文稿件\n\n## 研究背景\n\n一段引言\n\n## 摘要\n\n一段摘要');
  } finally { await server.close(); temp.clean(); }
});

test('pasted manuscripts persist, and review accept and skip update only their targets', async ({ page }) => {
  const temp = createTestDirectory();
  const server = await startTestServer(temp.directory);
  try {
    await page.goto(server.baseURL + '/review');
    await page.getByRole('button', { name: '粘贴正文' }).click();
    await page.getByLabel('稿件标题').fill('粘贴的测试稿');
    await page.getByLabel('待修改正文').fill('保留开头。旧句。保留结尾。');
    await page.getByRole('button', { name: '打开稿件审阅' }).click();
    await expect(page.getByRole('region', { name: '修改原文' })).toContainText('旧句。');
    const db = openWorkspace(temp.directory);
    let fixture: Review;
    try {
      const store = records(db);
      const draft = store.list<Draft>('draft')[0];
      fixture = newReview(store, draft, [
        { category: '语言表达', sectionId: draft.sections[0].id, quote: '旧句。', replacement: '新句。', explanation: '把措辞具体化。' },
        { category: '结构', explanation: '调整段落。' },
        { category: '论证', sectionId: draft.sections[0].id, quote: '保留结尾。', replacement: '另写。', explanation: '补上证据。' },
      ]);
    } finally { db.close(); }
    await page.goto(server.baseURL + '/review/' + fixture.id);
    await expect(page.locator('mark')).toHaveText('旧句。');
    await page.getByRole('button', { name: '采纳修改' }).click();
    await expect(page.getByText('已采纳并更新稿件')).toBeVisible();
    await page.getByRole('button', { name: '结构格式', exact: true }).click();
    await page.getByRole('button', { name: '跳过', exact: true }).click();
    await expect(page.getByText('已跳过', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '论证逻辑', exact: true }).click();
    await expect(page.locator('mark')).toHaveText('保留结尾。');
    await page.getByRole('link', { name: '回到撰写' }).click();
    await expect(page.getByRole('textbox', { name: '正文', exact: true })).toHaveValue('保留开头。新句。保留结尾。');
    await page.getByRole('textbox', { name: '正文', exact: true }).fill('保留开头。新句。作者已更改。');
    await expect(page.getByText('已保存', { exact: true })).toBeVisible();
    await page.goto(server.baseURL + '/review/' + fixture.id + '?suggestion=' + fixture.suggestions[2].id);
    await page.getByRole('button', { name: '采纳修改' }).click();
    await expect(page.getByRole('alert')).toContainText('原句已变化');
    await expect(page.getByRole('region', { name: '修改原文' })).toContainText('作者已更改。');
    await page.getByRole('link', { name: '首页' }).click();
    await page.getByRole('link', { name: '继续修改' }).click();
    await expect(page.getByText('补上证据。')).toBeVisible();
  } finally { await server.close(); temp.clean(); }
});
