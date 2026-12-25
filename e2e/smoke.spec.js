import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Подходящие аккаунты' })).toBeVisible();
});

test('navigation tabs render main screens', async ({ page }) => {
  for (const [label, text] of [
    ['Каталог', 'Каталог аккаунтов'],
    ['Watchlist', 'Наблюдаемые аккаунты'],
    ['Заказы', 'Заказы и возвраты'],
    ['NFA-аккаунты', 'NFA-аккаунты'],
    ['Фильтры', 'Фильтры подбора'],
    ['Бонусы', 'Ежедневные бонусы'],
    ['Аналитика', 'Когда появляются новые лоты'],
    ['Админка', 'Админка NFA Hub'],
  ]) {
    await page.getByText(label, { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: text, exact: true }).first()).toBeVisible();
  }
});

test('Ctrl+K command palette finds tab, catalog lot, and opens notifications', async ({ page }) => {
  test.setTimeout(120_000);
  await page.keyboard.press('Control+K');
  const input = page.getByLabel('Командная палитра');
  await expect(input).toBeVisible();
  await input.fill('Аналитика');
  await page.getByRole('button', { name: 'Аналитика', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Когда появляются новые лоты' })).toBeVisible();
  await page.keyboard.press('Control+K');
  await expect(input).toBeVisible();
  await input.fill('990001');
  await expect(page.getByRole('button', { name: /#990001/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /#990001/ }).click();
  await expect(page.locator('#catalog-search')).toHaveValue('990001');
  await expect(page.getByText('silver_fox').first()).toBeVisible();
  await page.getByRole('button', { name: /Уведомления/ }).click();
  await expect(page.getByText('центр уведомлений')).toBeVisible();
});

test('watchlist add flow works from a match card', async ({ page }) => {
  page.on('dialog', (d) => d.accept('40'));
  await page.getByRole('button', { name: 'В watchlist' }).first().click();
  await expect(page.getByRole('button', { name: 'Убрать из watchlist' }).first()).toBeVisible();
  await page.getByText('Watchlist', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Наблюдаемые аккаунты' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /#\d+ · / }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Убрать' }).first()).toBeVisible();
});

test('takes a deterministic screenshot of the matches screen', async ({ page }) => {
  test.skip(process.env.CI === 'true' && process.env.E2E_SCREENSHOT !== '1', 'Screenshot baseline is platform-specific; enable via E2E_SCREENSHOT=1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(600);
  await expect(page).toHaveScreenshot('matches.png', {
    animations: 'disabled',
    mask: [page.locator('footer'), page.locator('.acct-meta')],
    maxDiffPixelRatio: 0.02,
  });
});

test('RU/EN language toggle translates the interface', async ({ page }) => {
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Eligible accounts' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /Notifications/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'RU', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Подходящие аккаунты' })).toBeVisible({ timeout: 15_000 });
});
