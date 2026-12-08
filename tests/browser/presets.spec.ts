import { expect, test } from '@playwright/test';
import { createTestDirectory, startTestServer } from './server';

test('creates and edits named outlines, then uses the saved chapter order after a service restart', async ({ page }) => {
  const temporary = createTestDirectory();
  let server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL + '/writing');
    const panel = page.getByRole('complementary', { name: '论文框架' });
    const picker = panel.getByRole('combobox', { name: '选择论文框架' });
    await panel.getByRole('button', { name: '自定义', exact: true }).click();
    await panel.getByLabel('框架名称').fill('短篇报告');
    await panel.getByLabel('章节名称（每行一节）').fill('摘要\n研究过程\n结果');
    await panel.getByRole('button', { name: '保存框架' }).click();
    await expect(panel.getByRole('status')).toHaveText('已保存');
    await panel.getByRole('button', { name: '编辑', exact: true }).click();
    await panel.getByLabel('框架名称').fill('实验报告');
    await panel.getByLabel('章节名称（每行一节）').fill('研究过程\n实验结果');
    await panel.getByRole('button', { name: '保存框架' }).click();
    await expect(panel.getByRole('status')).toHaveText('已保存');

    await server.close();
    server = await startTestServer(temporary.directory);
    await page.goto(server.baseURL + '/writing');
    await expect(picker.getByRole('option', { name: '实验报告' })).toHaveCount(1);
    await expect(picker.getByRole('option', { name: '短篇报告' })).toHaveCount(0);
    await picker.selectOption({ label: '实验报告' });
    await expect(panel.getByRole('listitem')).toHaveText(['研究过程', '实验结果']);
    await page.getByRole('button', { name: '新建草稿' }).click();
    await page.getByLabel('稿件标题').fill('采样对比');
    await page.getByRole('button', { name: '创建草稿' }).click();
    const chapters = page.getByRole('navigation', { name: '章节框架' });
    await expect(chapters.getByRole('button')).toHaveText(['研究过程', '实验结果', '调整框架']);
  } finally { await server.close(); temporary.clean(); }
});

test('saved review plans can be reused and the review retains its own copy of the criteria', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL + '/review');
    const panel = page.getByRole('complementary', { name: '审阅维度' });
    const picker = panel.getByRole('combobox', { name: '选择审阅维度' });
    await panel.getByRole('button', { name: '自定义', exact: true }).click();
    await panel.getByLabel('方案名称').fill('实验审阅');
    await panel.getByLabel('审阅要求（每行一项）').fill('检查对照组\n核对样本量');
    await panel.getByRole('button', { name: '保存方案' }).click();
    await expect(panel.getByRole('status')).toHaveText('已保存');
    await page.reload();
    await expect(picker.getByRole('option', { name: '实验审阅' })).toHaveCount(1);
    await picker.selectOption({ label: '实验审阅' });
    await page.getByRole('button', { name: '粘贴正文' }).click();
    await page.getByLabel('稿件标题').fill('对照实验');
    await page.getByLabel('待修改正文').fill('两组采用等量样本。');
    await page.getByRole('button', { name: '打开稿件审阅' }).click();
    const review = page.getByRole('region', { name: '修改建议' });
    await review.getByText('审阅方案 · 实验审阅').click();
    await expect(review.getByText('检查对照组')).toBeVisible();
    await page.getByRole('link', { name: '返回审阅列表' }).click();
    await expect(picker.getByRole('option', { name: '实验审阅' })).toHaveCount(1);
    await picker.selectOption({ label: '实验审阅' });
    await panel.getByRole('button', { name: '编辑', exact: true }).click();
    await panel.getByLabel('审阅要求（每行一项）').fill('核对随机化方法');
    await panel.getByRole('button', { name: '保存方案' }).click();
    await expect(panel.getByRole('status')).toHaveText('已保存');
    await page.getByRole('link', { name: '继续审阅' }).click();
    await review.getByText('审阅方案 · 实验审阅').click();
    await expect(review.getByText('检查对照组')).toBeVisible();
    await expect(review.getByText('核对随机化方法')).toHaveCount(0);
    await page.getByRole('button', { name: '生成修改建议' }).click();
    await expect(review.getByText('当前方案中的审阅要求会随所选正文一起提交。')).toBeVisible();
  } finally { await server.close(); temporary.clean(); }
});
