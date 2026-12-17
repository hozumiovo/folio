import { expect, test, type Page } from '@playwright/test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { dimensions } from '../../shared/ai';
import { aiResponse } from '../fixtures/providers';
import { samplePdf } from '../fixtures/pdf';
import { createTestDirectory, startTestServer } from './server';

async function withWorkspace(run: (base: string) => Promise<void>) {
  const temp = createTestDirectory();
  const server = await startTestServer(temp.directory);
  try { await run(server.baseURL); }
  finally { await server.close(); temp.clean(); }
}

async function checkEnglish(page: Page) {
  // Chromium includes unselected option text in innerText. The language switch
  // deliberately lists each language in its own script so anyone can find it.
  const picker = page.locator('.language-picker');
  if (await picker.count()) {
    await expect(picker.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    await expect(picker.locator('option[lang="zh-CN"]:not(:checked)')).toHaveText('简体中文');
  }
  const visibleText = await page.locator('body').innerText();
  expect(visibleText.match(/\p{Script=Han}+/gu) ?? []).toEqual(await picker.count() ? ['简体中文'] : []);
  expect(await page.locator('body').evaluate(body => {
    const copy = body.cloneNode(true) as HTMLElement;
    copy.querySelector('.language-picker option[lang="zh-CN"]:not(:checked)')?.remove();
    return copy.textContent;
  })).not.toMatch(/\p{Script=Han}/u);
  const labels = await page.locator('[aria-label], [placeholder], [title]').evaluateAll(elements =>
    elements.flatMap(e => ['aria-label', 'placeholder', 'title'].map(name => e.getAttribute(name))).join(' '));
  expect(labels).not.toMatch(/\p{Script=Han}/u);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

test.use({ locale: 'zh-CN' });

test('English is the default even in a Chinese browser, including all modules and setting tabs', async ({ page }) => {
  await withWorkspace(async base => {
    await page.clock.setFixedTime(new Date(2026, 11, 15, 12));
    await page.goto(base);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.home-heading p')).toHaveText('Tuesday, December 15, 2026');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const names = ['Home', 'Read', 'Write', 'Review', 'Daily feed', 'Settings'];
    await expect(nav.getByRole('link')).toHaveText(names);
    for (const name of names) {
      await nav.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
      for (const width of [1280, 770, 390]) {
        await page.setViewportSize({ width, height: 850 });
        await checkEnglish(page);
        expect(await nav.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
      }
    }
    for (const tab of ['Subscriptions', 'Online AI', 'Backup & export', 'Appearance']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await checkEnglish(page);
    }
    await page.getByRole('radio', { name: 'Lavender' }).check();
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await expect(page.getByRole('heading', { name: '外观' })).toBeVisible();
    await expect(page.getByRole('radio', { name: '淡薰衣草' })).toBeChecked();
    await page.reload();
    await expect(page.getByRole('combobox', { name: '界面语言' })).toHaveValue('zh-CN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await page.getByRole('combobox', { name: '界面语言' }).selectOption('en');
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Lavender' })).toBeChecked();
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
  });
});

test('localized options preserve stored subscription IDs, custom labels and in-progress settings', async ({ page }) => {
  await withWorkspace(async base => {
    await page.goto(base + '/settings');
    const kind = page.getByRole('combobox', { name: 'Subscription type' });
    await kind.selectOption({ label: 'Research area' });
    await page.getByRole('combobox', { name: 'Research area', exact: true }).selectOption({ label: 'Computer vision' });
    await page.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page.getByRole('heading', { name: 'Computer vision' })).toBeVisible();
    const subscriptions = async () => (await page.request.get(base + '/api/subscriptions')).json();
    const saved = await subscriptions();
    expect(saved[0]).toMatchObject({ kind: '方向', query: '计算机视觉' });
    await page.getByLabel('Search term').fill('阅读');
    await page.getByLabel('Language').selectOption('zh-CN');
    await expect(page.getByLabel('订阅内容')).toHaveValue('阅读');
    await expect(page.getByRole('heading', { name: '计算机视觉' })).toBeVisible();
    expect(await subscriptions()).toEqual(saved);
    await page.getByRole('button', { name: '添加订阅' }).click();
    await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
    await page.getByLabel('界面语言').selectOption('en');
    await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
    await kind.selectOption({ label: 'Journal' });
    await page.getByRole('combobox', { name: 'Journal', exact: true }).selectOption('custom');
    await page.getByLabel('Journal ISSN').fill('0000-0001');
    await page.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page.getByRole('alert')).toContainText('Enter a valid ISSN');
  });
});

test('English reader, notes, draft outline and review work without translating manuscript content', async ({ page }) => {
  await withWorkspace(async base => {
    await page.goto(base + '/reading');
    await page.getByLabel('Choose PDF').setInputFiles({ name: 'Paper.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
    await expect(page.getByText('Page 1 of 4', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Generate guide' }).click();
    await page.getByRole('button', { name: 'Send and generate' }).click();
    await expect(page.getByRole('alert')).toContainText('Set up online AI first');
    await checkEnglish(page);
    await page.getByRole('button', { name: 'Close reading', exact: true }).click();
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.getByLabel('Page note').fill('阅读');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText('Note saved')).toBeVisible();
    await page.goto(base + '/writing?new=1');
    await expect(page.locator('.outline-preview li')).toHaveText(['Abstract', 'Introduction', 'Methods', 'Results', 'Discussion and conclusions']);
    await page.getByLabel('Manuscript title').fill('Folio study');
    await page.getByRole('button', { name: 'Create draft' }).click();
    await expect(page.getByRole('heading', { name: 'Abstract' })).toBeVisible();
    await page.getByLabel('Translation direction').selectOption({ label: 'English → Chinese' });
    await expect(page.getByLabel('Translation direction')).toHaveValue('英文 → 中文');
    await checkEnglish(page);
    const draftUrl = page.url();
    await page.getByRole('textbox', { name: 'Body', exact: true }).fill('阅读');
    await page.getByRole('button', { name: 'Send for review' }).click();
    await expect(page.getByRole('region', { name: 'Original text' })).toContainText('阅读');
    await expect(page.getByRole('button', { name: 'Language and style' })).toBeVisible();
    await page.goto(base);
    await expect(page.locator('.workspace-rows')).toContainText('1 of 5 sections drafted');
    await expect(page.locator('.workspace-rows')).toContainText('Page 2 of 4');
    await checkEnglish(page);
    await page.goto(base + '/settings');
    await page.getByLabel('Language').selectOption('zh-CN');
    await page.goto(draftUrl);
    await expect(page.getByRole('heading', { name: 'Abstract' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '正文', exact: true })).toHaveValue('阅读');
    await page.goto(base + '/reading');
    await page.getByRole('link', { name: '精读', exact: true }).click();
    await expect(page.getByRole('region', { name: '精读笔记' }).getByText('阅读', { exact: true })).toBeVisible();
  });
});

test('a blocked storage area allows temporary switching and reports the limitation', async ({ page }) => {
  await withWorkspace(async base => {
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Blocked', 'SecurityError'); },
    }));
    await page.goto(base + '/settings');
    await page.getByLabel('Language').selectOption('zh-CN');
    await expect(page.getByRole('alert')).toContainText('无法保存语言偏好');
    await expect(page.getByRole('heading', { name: '数据与设置' })).toBeVisible();
  });
});

test('English AI labels and evidence links use the original guide keys and review categories', async ({ page }) => {
  const provider = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const messages = JSON.parse(Buffer.concat(chunks).toString()).messages;
    const input = JSON.parse(messages[1].content);
    const value = input[0].page
      ? Object.fromEntries(dimensions.map(key => [key, [{ detail: 'See the second page.', page: 2, quote: 'Page 2 evidence' }]]))
      : { suggestions: [{ category: '语言表达', sectionId: input[0].id, quote: 'quite small', replacement: 'small', explanation: 'Remove the qualifier.' }] };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(aiResponse(JSON.stringify(value))));
  }).listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const address = provider.address();
  if (!address || typeof address === 'string') throw Error('Missing provider');
  try {
    await withWorkspace(async base => {
      const response = await page.request.put(base + '/api/ai/settings', {
        data: { endpoint: `http://127.0.0.1:${address.port}/chat`, model: 'test' },
      });
      expect(response.ok()).toBe(true);
      await page.goto(base + '/reading');
      await page.getByLabel('Choose PDF').setInputFiles({ name: 'Sample.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
      await page.getByRole('button', { name: 'Generate guide' }).click();
      await page.getByRole('button', { name: 'Send and generate' }).click();
      const tabs = page.getByRole('group', { name: 'Guide sections' });
      await expect(tabs.getByRole('button')).toHaveText(['Outline', 'Reasoning', 'Methods', 'Key findings']);
      await tabs.getByRole('button', { name: 'Key findings' }).click();
      expect(new URL(page.url()).searchParams.get('dimension')).toBe('核心结论');
      await page.getByRole('button', { name: 'Check source · Page 2' }).click();
      await expect(page.locator('mark')).toHaveText('Page 2 evidence');
      await page.goto(base + '/review');
      await page.getByRole('button', { name: 'Paste text' }).click();
      await page.getByLabel('Manuscript title').fill('Measurement');
      await page.getByLabel('Text to review').fill('The difference is quite small.');
      await page.getByRole('button', { name: 'Review manuscript' }).click();
      await page.getByRole('button', { name: 'Generate suggestions' }).click();
      await page.getByRole('button', { name: 'Confirm and generate' }).click();
      await expect(page.getByRole('heading', { name: 'Language and style' })).toBeVisible();
      await page.getByRole('button', { name: 'Language and style' }).click();
      await expect(page.getByText('Remove the qualifier.')).toBeVisible();
      await page.getByRole('button', { name: 'Accept change' }).click();
      await expect(page.getByText('The difference is small.')).toBeVisible();
      await checkEnglish(page);
    });
  } finally { provider.closeAllConnections(); provider.close(); }
});
