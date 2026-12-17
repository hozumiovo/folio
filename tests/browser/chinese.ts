import { test as base } from '@playwright/test';

// Exercise the original Chinese UI contracts with an explicit saved preference.
// The default-language and desktop tests start with completely empty storage.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      if (location.protocol === 'http:' && !localStorage.getItem('paper-workbench.language')) {
        localStorage.setItem('paper-workbench.language', 'zh-CN');
      }
    });
    await use(context);
  },
});

export { expect } from '@playwright/test';
