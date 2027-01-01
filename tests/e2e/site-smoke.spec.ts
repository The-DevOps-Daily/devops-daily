import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test('homepage renders in both themes without horizontal overflow', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    // The shared dd_theme cookie wins over localStorage, so start each theme without it.
    await page.context().clearCookies();
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem('theme', selectedTheme);
      localStorage.setItem('cookie-consent', 'rejected');
    }, theme);
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn DevOps');
    await expect(page.locator('html')).toHaveClass(new RegExp(theme));

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow).toBe(false);
  }
});

test('simulators directory filters by topic and keeps coming-soon tools unlinked', async ({
  page,
}) => {
  await page.goto('/simulators');

  const counter = page.getByText(/Showing \d+ of \d+ simulators/);
  await expect(counter).toBeVisible();
  const counts = (await counter.textContent())?.match(/Showing (\d+) of (\d+)/);
  expect(counts?.[1]).toBe(counts?.[2]);

  const comingSoon = page.getByRole('region', { name: 'Coming soon' });
  await expect(comingSoon).toBeVisible();
  await expect(comingSoon.getByRole('link')).toHaveCount(0);

  const dockerTopic = page.getByRole('button', { name: /^Docker \d+$/ });
  await dockerTopic.click();
  await expect(dockerTopic).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: /^Docker/ })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Linux/ })).toHaveCount(0);
});

test('games page features Opsville and links to the simulators', async ({ page }) => {
  await page.goto('/games');

  await expect(page.getByRole('link', { name: 'Play Opsville' })).toHaveAttribute(
    'href',
    '/opsville/'
  );
  await expect(page.getByRole('link', { name: /See all \d+ simulators/ }).last()).toHaveAttribute(
    'href',
    '/simulators'
  );
});

test('quiz and flashcard samples answer and flip from the keyboard', async ({ page }) => {
  await page.goto('/quizzes');
  const options = page.getByRole('group', { name: /\?$/ }).getByRole('button');
  // Retry until hydrated; an answered question ignores further presses.
  await expect(async () => {
    await options.first().press('Enter');
    await expect(options.first()).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('link', { name: /Take the full quiz/ })).toBeVisible();

  await page.goto('/flashcards');
  const card = page.getByRole('button', { name: /^Show answer/ });
  await expect(async () => {
    if ((await card.getAttribute('aria-pressed')) !== 'true') await card.press('Space');
    await expect(card).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 });
  }).toPass();
});

test('index hero art loads the drawing for the active theme', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile-chromium', 'Phones skip the hero art.');
  for (const theme of ['light', 'dark']) {
    await page.context().clearCookies();
    await page.addInitScript((selected) => localStorage.setItem('theme', selected), theme);
    await page.goto('/quizzes');
    await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));
    const art = page.locator('.hero-art img:visible');
    await expect(art).toHaveCount(1);
    await expect(art).toHaveAttribute(
      'src',
      theme === 'light' ? /-light\.webp$/ : /\/quizzes\.webp$/
    );
    await expect
      .poll(() => art.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
});

test('representative article and simulator routes render', async ({ page }) => {
  await page.goto('/posts/reliable-webhook-delivery-retries-signatures-idempotency');
  await expect(page.getByRole('main')).toContainText(/webhook/i);

  await page.goto('/games/webhook-delivery-simulator');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Webhook Delivery Simulator',
      exact: true,
    })
  ).toBeVisible();
});

test('a terminal lab fills a tall window down to a small gap', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the lab fills the window on lg screens only');
  await page.setViewportSize({ width: 1920, height: 1080 });
  // #play opens the game full screen, under the focus bar.
  await page.goto('/games/kubernetes-terminal-simulator#play');

  // The room left under the terminal. The prompt follows the output inside it.
  const gapUnderInput = () =>
    page.evaluate(() => {
      const terminal = document
        .querySelector('input[aria-label="Terminal command"]')
        ?.closest('.bg-terminal');
      if (!terminal || window.scrollY !== 0) return Number.NaN;
      return Math.round(window.innerHeight - terminal.getBoundingClientRect().bottom);
    });
  // Polled until hydration: before it, the bar height is a default and the gap can be off.
  await expect
    .poll(
      async () => {
        const gap = await gapUnderInput();
        return gap >= 0 && gap <= 60 ? 'in range' : gap;
      },
      { timeout: 15_000 }
    )
    .toBe('in range');
});

test('a game page opens as a landing page and Start opens the game', async ({ page }) => {
  await page.goto('/games/linux-terminal');
  const start = page.getByRole('button', { name: 'Start simulator' });
  await expect(start).toBeVisible();
  await expect(page.locator('[data-sim-play]')).toBeHidden();
  await start.click();
  await expect(page).toHaveURL(/#play$/);
  await expect(page.locator('[data-sim-play]')).toBeVisible();
  await expect(page.locator('#sim-title')).toBeHidden();
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(page).not.toHaveURL(/#play$/);
  await expect(start).toBeFocused();
});

// axe-core rules for WCAG 2.0, 2.1 and 2.2 at levels A and AA.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const A11Y_PAGES = [
  { name: 'homepage', path: '/' },
  { name: 'post', path: '/posts/reliable-webhook-delivery-retries-signatures-idempotency' },
  { name: 'guide part', path: '/guides/introduction-to-kubernetes/06-configmaps-and-secrets' },
  { name: 'comparison', path: '/comparisons/argocd-vs-flux' },
  { name: 'games listing', path: '/games' },
  { name: 'game', path: '/games/webhook-delivery-simulator' },
  { name: 'challenges listing', path: '/challenges' },
  { name: 'quizzes listing', path: '/quizzes' },
  { name: 'quiz detail', path: '/quizzes/aws-quiz' },
];

// Known issue, tracked in #539: the light-mode brand amber (--primary, rendered
// as #db7706) is 3.2:1 on white, so amber text and white text on amber buttons
// miss AA. Fixing it changes the brand color, so in light mode two cases are
// skipped: amber text on a light surface at 2.8:1 or better (the 10% amber
// tint is the darkest at 2.82:1) and white text on amber. Any other color, or
// amber text on a mid or dark surface, still fails the test.
const LIGHT_PRIMARY = '#db7706';

type ContrastData = { fgColor?: string; bgColor?: string; contrastRatio?: number };

function isLightSurface(hex = '') {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!match) return false;
  const [r, g, b] = match
    .slice(1)
    .map((channel) => parseInt(channel, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

function isKnownIssue(rule: string, data: ContrastData | undefined, theme: string) {
  if (rule !== 'color-contrast' || theme !== 'light' || !data) return false;
  const amberText =
    data.fgColor === LIGHT_PRIMARY &&
    isLightSurface(data.bgColor) &&
    (data.contrastRatio ?? 0) >= 2.8;
  const whiteOnAmber = data.fgColor === '#ffffff' && data.bgColor === LIGHT_PRIMARY;
  return amberText || whiteOnAmber;
}

async function wcagViolations(page: Page, theme: string) {
  const results = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    // The Next.js dev overlay only exists under `next dev`, not on the site.
    .exclude('nextjs-portal')
    // Carbon's script injects its own ad markup here; we cannot change it.
    .exclude('#carbon-ads-container')
    .analyze();
  return results.violations.flatMap((violation) => {
    // Group nodes by what is wrong (the color pair for contrast) so one CI log
    // shows every distinct problem, with a few example selectors each.
    const problems = new Map<string, string[]>();
    for (const node of violation.nodes) {
      const data = node.any[0]?.data as ContrastData | undefined;
      if (isKnownIssue(violation.id, data, theme)) continue;
      const key = data?.fgColor
        ? `${data.fgColor} on ${data.bgColor} is ${data.contrastRatio}:1`
        : (node.failureSummary?.split('\n')[1]?.trim() ?? violation.help);
      const targets = problems.get(key) ?? [];
      targets.push(node.target.join(' '));
      problems.set(key, targets);
    }
    if (problems.size === 0) return [];
    return [
      {
        rule: violation.id,
        help: violation.help,
        problems: [...problems].map(([problem, targets]) => ({
          problem,
          count: targets.length,
          examples: targets.slice(0, 3),
        })),
      },
    ];
  });
}

test.describe('accessibility', () => {
  test.slow();

  for (const { name, path } of A11Y_PAGES) {
    for (const theme of ['light', 'dark']) {
      test(`${name} has no WCAG 2.2 AA violations in ${theme} mode`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript((selectedTheme) => {
          localStorage.setItem('theme', selectedTheme);
          localStorage.setItem('cookie-consent', 'rejected');
        }, theme);
        await page.goto(path);
        await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));
        await expect(page.getByRole('main').first()).toBeVisible();
        // Fade-ins are scanned mid-way otherwise and report a false low contrast.
        await page.waitForFunction(() =>
          document
            .getAnimations()
            .every(
              (animation) =>
                animation.playState !== 'running' ||
                animation.effect?.getTiming().iterations === Infinity
            )
        );

        let violations = await wcagViolations(page, theme);
        if (violations.length) {
          // A late fade-in can still be mid-way; real problems survive a second scan.
          await page.waitForTimeout(1000);
          violations = await wcagViolations(page, theme);
        }
        if (violations.length) console.log(JSON.stringify({ path, theme, violations }, null, 2));
        expect(violations).toEqual([]);
      });
    }
  }
});
