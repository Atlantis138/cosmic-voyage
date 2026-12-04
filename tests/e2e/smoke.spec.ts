// Smoke test of the built site (pnpm build && pnpm e2e). The viewer part needs the data files under public/data
// (a checkout of the `data` branch); without them it only checks that the engine starts.
import { expect, test } from '@playwright/test';

test('home page links to the viewer, the tour and the articles', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('h1')).toHaveText('宇宙漫游');
  await expect(page.locator('a[href$="explore/#tour-1"]')).toBeVisible();
  const n = await page.locator('.ladder li').count();
  expect(n).toBeGreaterThanOrEqual(5);
});

test('every article, dataset page and the credits page render', async ({ page }) => {
  await page.goto('./learn/');
  const links = await page.locator('.ladder a').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  await page.goto('./datasets/');
  links.push(...(await page.locator('.cards a').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))));
  links.push(new URL('../credits/', page.url()).href);
  for (const href of links) {
    const r = await page.goto(href);
    expect(r?.status(), href).toBe(200);
    await expect(page.locator('h1')).not.toBeEmpty();
  }
});

test('the viewer starts at the Earth and runs the tour', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./explore/');
  await page.waitForFunction(() => (window as unknown as { cv?: unknown }).cv);
  await expect(page.locator('.caption h2')).toHaveText('地球');
  await page
    .getByRole('button', { name: /宇宙漫游/ })
    .first()
    .click();
  await expect(page.locator('.capnav span')).toHaveText(/1 \/ \d+/);
  await page.getByRole('button', { name: /下一站/ }).click();
  await expect(page.locator('.caption h2')).toHaveText(/内太阳系/);
  // a scene that names what it shows: the hint line and the folded "how we know"
  await page.goto('./explore/#arms');
  await expect(page.locator('.caption .capHint')).toContainText('O、B 型星');
  await expect(page.locator('.caption details summary')).toHaveText('我们怎么知道');
  expect(errors).toEqual([]);
});
