import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openWorkspace } from '../../server/db';
import { records } from '../../server/records';
import type { Paper } from '../../shared/papers';
import { createTestDirectory, startTestServer } from './server';

test('home shows the restored shortcut design alongside the frosted workspace overview', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL);
    const shell = page.locator('.app-shell');
    const overview = page.getByRole('region', { name: '工作区概览' });
    const cards = overview.getByRole('link');
    const shortcuts = page.getByRole('region', { name: '快捷入口' }).getByRole('link');
    await expect(cards).toHaveText(['文献0', '草稿0', '待审建议0']);
    await expect(overview).toHaveText('工作区概览文献0草稿0待审建议0');
    await expect(shell).toHaveCSS('background-image', /radial-gradient/);
    await expect(shell).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const expectedShortcuts = [
      { title: '打开文献库', detail: '粗读导读、精读与笔记', fill: 'rgb(36, 92, 96)', path: '/reading' },
      { title: '打开草稿', detail: '按章节撰写与整理', fill: 'rgb(45, 79, 118)', path: '/writing' },
      { title: '审阅修改建议', detail: '核对原文、逐条处理', fill: 'rgb(70, 77, 119)', path: '/review' },
    ];
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const { title, detail, fill, path } of expectedShortcuts) {
      const shortcut = page.getByRole('link', { name: title, exact: true });
      await expect(shortcut).toHaveAttribute('href', path);
      await expect(shortcut.getByText(detail, { exact: true })).toBeVisible();
      await expect(shortcut).toHaveAccessibleDescription(detail);
      await expect(shortcut).toHaveCSS('background-color', fill);
      await expect(shortcut).toHaveCSS('background-image', /^linear-gradient\(115deg,/);
      await expect(shortcut).toHaveCSS('border-radius', '16px');
      await expect(shortcut.locator('..')).toHaveCSS('rotate', 'none');
    }
    let lightFills: string[] = [];
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 243)');
      await expect(shell).toHaveCSS('background-image', /rgb\(191, 207, 249\).*rgb\(182, 231, 221\)/);
      const theme = await cards.evaluateAll(links => links.map(link => getComputedStyle(link).backgroundColor));
      expect(new Set(theme).size).toBe(3);
      if (colorScheme === 'light') lightFills = theme;
      else expect(theme).toEqual(lightFills);
      for (const card of await cards.all()) {
        await expect(card).toHaveCSS('background-image', /^linear-gradient\(145deg,/);
        await expect(card).toHaveCSS('backdrop-filter', 'blur(14px) saturate(1.2)');
        await expect(card).toHaveCSS('border-radius', '15px');
      }
    }
    const opacity = await cards.first().evaluate(link => {
      const context = document.createElement('canvas').getContext('2d')!;
      context.fillStyle = getComputedStyle(link).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3] / 255;
    });
    expect(opacity).toBeCloseTo(.62);
    await page.setViewportSize({ width: 531, height: 900 });
    const cardPositions = await shortcuts.evaluateAll(links => links.map(link => link.getBoundingClientRect().left));
    expect(new Set(cardPositions).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(531);
    await overview.getByRole('link', { name: '文献 0', exact: true }).click();
    await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 243)');
    await page.reload();
    await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 243)');
    await page.goBack();
    await overview.getByRole('link', { name: '草稿 0', exact: true }).click();
    await expect(page.getByRole('heading', { name: '撰写', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 243)');
    await expect(shell).toHaveCSS('background-image', 'none');
  } finally { await server.close(); temporary.clean(); }
});

test('reading filters and settings tabs visibly follow the active choice', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL + '/reading');
    const filters = page.getByRole('group', { name: '筛选文献' });
    const all = filters.getByRole('button', { name: /全部/ });
    const pending = filters.getByRole('button', { name: /待精读/ });
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await pending.focus();
    await expect(pending).toHaveCSS('outline-width', '2px');
    await pending.press('Space');
    await expect(all).toHaveAttribute('aria-pressed', 'false');
    await expect(pending).toHaveAttribute('aria-pressed', 'true');
    await expect(pending).toHaveCSS('background-image', /linear-gradient/);
    await expect(page.getByText('暂无标记为待精读的文献。')).toBeVisible();

    await page.getByRole('link', { name: '每日前沿', exact: true }).click();
    await expect(page.getByRole('button', { name: '刷新今日文献' })).toBeDisabled();
    await page.getByRole('link', { name: '管理订阅' }).click();
    const settings = page.getByRole('group', { name: '设置分类' });
    await expect(settings.getByRole('button', { name: '订阅', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await settings.getByRole('button', { name: '在线 AI' }).click();
    await expect(settings.getByRole('button', { name: '在线 AI' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '保存配置' })).toHaveCSS('background-image', /linear-gradient/);
    await page.setViewportSize({ width: 320, height: 750 });
    await settings.getByRole('button', { name: '备份与导出' }).click();
    await expect(page.getByRole('heading', { name: '本地数据' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally { await server.close(); temporary.clean(); }
});

test('chooses a theme in appearance and keeps it across pages and browser tabs', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(server.baseURL + '/settings');
    await page.getByRole('button', { name: '外观', exact: true }).click();
    const options = page.getByRole('group', { name: '主题色' });
    const root = page.locator('html');
    await expect(options.getByRole('radio', { name: '浅蓝绿（默认）' })).toBeChecked();
    await expect(root).toHaveCSS('background-color', 'rgb(246, 247, 243)');
    for (const [name, background] of [
      ['雾蓝', 'rgb(241, 245, 252)'],
      ['薄荷绿', 'rgb(239, 247, 243)'],
      ['淡薰衣草', 'rgb(247, 243, 251)'],
    ]) {
      await options.getByRole('radio', { name, exact: true }).check();
      await expect(root).toHaveCSS('background-color', background);
    }
    await page.getByRole('link', { name: '首页', exact: true }).click();
    await expect(page.locator('.home-view')).toHaveCSS('background-image', /rgb\(214, 196, 243\)/);
    const second = await page.context().newPage();
    await second.goto(server.baseURL + '/reading');
    await expect(second.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
    await expect(second.locator('html')).toHaveCSS('background-color', 'rgb(247, 243, 251)');
    await second.close();

    await page.goto(server.baseURL + '/settings?tab=appearance');
    await expect(options.getByRole('radio', { name: '淡薰衣草' })).toBeChecked();
    await page.emulateMedia({ colorScheme: 'light' });
    await options.getByRole('radio', { name: '深色', exact: true }).check();
    await page.reload();
    await expect(options.getByRole('radio', { name: '深色', exact: true })).toBeChecked();
    await expect(root).toHaveCSS('background-color', 'rgb(27, 33, 30)');
    await options.getByRole('radio', { name: '浅蓝绿（默认）' }).check();
    await expect(root).toHaveCSS('background-color', 'rgb(246, 247, 243)');
  } finally { await server.close(); temporary.clean(); }
});

test('home searches real local records and opens the matching saved paper without a PDF', async ({ page, request }) => {
  const temporary = createTestDirectory();
  const id = randomUUID();
  const db = openWorkspace(temporary.directory);
  try {
    records(db).put('paper', id, {
      id, title: '量化采样文献', abstract: 'Residual sampling of boundaries', pages: 0,
      hasText: false, pending: false, position: { mode: 'rough', page: 1 },
    } satisfies Paper);
  } finally { db.close(); }
  const server = await startTestServer(temporary.directory);
  try {
    const draftResponse = await request.post(server.baseURL + '/api/drafts', { data: { title: '采样草稿', source: 'written' } });
    expect(draftResponse.ok()).toBe(true);
    const draft = await draftResponse.json();
    const reviewResponse = await request.post(server.baseURL + '/api/reviews', { data: { draftId: draft.id } });
    expect(reviewResponse.ok()).toBe(true);
    const review = await reviewResponse.json();
    await page.goto(server.baseURL);
    const overview = page.getByRole('region', { name: '工作区概览' });
    await expect(overview.getByRole('link', { name: '文献 1', exact: true })).toBeVisible();
    await expect(overview.getByRole('link', { name: '草稿 1', exact: true })).toBeVisible();

    const search = page.getByRole('searchbox', { name: '搜索工作区' });
    const results = page.getByRole('region', { name: '搜索结果' });
    await search.fill('采样');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(results.getByRole('link')).toHaveCount(3);
    await expect(results.getByRole('link', { name: /草稿 ·/ })).toHaveAttribute('href', '/writing/' + draft.id);
    await expect(results.getByRole('link', { name: /审阅 ·/ })).toHaveAttribute('href', '/review/' + review.id);
    await search.press('Escape');
    await expect(results).toBeHidden();
    await search.fill('没有这条记录');
    await search.press('Enter');
    await expect(results.getByRole('status')).toContainText('没有找到');
    await search.fill('RESIDUAL boundaries');
    await search.press('Enter');
    await results.getByRole('link', { name: /量化采样文献/ }).click();
    await expect(page).toHaveURL(server.baseURL + '/reading?paper=' + id);
    await expect(page.getByRole('article').getByRole('heading')).toHaveText('量化采样文献');
    await page.getByRole('button', { name: '返回全部文献' }).click();
    await page.getByRole('button', { name: /已导入/ }).click();
    await expect(page.getByRole('article')).toHaveCount(0);
  } finally { await server.close(); temporary.clean(); }
});

test('home sends only the text shown in the confirmation dialog and handles online AI errors', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL);
    const question = page.getByRole('textbox', { name: '输入问题' });
    const send = page.getByRole('button', { name: '发送问题' });
    const dialog = page.getByRole('dialog', { name: '确认发送问题' });
    const submissions: unknown[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/ai/ask') submissions.push(request.postDataJSON());
    });
    await expect(send).toBeDisabled();
    await question.fill('  怎样核对论点和证据？  ');
    await send.click();
    await expect(dialog).toContainText('怎样核对论点和证据？');
    await dialog.getByRole('button', { name: '返回编辑' }).click();
    await expect(dialog).toBeHidden();
    await expect(question).toHaveValue('  怎样核对论点和证据？  ');
    expect(submissions).toHaveLength(0);

    await send.click();
    await dialog.getByRole('button', { name: '确认发送' }).click();
    const panel = page.getByRole('region', { name: 'AI 提问' });
    await expect(panel.getByRole('alert')).toHaveText('请先在数据与设置配置在线 AI。');
    await expect(panel.getByRole('link', { name: '前往配置在线 AI' })).toHaveAttribute('href', '/settings?tab=ai');
    expect(submissions).toEqual([{ question: '怎样核对论点和证据？' }]);

    await page.route('**/api/ai/ask', route => route.fulfill({ json: { answer: '逐条核对各项结论的依据。' } }));
    await send.click();
    await dialog.getByRole('button', { name: '确认发送' }).click();
    await expect(panel.getByRole('status')).toHaveText('逐条核对各项结论的依据。');
    await expect(question).toHaveValue('');
  } finally { await server.close(); temporary.clean(); }
});

test('empty reading, writing and review offer distinct actions at a narrow window width', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.setViewportSize({ width: 320, height: 750 });
    await page.goto(server.baseURL);
    await expect(page.getByRole('searchbox', { name: '搜索工作区' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.setViewportSize({ width: 390, height: 750 });
    const nav = page.getByRole('navigation', { name: '主导航' });
    for (const [tab, action, panel] of [
      ['阅读', '选择 PDF', '阅读方式'],
      ['撰写', '新建草稿', '论文框架'],
      ['修改', '粘贴正文', '审阅维度'],
    ]) {
      await nav.getByRole('link', { name: tab, exact: true }).click();
      await expect(page.getByText(action, { exact: true })).toBeVisible();
      await expect(page.getByRole('complementary', { name: panel })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    }
    await page.getByRole('button', { name: '粘贴正文' }).click();
    await page.getByLabel('稿件标题').fill('新审阅稿件');
    await page.getByLabel('待修改正文').fill('这里是一段用于测试的稿件正文。');
    await page.getByRole('button', { name: '打开稿件审阅' }).click();
    await expect(page.getByRole('region', { name: '修改原文' })).toContainText('这里是一段用于测试的稿件正文。');
  } finally { await server.close(); temporary.clean(); }
});
