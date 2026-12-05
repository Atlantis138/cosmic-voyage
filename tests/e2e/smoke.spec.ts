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

// the zoom guard (docs/ARCHITECTURE.md D39, D40): zooming in stops short of a surface, and never sinks into empty space
test('zooming in stops at what is drawn', async ({ page }) => {
  type W = { cv: { engine: { ctx: { s: number }; nav: { scale(): number } }; galaxy: { ready: boolean } } };
  await page.goto('./explore/#earth');
  await page.waitForFunction(() => (window as unknown as W).cv?.galaxy.ready);
  await page.waitForTimeout(2500);
  const box = page.locator('canvas').first();
  const zoomIn = async (n: number) => {
    await box.hover();
    for (let i = 0; i < n; i++) {
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(1500);
  };
  await zoomIn(40);
  // the distance to the Earth's centre stays above its radius (6371 km = 2.06e-10 pc)
  const near = await page.evaluate(() => (window as unknown as W).cv.engine.nav.scale());
  expect(near).toBeGreaterThan(2.06e-10);
  // the Kuiper belt view is centred on the Sun: the zoom stops outside it, and does not sink into empty space
  await page.goto('./explore/#kuiper');
  await page.waitForTimeout(3000);
  await page.mouse.move(40, 300);
  await zoomIn(80);
  const s = await page.evaluate(() => (window as unknown as W).cv.engine.ctx.s);
  expect(s).toBeGreaterThan(1e-9);
});
