import { expect, test, type Locator, type Page } from '@playwright/test';

// Screenshot comparisons of the parts every page is built from, at desktop
// and phone width (the visual-desktop and visual-phone projects). Baselines
// are made in Playwright's Linux image, the same one CI runs in:
//   npm run test:visual:update
// Element shots rather than whole pages, so one change fails one test.

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

// Each element is shot on its own: everything that isn't the element or one of
// its ancestors is hidden first. Otherwise the element's position comes from
// all the content above it, and a copy edit there moves it by a fraction of a
// pixel, which changes how every edge in the shot anti-aliases.
// The rest comes back after the shot, for the next one on the page.
async function expectShot(locator: Locator, name: string) {
  const showAll = await locator.evaluateHandle(element => {
    const hidden: Array<[HTMLElement, string]> = [];
    for (let el: Element = element; el.parentElement; el = el.parentElement) {
      for (const sibling of el.parentElement.children) {
        if (sibling !== el && sibling instanceof HTMLElement) {
          hidden.push([sibling, sibling.style.display]);
          sibling.style.display = 'none';
        }
      }
    }
    return () => hidden.forEach(([el, display]) => (el.style.display = display));
  });
  // Soft: a browser update shifts every shot at once, and a hard failure hid all
  // but the first diff in each test (Playwright 1.66, punc #20).
  await expect.soft(locator).toHaveScreenshot(name);
  await showAll.evaluate(show => show());
}

test('header and footer', async ({ page }) => {
  await open(page, 'about.html');
  await expectShot(page.locator('.site-header'), 'header.png');
  await expectShot(page.locator('.site-footer'), 'footer.png');
});

test('front page hero and a shelf card', async ({ page }) => {
  await open(page, './');
  await expectShot(page.locator('.hero'), 'hero.png');
  const card = page.locator('#shelf li').first();
  // Posters are dithered once their cover loads
  await expect(card.locator('.poster-art')).toBeVisible();
  await expectShot(card, 'shelf-card.png');
});

test('the front page on a 2560 pixel screen stays in its centered column', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'visual-desktop', 'a wide screen is a desktop check');
  await page.setViewportSize({ width: 2560, height: 1440 });
  // The scanner reads on a timer; reduced motion shows its finished page instead.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, './');
  await expect(page.locator('#shelf .poster-art').first()).toBeVisible();
  await expect(page).toHaveScreenshot('front-2560.png');
});

test('page titles', async ({ page }) => {
  for (const name of ['about', 'numbers', 'read']) {
    await open(page, `${name}.html`);
    await expectShot(page.locator('h1:visible'), `title-${name}.png`);
  }
});

test('a book page head and its views', async ({ page }) => {
  await open(page, 'books/frankenstein/');
  await expect(page.locator('.book-poster .poster-art')).toBeVisible();
  await expectShot(page.locator('.book-head'), 'book-head.png');
  await expectShot(page.locator('.views'), 'book-views.png');
  await page.click('[data-view=counts]');
  // The click leaves the mouse over the chart, and a hovered bar turns pink, so
  // a small layout shift would change which bar the shot catches. Park it.
  await page.mouse.move(0, 0);
  await expectShot(page.locator('#through-book'), 'through-book.png');
});

test('the map', async ({ page }) => {
  await open(page, 'numbers.html');
  await expect(page.locator('.shelf-map a[data-tip]').first()).toBeAttached();
  await expectShot(page.locator('.shelf-map'), 'map.png');
});
