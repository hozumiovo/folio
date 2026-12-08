import { expect, test } from '@playwright/test';
import { setTimeout as delay } from 'node:timers/promises';
import { samplePdf } from '../fixtures/pdf';
import { createTestDirectory, startTestServer } from './server';

test('real provider translates, answers, guides with original pages and reviews a synthetic manuscript', async ({ page }) => {
  test.setTimeout(360000);
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory, { PAPER_AI_TIMEOUT_MS: '55000' });
  const interval = process.env.PAPER_LIVE_AI_URL ? 0 : 47000;
  let lastResponse = 0;
  async function invoke(endpoint: string, button: string) {
    await delay(Math.max(0, lastResponse + interval - Date.now()));
    const response = page.waitForResponse(res => res.url() === server.baseURL + '/api/ai/' + endpoint && res.request().method() === 'POST', { timeout: 60000 });
    await page.getByRole('button', { name: button }).click();
    const result = await response;
    lastResponse = Date.now();
    expect(result.ok(), result.ok() ? endpoint : await result.text()).toBe(true);
  }
  try {
    await page.goto(server.baseURL + '/settings?tab=ai');
    await page.getByLabel('兼容接口地址').fill(process.env.PAPER_LIVE_AI_URL ?? 'https://text.pollinations.ai/openai');
    await page.getByLabel('模型', { exact: true }).fill(process.env.PAPER_LIVE_AI_MODEL ?? 'openai-fast');
    if (process.env.PAPER_LIVE_AI_KEY) await page.getByLabel('访问密钥').fill(process.env.PAPER_LIVE_AI_KEY);
    await invoke('connection', '保存并测试连接');
    await expect(page.getByText('在线 AI 连接成功')).toBeVisible({ timeout: 60000 });
    await page.goto(server.baseURL + '/writing?new=1');
    await page.getByLabel('稿件标题').fill('Synthetic manuscript');
    await page.getByRole('button', { name: '创建草稿' }).click();
    const editor = page.getByRole('textbox', { name: '正文', exact: true });
    await editor.fill('我们比较两种采样策略。效果很好。');
    await editor.evaluate(node => (node as HTMLTextAreaElement).setSelectionRange(0, 11));
    await page.getByRole('button', { name: '引用选中文字' }).click();
    await invoke('translate', '翻译选段');
    const answer = page.getByRole('complementary', { name: '写作工具' }).locator('div').filter({ has: page.getByRole('heading', { name: '在线 AI 回复' }) }).last();
    await expect(answer).toContainText(/sampl/i, { timeout: 60000 });
    await page.getByRole('button', { name: '提问', exact: true }).click();
    await page.getByLabel('你的问题').fill('What technique is compared? Answer in English.');
    await invoke('ask', '发送问题');
    await expect(answer).toContainText(/sampl/i, { timeout: 60000 });
    await page.getByRole('button', { name: '送去修改 →' }).click();
    await page.getByRole('button', { name: '生成修改建议' }).click();
    await invoke('review', '确认提交并生成');
    await expect(page.getByRole('region', { name: '修改建议' }).getByRole('heading', { level: 3 })).toBeVisible({ timeout: 60000 });
    const response = await page.request.get(page.url().replace('/review/', '/api/reviews/'));
    expect((await response.json()).review.suggestions.length).toBeGreaterThan(0);
    await page.goto(server.baseURL + '/reading');
    await page.getByLabel('选择 PDF').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: await samplePdf('columns') });
    await page.getByRole('button', { name: '生成导读' }).click();
    await invoke('guide', '提交并生成');
    const schemes = page.getByLabel('粗读维度');
    await expect(schemes.getByRole('button')).toHaveCount(4, { timeout: 60000 });
    for (const dimension of ['论文大框架', '逻辑链', '方法论', '核心结论']) {
      await schemes.getByRole('button', { name: dimension }).click();
      await expect(schemes.getByRole('button', { name: dimension })).toHaveAttribute('aria-pressed', 'true');
    }
    await page.reload();
    await expect(schemes.getByRole('button')).toHaveCount(4);
  } finally { await server.close(); temporary.clean(); }
});
