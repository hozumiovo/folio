import { expect, test } from '@playwright/test';
import { createTestDirectory, startTestServer } from './server';

test('fresh workspace exposes all six pages and shows the current date alone', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 5, 12));
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(server.baseURL);
    await expect(page.locator('.page-heading p')).toHaveText('2026 年 12 月 5 日 星期六');
    const start = page.getByRole('region', { name: '研究寄语' });
    await expect(start.locator('blockquote')).toHaveText(/Research is\s*formalized curiosity/);
    await expect(start.getByRole('link', { name: '导入 PDF' })).toBeVisible();
    await expect(start.getByRole('link', { name: '新建草稿' })).toBeVisible();
    const navigation = page.getByRole('navigation', { name: '主导航' });
    await expect(navigation.getByRole('link')).toHaveCount(6);
    await expect(navigation.getByRole('link')).toHaveText(['首页', '阅读', '撰写', '修改', '每日前沿', '数据与设置']);
    for (const title of ['阅读', '撰写', '修改', '每日前沿', '数据与设置', '首页']) {
      const link = navigation.getByRole('link', { name: title });
      await link.click();
      await expect(link).toHaveAttribute('aria-current', 'page');
      const heading = page.getByRole('heading', { name: title, exact: true });
      await expect(heading).toBeVisible();
      const navigationBounds = await navigation.locator('..').boundingBox();
      const headingBounds = await heading.boundingBox();
      expect(headingBounds!.y).toBeGreaterThan(navigationBounds!.y + navigationBounds!.height);
    }
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('home links to each saved work location independently of navigation', async ({ page, request }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  const resumes = [
    { value: { kind: 'reader', targetId: 'paper', title: '阅读样本', mode: 'rough', page: 4, dimension: '逻辑链' }, label: '继续阅读', target: '/reading/paper?mode=rough&page=4&dimension=%E9%80%BB%E8%BE%91%E9%93%BE' },
    { value: { kind: 'draft', targetId: 'draft', title: '稿件样本', sectionId: 'intro', sectionTitle: '引言' }, label: '继续撰写', target: '/writing/draft?section=intro' },
    { value: { kind: 'review', targetId: 'review', title: '审阅样本', suggestionId: 'comment' }, label: '继续修改', target: '/review/review?suggestion=comment' },
  ];
  try {
    for (const { value, label, target } of resumes) {
      const saved = await request.put(`${server.baseURL}/api/workspace/resume`, { data: value });
      expect(saved.ok()).toBe(true);
      await page.goto(server.baseURL + '/settings');
      await page.getByRole('navigation').getByRole('link', { name: '首页' }).click();
      const resume = page.getByRole('region', { name: '继续上次' });
      await expect(resume.getByRole('heading')).toHaveText(value.title);
      await expect(resume).not.toContainText('条建议已处理');
      const link = resume.getByRole('link', { name: label });
      await expect(link).toHaveAttribute('href', target);
      await link.click();
      await expect(page).toHaveURL(server.baseURL + target);
    }
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('dashboard shortcuts lift and darken on hover, then recover on exit', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
    await page.goto(server.baseURL);
    const shortcut = page.getByRole('link', { name: '打开草稿', exact: true });
    const resting = await shortcut.evaluate(element => {
      const style = getComputedStyle(element);
      const sample = document.createElement('canvas').getContext('2d')!;
      sample.fillStyle = style.backgroundColor;
      sample.fillRect(0, 0, 1, 1);
      return {
        shadow: style.boxShadow,
        rgb: Array.from(sample.getImageData(0, 0, 1, 1).data).slice(0, 3),
        duration: style.transitionDuration,
        easing: style.transitionTimingFunction,
        cursor: style.cursor,
      };
    });
    expect(resting.duration.split(', ')).toEqual(['0.3s', '0.15s', '0.15s', '0.15s']);
    expect(resting.easing.split(', ').every(value => value === 'ease-out')).toBe(true);
    expect(resting.cursor).toBe('pointer');
    await shortcut.hover();
    await expect(shortcut).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
    await expect(shortcut).not.toHaveCSS('box-shadow', resting.shadow);
    await expect.poll(() => shortcut.evaluate(element => element.getAnimations().length)).toBe(0);
    const hovered = await shortcut.evaluate(element => {
      const sample = document.createElement('canvas').getContext('2d')!;
      sample.fillStyle = getComputedStyle(element).backgroundColor;
      sample.fillRect(0, 0, 1, 1);
      return Array.from(sample.getImageData(0, 0, 1, 1).data).slice(0, 3);
    });
    hovered.forEach((value, index) => expect(Math.abs(value - resting.rgb[index] * 0.92)).toBeLessThan(1.1));
    await page.getByRole('heading', { name: '首页', exact: true }).hover();
    await expect(shortcut).toHaveCSS('transform', 'none');
    await expect(shortcut).toHaveCSS('box-shadow', resting.shadow);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await shortcut.hover();
    await expect(shortcut).toHaveCSS('transform', 'none');
    await expect(shortcut).toHaveCSS('transition-duration', '0s');
    await shortcut.click();
    await expect(page.getByRole('heading', { name: '撰写', exact: true })).toBeVisible();
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('quick actions animate open and close and support pointer and keyboard navigation', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.clock.install();
    await page.goto(server.baseURL);
    const trigger = page.getByRole('button', { name: '快捷操作' });
    const panel = page.locator('.quick-menu-panel');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.hover();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toHaveCSS('transition-duration', '0.2s, 0.2s');
    await expect(panel).toHaveCSS('opacity', '1');

    await panel.getByRole('link', { name: '导入 PDF' }).hover();
    await page.clock.runFor(220);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    // Use only the time advanced below when checking the close delay.
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + 1000);
    await page.mouse.move(12, 12);
    await page.clock.runFor(100);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await trigger.hover();
    await page.clock.runFor(220);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.mouse.move(12, 12);
    await page.clock.runFor(190);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 12, -8)');
    await expect(panel).toBeHidden();

    await trigger.focus();
    await trigger.press('ArrowDown');
    await page.clock.runFor(35);
    await expect(panel.getByRole('link', { name: '导入 PDF' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('link', { name: '新建草稿' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/writing\?new=1$/);
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('the import and draft buttons stay aligned and use the same hover lift', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(server.baseURL);
    const hero = page.getByRole('region', { name: '研究寄语' });
    await expect(hero).toBeVisible();
    await expect(page.locator('[data-reveal="hero"]')).toHaveCSS('opacity', '1');
    const link = hero.getByRole('link', { name: '导入 PDF' });
    const sibling = hero.getByRole('link', { name: '新建草稿' });
    const bounds = (await link.boundingBox())!;
    expect(bounds.y).toBeCloseTo((await sibling.boundingBox())!.y);
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y - 50);
    await expect(link).toHaveCSS('transform', 'none');
    await expect(link).toHaveCSS('translate', 'none');
    await link.hover();
    await expect(link).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
    await sibling.hover();
    await expect(sibling).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
    await link.click();
    await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('the moon passes in front of and behind Earth, and the scene can be paused', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(server.baseURL);
    const hero = page.getByRole('region', { name: '研究寄语' });
    const artwork = page.locator('.hero-art');
    const moon = artwork.locator('.planet-moon');
    await expect(artwork).toHaveCSS('animation-name', 'planet-float');
    await expect(moon).toHaveCSS('animation-play-state', 'running');
    const pause = page.getByRole('button', { name: '暂停动画', exact: true });
    await expect(pause).toHaveAttribute('title', '暂停动画');
    await pause.press('Enter');
    await expect(artwork).toHaveCSS('animation-play-state', 'paused');
    await expect(moon).toHaveCSS('animation-play-state', 'paused');
    await expect.poll(() => artwork.evaluate(element =>
      getComputedStyle(element, '::before').animationPlayState)).toBe('paused');

    const orbitPosition = (progress: number) => moon.evaluate((element, progress) => {
      const animation = element.getAnimations()[0];
      animation.currentTime = Number(animation.effect!.getTiming().duration) * progress;
      const bounds = element.getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, layer: Number(getComputedStyle(element).zIndex) };
    }, progress);
    const front = await orbitPosition(.2);
    const back = await orbitPosition(.7);
    expect(front.layer).toBe(1);
    expect(back.layer).toBe(-1);
    expect(Math.hypot(front.x - back.x, front.y - back.y)).toBeGreaterThan(30);
    await orbitPosition(.95);
    expect(await hero.evaluate(element => {
      element.scrollLeft = element.scrollWidth;
      return element.scrollLeft;
    })).toBe(0);

    const resume = page.getByRole('button', { name: '继续动画', exact: true });
    await expect(resume).toHaveAttribute('title', '继续动画');
    await resume.click();
    await expect(moon).toHaveCSS('animation-play-state', 'running');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(artwork).toHaveCSS('animation-name', 'none');
    await expect(moon).toHaveCSS('animation-name', 'none');
    await expect(page.locator('.planet-motion-toggle')).toBeHidden();
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('shortcut tilts by up to ten degrees and returns over 300ms', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.goto(server.baseURL);
    const slot = page.locator('[data-reveal="draft"]');
    const card = slot.getByRole('link');
    await expect(slot).toHaveCSS('opacity', '1');
    const bounds = (await slot.boundingBox())!;
    await page.mouse.move(bounds.x + 2, bounds.y + 2);
    const angle = () => card.evaluate(element => parseFloat(getComputedStyle(element).rotate.split(' ').at(-1) ?? '0'));
    await expect.poll(angle).toBeCloseTo(10, 1);
    await page.mouse.move(8, 8);
    await expect(card).toHaveCSS('transition-duration', '0.3s, 0.15s, 0.15s, 0.15s');
    await expect.poll(angle).toBe(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.mouse.move(bounds.x + 2, bounds.y + 2);
    await expect(card).toHaveCSS('rotate', 'none');
  } finally {
    await server.close();
    temporary.clean();
  }
});

test('scroll reveal waits for 15 percent, staggers once and compacts sticky navigation', async ({ page }) => {
  const temporary = createTestDirectory();
  const server = await startTestServer(temporary.directory);
  try {
    await page.setViewportSize({ width: 1280, height: 380 });
    await page.goto(server.baseURL);
    await expect(page.getByRole('region', { name: '研究寄语' })).toBeVisible();
    const slots = page.locator('.shortcut-slot');
    const navigation = page.locator('.workspace-bar');
    await expect(navigation).toHaveCSS('height', '66px');
    await expect(navigation).toHaveCSS('backdrop-filter', 'blur(18px) saturate(1.45)');
    await expect(slots.first()).toHaveAttribute('data-reveal-state', 'pending');
    const scrollToRatio = (ratio: number) => slots.first().evaluate((element, visible) => {
      const bounds = element.getBoundingClientRect();
      window.scrollBy(0, Math.ceil(bounds.top + bounds.height * visible - window.innerHeight));
    }, ratio);
    await scrollToRatio(.08);
    await expect(navigation).toHaveCSS('height', '48px');
    await expect(navigation).toHaveCSS('backdrop-filter', 'blur(18px) saturate(1.45)');
    expect((await navigation.boundingBox())!.y).toBe(8);
    await expect(slots.first()).toHaveAttribute('data-reveal-state', 'pending');
    await scrollToRatio(.23);
    for (let index = 0; index < 3; index++) {
      const slot = slots.nth(index);
      await expect(slot).toHaveAttribute('data-reveal-state', 'shown');
      await expect(slot).toHaveCSS('animation-duration', '0.4s');
      await expect(slot).toHaveCSS('animation-delay', ['0s', '0.08s', '0.16s'][index]);
      await expect(slot).toHaveCSS('animation-timing-function', 'ease-out');
    }
    await expect(slots.last()).toHaveCSS('opacity', '1');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(navigation).toHaveCSS('height', '66px');
    await scrollToRatio(.23);
    await expect(slots.last()).toHaveCSS('opacity', '1');
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '撰写' }).click();
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '首页' }).click();
    await expect(slots.first()).toHaveCSS('animation-name', 'none');
  } finally {
    await server.close();
    temporary.clean();
  }
});
