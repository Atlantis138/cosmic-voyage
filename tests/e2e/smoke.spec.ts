// Smoke test of the built site (pnpm build && pnpm e2e). The viewer part needs the data files under public/data
// (a checkout of the `data` branch); without them it only checks that the engine starts.
import { expect, test } from '@playwright/test';
import { AU } from '../../src/engine/core/units';
import type { App } from '../../src/ui/app';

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
  test.setTimeout(120_000);
  type W = { cv: { engine: { ctx: { s: number }; nav: { scale(): number } }; galaxy: { ready: boolean } } };
  await page.goto('./explore/#earth');
  await page.waitForFunction(() => (window as unknown as W).cv?.galaxy.ready);
  await page.waitForTimeout(2500);
  // wheel events sent from inside the page, a frame apart (Playwright's mouse.wheel waits for each to be handled,
  // which software rendering on CI makes slow)
  const zoomIn = async (n: number, x = 640, y = 360) => {
    await page.evaluate(
      async ([n, x, y]) => {
        const c = document.querySelector('canvas')!;
        for (let i = 0; i < n; i++) {
          c.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, clientX: x, clientY: y, bubbles: true, cancelable: true }));
          await new Promise(requestAnimationFrame);
        }
      },
      [n, x, y],
    );
    await page.waitForTimeout(1500);
  };
  await zoomIn(40);
  // the distance to the Earth's centre stays above its radius (6371 km = 2.06e-10 pc)
  const near = await page.evaluate(() => (window as unknown as W).cv.engine.nav.scale());
  expect(near).toBeGreaterThan(2.06e-10);
  // the Kuiper belt view is centred on the Sun: the zoom stops outside it, and does not sink into empty space
  // (a fresh load: only changing the hash would start a flight there, and a zoom during a flight is not checked)
  await page.goto('about:blank');
  await page.goto('./explore/#kuiper');
  await page.waitForFunction(() => (window as unknown as W).cv?.galaxy.ready);
  await page.waitForTimeout(2500);
  await zoomIn(80, 40, 300);
  const s = await page.evaluate(() => (window as unknown as W).cv.engine.ctx.s);
  // outside the Sun (radius 2.25e-8 pc)
  expect(s).toBeGreaterThan(2.25e-8);
});

test('orbit zoom slows near the Sun and keeps the current centre in both directions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./explore/#earth');
  await page.waitForFunction(() => (window as unknown as { cv?: App }).cv?.galaxy.ready);

  const result = await page.evaluate(async (au) => {
    const { engine } = (window as unknown as { cv: App }).cv;
    const { nav, canvas } = engine;
    const wheel = (deltaY: number) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
    const ratios = [1, 30, 3000, 1 / au].map((distance) => {
      nav.goView({ anchor: 'sun', target: [0, 0, 0], cam: [0, 0, distance * au] }, true);
      const before = nav.scale();
      wheel(-100);
      return nav.scale() / before;
    });

    const earthR = engine.anchors.get('earth').radius;
    nav.goView({ anchor: 'earth', target: [0.6 * earthR, 0, 18 * earthR], cam: [0, 0, 2 * earthR] }, true);
    const centre = nav.controls.target.clone().sub(engine.anchorLocal('earth'));
    const before = nav.scale();
    // Start a fresh outward zoom with Earth close enough to the ray to have been selected as a new centre.
    await new Promise((resolve) => setTimeout(resolve, 450));
    wheel(120);
    const retreat = nav.scale() / before;
    wheel(-100);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return {
      ratios,
      retreat,
      centreDrift: nav.controls.target.clone().sub(engine.anchorLocal('earth')).distanceTo(centre) / earthR,
    };
  }, AU);

  const [inner, outer, distant, far] = result.ratios;
  expect(inner).toBeCloseTo(0.95 ** (1.15 * 0.35), 6);
  expect(inner).toBeGreaterThan(outer);
  expect(outer).toBeGreaterThan(distant);
  expect(distant).toBeGreaterThan(far);
  expect(far).toBeCloseTo(0.95 ** 1.15, 6);
  expect(result.retreat).toBeCloseTo(0.95 ** (-1.2 * 1.15 * 0.35), 6);
  expect(result.centreDrift).toBeLessThan(1e-5);
});

test('orbit gestures keep the scene target and the home button centres the Sun at galaxy scales', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('cv-panel-seen', '1'));
  await page.goto('./explore/#earth');
  await page.waitForFunction(() => (window as unknown as { cv?: App }).cv?.engine.origin.id === 'earth');

  const orbitState = () =>
    page.evaluate(() => {
      const e = (window as unknown as { cv: App }).cv.engine;
      return {
        radius: e.nav.scale(),
        earthDrift: e.nav.controls.target.distanceTo(e.anchorLocal('earth')),
        heading: e.camera.getWorldDirection(e.camera.position.clone()).toArray(),
      };
    });
  const before = await orbitState();
  await page.mouse.move(620, 350);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(710, 370);
  await page.mouse.up({ button: 'right' });
  await expect.poll(async () => (await orbitState()).heading).not.toEqual(before.heading);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const touch = (dx: number, span: number) => [
    { id: 1, x: 640 + dx - span, y: 350 },
    { id: 2, x: 640 + dx + span, y: 350 },
  ];
  const beforeTouch = await orbitState();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touch(0, 40) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touch(30, 40) });
  const translated = await orbitState();
  expect(translated.heading).not.toEqual(beforeTouch.heading);
  expect(translated.radius / beforeTouch.radius).toBeCloseTo(1, 4);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touch(30, 60) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await orbitState()).radius).toBeLessThan(translated.radius);
  const pinched = await orbitState();
  expect(pinched.earthDrift).toBeLessThan(1e-15);

  await page.goto('./explore/#jupiter');
  await page.waitForFunction(() => (window as unknown as { cv: App }).cv.status.get().view === 'jupiter');
  expect(
    await page.evaluate(() => {
      const e = (window as unknown as { cv: App }).cv.engine;
      return e.nav.controls.target.distanceTo(e.anchorLocal('jupiter'));
    }),
  ).toBeLessThan(1e-15);

  await page.goto('./explore/#face');
  await page.waitForFunction(() => (window as unknown as { cv: App }).cv.status.get().view === 'face');
  const galacticRadius = (await orbitState()).radius;
  expect(galacticRadius).toBeGreaterThan(1500);
  await page.getByRole('button', { name: '以太阳为中心归位' }).click();
  const home = await page.evaluate(() => {
    const e = (window as unknown as { cv: App }).cv.engine;
    return { radius: e.nav.scale(), drift: e.nav.controls.target.distanceTo(e.anchorLocal('sun')) };
  });
  expect(home.drift).toBeLessThan(1e-10);
  expect(home.radius / galacticRadius).toBeCloseTo(1, 6);
});
