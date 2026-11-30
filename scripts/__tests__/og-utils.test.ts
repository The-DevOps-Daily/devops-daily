import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { getAllGuides } from '../../lib/guides';
import { getAllPosts } from '../../lib/posts';
import {
  buildContentCoverSvg,
  CONTENT_COVER_TYPES,
  COVER_BACKGROUNDS,
  COVER_TEXT_MAX_WIDTH,
  COVER_TEXT_X,
  coverBackgroundPath,
  coverTypeLabel,
  CUSTOM_COVER_BACKGROUND_DIR,
  layoutContentCoverTitle,
  renderContentCoverJpeg,
  renderCoverOverlay,
  resolveCoverBackground,
  selectCoverBackground,
  type ContentCoverType,
} from '../og-utils';

// Text must stay clear of the illustration, which starts around x=580.
const TEXT_RIGHT_EDGE = 560;

function renderedTitleRightEdge(
  type: ContentCoverType,
  title: string,
  category = 'DevOps',
  typeLabel?: string
): number {
  const layout = layoutContentCoverTitle(title, category, coverTypeLabel(type, typeLabel));
  const svg = buildContentCoverSvg({ type, title, category, typeLabel }).replace(
    /(<text data-cover-title-line="true"[^>]*fill=")#[^"]+("[^>]*>)/g,
    '$1#ff00ff$2'
  );
  const image = renderCoverOverlay(svg);
  const pixels = image.pixels;
  let rightEdge = -1;

  for (let lineIndex = 0; lineIndex < layout.lines.length; lineIndex += 1) {
    const baseline = layout.titleY + lineIndex * layout.lineHeight;
    const top = Math.max(0, Math.floor(baseline - layout.fontSize * 1.15));
    const bottom = Math.min(image.height - 1, Math.ceil(baseline + layout.fontSize * 0.3));
    let lineRight = -1;
    for (let y = top; y <= bottom; y += 1) {
      for (let x = 0; x < image.width; x += 1) {
        const index = (y * image.width + x) * 4;
        if (
          pixels[index + 3] > 0 &&
          pixels[index] > 140 &&
          pixels[index + 2] > 140 &&
          pixels[index + 1] < 110
        ) {
          lineRight = Math.max(lineRight, x);
        }
      }
    }
    expect(lineRight).toBeGreaterThan(COVER_TEXT_X);
    rightEdge = Math.max(rightEdge, lineRight);
  }
  return rightEdge;
}

describe('content cover renderer', () => {
  it.each(CONTENT_COVER_TYPES)('renders a 1200x630 %s overlay', (type) => {
    const svg = buildContentCoverSvg({
      type,
      title: 'A Practical Guide to Safe Production Deployments',
      category: 'Infrastructure & Delivery',
    });
    const image = renderCoverOverlay(svg);

    expect(image.width).toBe(1200);
    expect(image.height).toBe(630);
    expect(svg).toContain('data-cover-brand="true"');
    expect(svg).toContain('devops-daily.com');
  });

  it('adds a type pill for every type except posts', () => {
    for (const type of CONTENT_COVER_TYPES) {
      const svg = buildContentCoverSvg({ type, title: 'Safe Deployments', category: 'DevOps' });
      const hasTypePill = svg.includes('data-cover-pill="type"');
      expect(hasTypePill).toBe(type !== 'post');
    }
    expect(buildContentCoverSvg({ type: 'quiz', title: 'Docker', category: 'Docker' })).toContain(
      '>QUIZ<'
    );
    expect(
      buildContentCoverSvg({
        type: 'game',
        title: 'Infra Tarot',
        category: 'Fun',
        typeLabel: 'Game',
      })
    ).toContain('>GAME<');
  });

  it('escapes XML-sensitive content and keeps the full title', () => {
    const svg = buildContentCoverSvg({
      type: 'quiz',
      title: 'TLS & Zero-Downtime: “Blue < Green” Deployments',
      category: 'Security & Networking',
    });

    expect(() => renderCoverOverlay(svg)).not.toThrow();
    expect(svg).toContain('TLS &amp; Zero-Downtime');
    expect(svg).toContain('Blue &lt; Green');
    expect(svg).not.toContain('...');
  });

  it.each([
    ['post', 'Git'],
    ['post', 'Right-Sizing Kubernetes Resources with VPA and Karpenter'],
    ['post', 'Why `kubectl rollout restart` Does Not Pick Up a New ConfigMap Value'],
    ['post', 'What’s the Difference Between Docker Compose vs. Dockerfile? Größe, naïve café'],
    [
      'post',
      'When the Malicious Hook Is in the Other Manifest: 700+ Repos, 8 Packagist Packages, One package.json Trick',
    ],
    ['comparison', 'GitHub Actions vs GitLab CI vs Jenkins vs CircleCI vs Buildkite vs Bitrise'],
  ] as const)('keeps the %s title "%s" left of the illustration', (type, title) => {
    expect(renderedTitleRightEdge(type, title)).toBeLessThanOrEqual(TEXT_RIGHT_EDGE);
  });

  it('balances lines without splitting words', () => {
    for (const title of [
      'Preview Environment Simulator',
      'Infrastructure Observability Fundamentals',
      'Kubernetes Configuration Management',
    ]) {
      const layout = layoutContentCoverTitle(title, 'DevOps', 'Simulator');
      expect(layout.lines.join(' ')).toBe(title);
    }
  });

  it('splits a pathological unbroken token without truncating it', () => {
    const title = `Decode ${'VeryLongUnbrokenIdentifier'.repeat(5)}`;
    const layout = layoutContentCoverTitle(title, 'Developer Utilities');

    expect(layout.lines.join('').replace(/\s/g, '')).toBe(title.replace(/\s/g, ''));
    expect(renderedTitleRightEdge('tool', title, 'Developer Utilities')).toBeLessThanOrEqual(
      TEXT_RIGHT_EDGE
    );
  });

  it('keeps both pills inside the text column', () => {
    const layout = layoutContentCoverTitle(
      'Some Comparison',
      'Source Control & DevOps Platforms and Much More Besides',
      'Comparison'
    );
    const last = layout.pills[layout.pills.length - 1];

    expect(layout.pills.map((pill) => pill.label)).toContain('COMPARISON');
    expect(last.x + last.width).toBeLessThanOrEqual(COVER_TEXT_X + COVER_TEXT_MAX_WIDTH);
    expect(layout.pills[0].label.endsWith('…')).toBe(true);
  });

  it('rejects empty and implausibly long titles before writing a cover', () => {
    expect(() => buildContentCoverSvg({ type: 'post', title: '', category: 'DevOps' })).toThrow(
      'cannot be empty'
    );
    expect(() =>
      buildContentCoverSvg({ type: 'guide', title: 'A '.repeat(180), category: 'Guide' })
    ).toThrow('cannot fit without truncation');
  });

  it('writes a 1200x630 JPEG over the background', async () => {
    const jpg = await renderContentCoverJpeg({
      type: 'post',
      title: 'Right-Sizing Kubernetes Resources',
      category: 'Kubernetes',
      background: 'kubernetes',
    });
    const metadata = await sharp(jpg).metadata();

    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(1200);
    expect(metadata.height).toBe(630);
  });
});

describe('cover background selection', () => {
  it('has a file for every background', () => {
    for (const background of COVER_BACKGROUNDS) {
      expect(fs.existsSync(coverBackgroundPath(background))).toBe(true);
    }
  });

  it('picks by content type first', () => {
    expect(selectCoverBackground({ type: 'quiz', slug: 'k8s', category: 'Kubernetes' })).toBe(
      'quiz'
    );
    expect(selectCoverBackground({ type: 'game', slug: 'dns', category: 'Networking' })).toBe(
      'simulator'
    );
    expect(
      selectCoverBackground({ type: 'comparison', slug: 'a-vs-b', category: 'Databases' })
    ).toBe('comparison');
    expect(selectCoverBackground({ type: 'news', slug: 'week-1', category: 'Week 1' })).toBe(
      'news'
    );
  });

  it.each([
    ['devops', 'devops-loop'],
    ['docker', 'containers'],
    ['git', 'git'],
    ['terraform', 'infrastructure-as-code'],
    ['linux', 'linux-terminal'],
    ['bash', 'linux-terminal'],
    ['python', 'programming'],
    ['JavaScript', 'programming'],
    ['Monitoring', 'observability'],
    ['OpenTelemetry', 'observability'],
    ['SRE', 'incident-oncall'],
    ['Incident Response', 'incident-oncall'],
    ['networking', 'linux-networking'],
    ['security', 'security'],
    ['cloud', 'cloud'],
    ['aws', 'cloud'],
    ['ci-cd', 'ci-cd'],
    ['CI/CD', 'ci-cd'],
    ['finops', 'cloud-finops'],
    ['databases', 'databases'],
    ['sql', 'databases'],
    ['postgres', 'postgres'],
    ['AI & Automation', 'ai'],
    ['Configuration Management', 'automation'],
    ['Something New', 'general'],
  ])('maps category %s to %s', (category, background) => {
    const picked = selectCoverBackground({ type: 'post', slug: 'example', category });
    expect(picked.replace(/-alt$/, '')).toBe(background);
  });

  it.each([
    ['kubernetes', 'kubernetes'],
    ['postgres', 'postgres'],
    ['security', 'security'],
    ['git', 'git'],
  ])('alternates %s illustrations by slug, deterministically', (category, background) => {
    const picks = ['a', 'b', 'c', 'd', 'e', 'f'].map((slug) =>
      selectCoverBackground({ type: 'post', slug, category })
    );
    expect(new Set(picks)).toEqual(new Set([background, `${background}-alt`]));
    expect(selectCoverBackground({ type: 'post', slug: 'a', category })).toBe(picks[0]);
  });

  it('gives Linux and Bash content the terminal illustration unless a tag is more specific', () => {
    expect(
      selectCoverBackground({ type: 'post', slug: 'x', category: 'devops', tags: ['Bash'] })
    ).toBe('linux-terminal');
    expect(
      selectCoverBackground({ type: 'post', slug: 'x', category: 'Linux', tags: ['Shell', 'DNS'] })
    ).toBe('linux-networking');
    expect(selectCoverBackground({ type: 'post', slug: 'x', category: 'Something New' })).toBe(
      'general'
    );
  });

  it('uses tags only when the category is generic', () => {
    expect(
      selectCoverBackground({
        type: 'post',
        slug: 'x',
        category: 'devops',
        tags: ['DevOps', 'Helm'],
      })
    ).toMatch(/^kubernetes/);
    expect(
      selectCoverBackground({ type: 'post', slug: 'x', category: 'linux', tags: ['Linux', 'DNS'] })
    ).toBe('linux-networking');
    expect(
      selectCoverBackground({
        type: 'post',
        slug: 'x',
        category: 'linux',
        tags: ['Linux', 'OpenSSH', 'Ansible'],
      })
    ).toBe('linux-networking');
    expect(
      selectCoverBackground({
        type: 'post',
        slug: 'x',
        category: 'devops',
        tags: ['LLM', 'Docker'],
      })
    ).toBe('ai');
    expect(
      selectCoverBackground({ type: 'post', slug: 'x', category: 'docker', tags: ['AWS'] })
    ).toBe('containers');
    expect(
      selectCoverBackground({ type: 'interview', slug: 'x', category: 'SRE', tags: ['scheduling'] })
    ).toBe('incident-oncall');
    expect(
      selectCoverBackground({
        type: 'interview',
        slug: 'x',
        category: 'Misc',
        tags: ['scheduling'],
      })
    ).toBe('general');
  });

  it('sends Postgres, Neon, Lakebase and pgvector content to postgres', () => {
    for (const tag of ['PostgreSQL', 'neon', 'Lakebase', 'pgvector', 'postgres-18']) {
      expect(
        selectCoverBackground({ type: 'post', slug: 'x', category: 'devops', tags: [tag] })
      ).toMatch(/^postgres(-alt)?$/);
    }
    expect(
      selectCoverBackground({ type: 'post', slug: 'x', category: 'docker', tags: ['PostgreSQL'] })
    ).toMatch(/^postgres(-alt)?$/);
    expect(
      selectCoverBackground({
        type: 'post',
        slug: 'x',
        category: 'devops',
        tags: ['MySQL', 'Redis'],
      })
    ).toBe('databases');
    expect(
      selectCoverBackground({ type: 'checklist', slug: 'x', category: 'Database Operations' })
    ).toBe('databases');
  });
});

describe('coverArt override', () => {
  it('keeps the default pick of real posts as it was before blueprints existed', async () => {
    // Picks from main before the blueprint backgrounds were added. A change
    // here would give new covers a different background than before.
    for (const [slug, background] of [
      ['advent-2026-postgres-and-devops-puzzles', 'postgres'],
      ['postgres-database-per-pull-request-preview', 'postgres-alt'],
      ['service-mesh-sidecars-vs-ambient-overhead-measured', 'kubernetes'],
      ['ckne-kubernetes-network-engineer-exam-guide', 'kubernetes-alt'],
      ['clock-skew-incidents-tls-jwt-chrony', 'security'],
      ['node-november-2026-security-release-track-and-patch', 'security-alt'],
      ['how-much-memory-does-a-ci-build-need', 'ci-cd'],
      ['poisoned-git-config-git-status-runs-code', 'git-alt'],
      ['why-c-preprocessor-interprets-linux-as-one', 'linux-terminal'],
    ]) {
      const post = (await getAllPosts()).find((candidate) => candidate.slug === slug);
      expect(post, slug).toBeDefined();
      const topic = {
        type: 'post' as const,
        slug,
        category: post!.category?.slug || post!.category?.name,
        tags: post!.tags,
      };
      expect(selectCoverBackground(topic)).toBe(background);
    }
  });

  it('never picks a blueprint or custom background without coverArt', async () => {
    const items = [
      ...(await getAllPosts()).map((post) => ({ ...post, type: 'post' as const })),
      ...(await getAllGuides()).map((guide) => ({ ...guide, type: 'guide' as const })),
    ];
    expect(items.length).toBeGreaterThan(300);
    for (const item of items) {
      const topic = {
        type: item.type,
        slug: item.slug,
        category: item.category?.slug || item.category?.name,
        tags: item.tags,
      };
      const picked = resolveCoverBackground({ ...topic, coverArt: item.coverArt });
      if (item.coverArt) continue;
      expect(picked).toBe(selectCoverBackground(topic));
      expect(picked).not.toMatch(/-blueprint$|^custom\//);
    }
  });

  it.each([
    ['Kubernetes', 'kubernetes-blueprint'],
    ['PostgreSQL', 'postgres-blueprint'],
    ['CI/CD', 'ci-cd-blueprint'],
    ['Security', 'security-blueprint'],
    ['AWS', 'cloud-blueprint'],
    ['Docker', 'containers-blueprint'],
    ['AI', 'ai-blueprint'],
    ['Monitoring', 'observability-blueprint'],
    ['Linux', 'linux-terminal-blueprint'],
    ['Git', 'git-blueprint'],
    ['Terraform', 'infrastructure-as-code-blueprint'],
    ['Something New', 'general-blueprint'],
  ])('coverArt: blueprint gives %s the %s background', (category, background) => {
    for (const slug of ['a', 'b', 'c', 'd']) {
      expect(resolveCoverBackground({ type: 'post', slug, category, coverArt: 'blueprint' })).toBe(
        background
      );
    }
    expect(fs.existsSync(coverBackgroundPath(background as never))).toBe(true);
  });

  it('falls back to the normal pick when the topic or type has no blueprint', () => {
    expect(
      resolveCoverBackground({ type: 'post', slug: 'x', category: 'FinOps', coverArt: 'blueprint' })
    ).toBe('cloud-finops');
    expect(
      resolveCoverBackground({ type: 'quiz', slug: 'x', category: 'Git', coverArt: 'blueprint' })
    ).toBe('quiz');
  });

  it('accepts a built-in background name', () => {
    expect(
      resolveCoverBackground({
        type: 'post',
        slug: 'x',
        category: 'DevOps',
        coverArt: 'git-blueprint',
      })
    ).toBe('git-blueprint');
    expect(
      resolveCoverBackground({
        type: 'guide',
        slug: 'x',
        category: 'Git',
        coverArt: 'kubernetes-alt',
      })
    ).toBe('kubernetes-alt');
  });

  it('resolves a custom background file by name', () => {
    const name = `test-custom-${process.pid}`;
    const file = path.join(CUSTOM_COVER_BACKGROUND_DIR, `${name}.jpg`);
    fs.mkdirSync(CUSTOM_COVER_BACKGROUND_DIR, { recursive: true });
    fs.copyFileSync(coverBackgroundPath('general'), file);
    try {
      expect(resolveCoverBackground({ type: 'post', slug: 'x', coverArt: name })).toBe(
        `custom/${name}`
      );
      expect(coverBackgroundPath(`custom/${name}`)).toBe(file);
    } finally {
      fs.rmSync(file);
    }
  });

  it('has a file for every committed custom background', () => {
    for (const file of fs.readdirSync(CUSTOM_COVER_BACKGROUND_DIR)) {
      if (!file.endsWith('.jpg')) continue;
      const name = file.replace(/\.jpg$/, '');
      expect(resolveCoverBackground({ type: 'post', slug: 'x', coverArt: name })).toBe(
        `custom/${name}`
      );
    }
  });

  it.each(['bluprint', 'does-not-exist', '../ai', 'custom/x', 'AI', 42])(
    'rejects the unknown coverArt %s',
    (coverArt) => {
      expect(() =>
        resolveCoverBackground({ type: 'post', slug: 'x', category: 'AI', coverArt })
      ).toThrow(/Unknown coverArt/);
    }
  );

  it('only uses coverArt values that resolve in real posts and guides', async () => {
    const items = [...(await getAllPosts()), ...(await getAllGuides())];
    for (const item of items.filter((candidate) => candidate.coverArt)) {
      expect(() =>
        resolveCoverBackground({ type: 'post', slug: item.slug, coverArt: item.coverArt })
      ).not.toThrow();
    }
  });
});
