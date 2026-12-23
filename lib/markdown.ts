import { marked, type Tokens, type TokenizerAndRendererExtension, Parser, TextRenderer } from 'marked';
import { markedHighlight } from 'marked-highlight';
import { gfmHeadingId } from 'marked-gfm-heading-id';
import hljs, { type HLJSApi, type Language } from 'highlight.js';
import sanitizeHtml from 'sanitize-html';
import { AFFILIATE_LINK_PATTERNS } from './affiliate-links';
import { parseChartSpec } from './post-charts';
import { chartStaticHtml } from './chart-data';
import { parseTerminalSpec, parseTabsSpec } from './post-interactive';
import { parseDiagramSpec, type DiagramSpec } from './post-diagram';
import { diagramStaticHtml } from './post-diagram-static';

// Import specific languages for better support
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import bash from 'highlight.js/lib/languages/bash';
import yaml from 'highlight.js/lib/languages/yaml';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import python from 'highlight.js/lib/languages/python';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import markdown from 'highlight.js/lib/languages/markdown';
import sql from 'highlight.js/lib/languages/sql';
import shell from 'highlight.js/lib/languages/shell';

// Register languages
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('python', python);
hljs.registerLanguage('go', go);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('json', json);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('shell', shell);

// Custom Terraform/HCL language definition
function defineTerraform(hljs: HLJSApi) {
  const NUMBERS = {
    className: 'number',
    begin: '\\b\\d+(\\.\\d+)?',
    relevance: 0,
  };

  const STRINGS = {
    className: 'string',
    begin: '"',
    end: '"',
    contains: [
      {
        className: 'variable',
        begin: '\\${',
        end: '\\}',
        relevance: 9,
        contains: [
          {
            className: 'string',
            begin: '"',
            end: '"',
          },
          {
            className: 'meta',
            begin: '[A-Za-z_0-9]*' + '\\(',
            end: '\\)',
            contains: [
              NUMBERS,
              {
                className: 'string',
                begin: '"',
                end: '"',
                contains: [
                  {
                    className: 'variable',
                    begin: '\\${',
                    end: '\\}',
                    contains: [
                      {
                        className: 'string',
                        begin: '"',
                        end: '"',
                        contains: [
                          {
                            className: 'variable',
                            begin: '\\${',
                            end: '\\}',
                          },
                        ],
                      },
                      {
                        className: 'meta',
                        begin: '[A-Za-z_0-9]*' + '\\(',
                        end: '\\)',
                      },
                    ],
                  },
                ],
              },
              'self',
            ],
          },
        ],
      },
    ],
  };

  // `literal` predates the typed config and isn't a Language property
  // highlight.js reads; kept (behind the assertion) to leave output unchanged.
  return {
    aliases: ['tf', 'hcl'],
    keywords: 'resource variable provider output locals module data terraform|10',
    literal: 'false true null',
    contains: [hljs.COMMENT('\\#', '$'), NUMBERS, STRINGS],
  } as Language;
}

// Register Terraform with comprehensive language definition
hljs.registerLanguage('terraform', defineTerraform);
hljs.registerLanguage('hcl', defineTerraform);
hljs.registerLanguage('tf', defineTerraform);

// Configure marked with syntax highlighting
marked.use(
  markedHighlight({
    langPrefix: 'hljs language-',
    highlight(code, lang) {
      // Interactive fences carry JSON/URLs for their renderers; leave the text
      // untouched so the code renderer below can parse it.
      if (
        lang === 'chart' ||
        lang === 'terminal' ||
        lang === 'tabs' ||
        lang === 'github' ||
        lang === 'diagram'
      )
        return code;
      const language = hljs.getLanguage(lang) ? lang : 'plaintext';
      return hljs.highlight(code, { language }).value;
    },
  })
);

// Configure marked options
marked.setOptions({
  gfm: true, // GitHub Flavored Markdown
  breaks: true, // Convert \n to <br>
  pedantic: false,
});

// We'll handle heading IDs ourselves in the custom renderer
// marked.use(gfmHeadingId({}));

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Accept a github.com URL or a bare "owner/repo" and return "owner/repo".
function parseRepoSlug(input: string): string | null {
  const s = input.trim();
  const segment = /^[A-Za-z0-9][\w.-]*$/;
  const ok = (owner: string, repo: string) => segment.test(owner) && segment.test(repo);
  const fromUrl = s.match(/github\.com\/([\w.-]+)\/([\w.-]+)/i);
  if (fromUrl && ok(fromUrl[1], fromUrl[2])) return `${fromUrl[1]}/${fromUrl[2].replace(/\.git$/i, '')}`;
  const bare = s.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (bare && ok(bare[1], bare[2])) return `${bare[1]}/${bare[2].replace(/\.git$/i, '')}`;
  return null;
}

// Interactive fences become placeholder divs that the client wrappers hydrate.
// The same parsers the wrappers use decide whether a fence is valid, so a spec
// that would render as nothing on the client shows up as a code block instead.
const INTERACTIVE_FENCES: Record<string, { className: string; attr: string; valid: (raw: string) => boolean }> = {
  chart: { className: 'post-chart', attr: 'data-chart', valid: (raw) => parseChartSpec(raw) !== null },
  terminal: { className: 'post-terminal', attr: 'data-terminal', valid: (raw) => parseTerminalSpec(raw) !== null },
  tabs: { className: 'post-tabs', attr: 'data-tabs', valid: (raw) => parseTabsSpec(raw) !== null },
  diagram: { className: 'post-diagram', attr: 'data-diagram', valid: (raw) => parseDiagramSpec(raw) !== null },
};

// Heading ids already used in the document being parsed; reset per parse so a
// repeated heading gets a numbered suffix instead of a duplicate anchor. The
// base ids of every heading in the document are reserved up front, so a
// suffix never takes the id a later heading ("Example 1" after two "Example")
// would have had on its own; links to first occurrences stay stable.
const usedHeadingIds = new Set<string>();
const reservedHeadingIds = new Set<string>();

function headingSlug(plain: string): string {
  return plain
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function reserveHeadingIds(content: string): void {
  reservedHeadingIds.clear();
  const textRenderer = new TextRenderer();
  // walkTokens visits nested tokens too (blockquotes, list items, callouts).
  marked.walkTokens(marked.lexer(content), (token) => {
    if (token.type !== 'heading') return;
    const heading = token as Tokens.Heading;
    let plain = heading.text;
    try {
      plain = new Parser().parseInline(heading.tokens, textRenderer);
    } catch {
      // fall back to the raw heading text
    }
    reservedHeadingIds.add(`h${heading.depth}-${headingSlug(plain)}`);
  });
}

function uniqueHeadingId(base: string): string {
  let id = base;
  for (let n = 1; usedHeadingIds.has(id) || (id !== base && reservedHeadingIds.has(id)); n++) id = `${base}-${n}`;
  usedHeadingIds.add(id);
  return id;
}

// Custom renderer: headings get anchor links, and ```chart fences become
// placeholders that ChartBlockWrapper hydrates client-side.
marked.use({
  renderer: {
    code({ text, lang }: Tokens.Code) {
      // Own-property lookup: a fence language such as "constructor" must not
      // resolve to something inherited from Object.prototype.
      const fence = lang && Object.prototype.hasOwnProperty.call(INTERACTIVE_FENCES, lang) ? INTERACTIVE_FENCES[lang] : undefined;
      if (fence) {
        if (fence.valid(text)) {
          const data = JSON.parse(text);
          // Charts carry their data table and diagrams their text, readable before (or without) JavaScript.
          const inner =
            lang === 'chart'
              ? chartStaticHtml(data)
              : lang === 'diagram'
                ? diagramStaticHtml(parseDiagramSpec(text) as DiagramSpec)
                : '';
          return `<div class="${fence.className} not-prose" ${fence.attr}="${escapeHtml(JSON.stringify(data))}">${inner}</div>`;
        }
        // malformed or incomplete spec: a visible code block makes the
        // mistake obvious in the rendered post instead of a blank hole
        return `<pre><code class="hljs language-${lang}">${escapeHtml(text)}</code></pre>`;
      }
      if (lang === 'github') {
        const slug = parseRepoSlug(text);
        if (slug) {
          return `<div class="post-github not-prose" data-repo="${escapeHtml(slug)}"></div>`;
        }
        return `<pre><code class="hljs language-github">${escapeHtml(text)}</code></pre>`;
      }
      return false;
    },
    heading({ tokens, depth }: Tokens.Heading) {
      // Render inline markup the normal (escaping) way and slug from the
      // plain text, so a heading that mentions an HTML tag stays text.
      const text = this.parser.parseInline(tokens);
      const plain = this.parser.parseInline(tokens, this.parser.textRenderer);
      const headingTag = `h${depth}`;

      // Create a simple slug from the text with heading level prefix to avoid duplicates
      const baseSlug = headingSlug(plain);

      // Heading level prefix plus a per-document suffix for repeats
      const slug = uniqueHeadingId(`h${depth}-${baseSlug}`);

      return `<${headingTag} id="${slug}" class="group relative scroll-mt-24">
        <a href="#${slug}" class="no-underline text-inherit hover:text-inherit focus:outline-none focus:ring-0 focus:ring-offset-0">
          ${text}
        </a>
        <button 
          class="copy-heading-link absolute -left-8 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-all duration-200 p-1.5 rounded-md hover:bg-muted/80 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 text-muted-foreground hover:text-foreground"
          aria-label="Copy link to section"
          data-heading-id="${slug}"
        >
          <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" 
              d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
          </button>
        </${headingTag}>`;
    },
  },
});

// Callout / admonition blocks:  :::note  ...  :::  (also tip, warning, important)
// Inner content is parsed as markdown so links, lists, and code still work.
const CALLOUT_VARIANTS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
  important: 'Important',
  info: 'Note',
};

const CALLOUT_ICONS: Record<string, string> = {
  note: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  tip: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A4.6 4.6 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.8 1.2 1.5 1.4 2.5"/>',
  warning:
    '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.9a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  important:
    '<path d="M7.9 2h8.3L22 7.9v8.3L16.2 22H7.9L2 16.2V7.9L7.9 2z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
};

function calloutIcon(variant: string): string {
  const paths = CALLOUT_ICONS[variant] ?? CALLOUT_ICONS.note;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const calloutExtension: TokenizerAndRendererExtension = {
  name: 'callout',
  level: 'block',
  start(src) {
    const m = src.match(/^:::(?:note|tip|warning|important|info)\b/m);
    return m ? m.index : undefined;
  },
  tokenizer(src) {
    const rule =
      /^:::(note|tip|warning|important|info)[ \t]*(?:\n)([\s\S]*?)\n:::[ \t]*(?:\n+|$)/;
    const match = rule.exec(src);
    if (!match) return undefined;
    const tokens: Tokens.Generic[] = [];
    this.lexer.blockTokens(match[2], tokens);
    return {
      type: 'callout',
      raw: match[0],
      variant: match[1],
      tokens,
    };
  },
  renderer(token) {
    const variant = (token as Tokens.Generic).variant as string;
    const inner = this.parser.parse((token as Tokens.Generic).tokens ?? []);
    const label = CALLOUT_VARIANTS[variant] ?? 'Note';
    return `<div class="post-callout post-callout--${variant}"><span class="post-callout__icon">${calloutIcon(variant)}</span><div class="post-callout__content"><span class="post-callout__label">${label}</span><div class="post-callout__body">${inner}</div></div></div>`;
  },
};

marked.use({ extensions: [calloutExtension] });

// Keep post images previewable from their source Markdown files. Authors can
// link to assets under public/ with a relative filesystem path, while the site
// still emits the public URL that Next.js serves.
const SAFE_URL = /^(?:https?:|mailto:|\/(?!\/)|#|\.{1,2}\/|[\w.-]+(?:\/|$))/i;

marked.use({
  walkTokens(token) {
    if (token.type === 'image') {
      token.href = token.href.replace(/^(?:\.\.\/)+public\//, '/');
    }
    // Content comes from pull requests: only http(s), mailto, and
    // site-relative targets are followed.
    if ((token.type === 'link' || token.type === 'image') && !SAFE_URL.test(token.href.trim())) {
      token.href = '#';
    }
  },
});

// Allowlist for the rendered HTML. Everything the renderer above produces is
// listed here; anything an author writes as raw HTML has to fit the same
// list, so event handlers, scripts, frames, <base>, <meta>, <form> and
// <style> never reach the page.
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'em', 'strong', 'del', 's', 'b', 'i', 'u', 'mark', 'small', 'sub', 'sup', 'kbd', 'abbr', 'br', 'hr',
    'span', 'div', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
    'dl', 'dt', 'dd', 'details', 'summary', 'figure', 'figcaption', 'input', 'button', 'svg', 'path', 'circle',
    'video', 'source', 'time',
  ],
  allowedAttributes: {
    '*': ['class', 'id', 'title', 'aria-hidden', 'aria-label', 'role'],
    a: ['href', 'name', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
    th: ['align', 'colspan', 'rowspan', 'scope'],
    td: ['align', 'colspan', 'rowspan'],
    input: ['type', 'checked', 'disabled'],
    button: ['type', 'data-heading-id'],
    code: ['tabindex'],
    div: ['data-chart', 'data-terminal', 'data-tabs', 'data-diagram', 'data-repo'],
    svg: ['viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'xmlns'],
    path: ['d', 'fill', 'stroke', 'stroke-linecap', 'stroke-linejoin', 'stroke-width'],
    circle: ['cx', 'cy', 'r', 'fill', 'stroke'],
    details: ['open'],
    video: ['src', 'poster', 'controls', 'preload', 'playsinline', 'muted', 'loop', 'width', 'height'],
    source: ['src', 'type'],
    time: ['datetime'],
  },
  // Keep attribute case: the SVG viewBox on heading and callout icons must survive.
  parser: { lowerCaseAttributeNames: false },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'], video: ['https'], source: ['https'] },
  allowedSchemesAppliedToAttributes: ['href', 'src', 'cite', 'poster'],
  selfClosing: [...sanitizeHtml.defaults.selfClosing, 'source'],
  allowProtocolRelative: false,
  // GFM task lists render disabled checkboxes; nothing else may be an input.
  exclusiveFilter: (frame) => frame.tag === 'input' && frame.attribs.type !== 'checkbox',
  transformTags: {
    // A highlighted block scrolls sideways, so keyboard users need to focus it.
    code: (tagName, attribs) => {
      const next = { ...attribs };
      delete next.tabindex;
      if (/\bhljs\b/.test(next.class ?? '')) next.tabindex = '0';
      return { tagName, attribs: next };
    },
    a: (tagName, attribs) => linkWithRel(tagName, attribs, 'default'),
  },
};

const PAID_LINK = new RegExp(AFFILIATE_LINK_PATTERNS.join('|'));
const OWN_LINK = /^https?:\/\/((?!go\.)[a-z0-9-]+\.)?devops-daily\.com(\/|$)|^https?:\/\/github\.com\/The-DevOps-Daily(\/|$)/i;

/**
 * How a page's outside links are marked. 'default': referral and go links get
 * rel="sponsored". 'sponsored': a post a sponsor paid for, every outside link
 * gets it. 'unpaid': a post nobody paid for that still uses go links to count
 * clicks, so no link gets it.
 */
export type LinkRel = 'default' | 'sponsored' | 'unpaid';

// Google asks for rel="sponsored" on paid and referral links.
function linkWithRel(tagName: string, attribs: sanitizeHtml.Attributes, links: LinkRel) {
  const href = attribs.href ?? '';
  if (!/^https?:\/\//i.test(href) || attribs.rel) return { tagName, attribs };
  const paid =
    links === 'sponsored' ? !OWN_LINK.test(href) : links === 'default' && PAID_LINK.test(href);
  return { tagName, attribs: { ...attribs, rel: paid ? 'sponsored noopener noreferrer' : 'noopener noreferrer' } };
}

function optionsWithLinks(links: LinkRel): sanitizeHtml.IOptions {
  return {
    ...SANITIZE_OPTIONS,
    transformTags: {
      ...SANITIZE_OPTIONS.transformTags,
      a: (tagName, attribs) => linkWithRel(tagName, attribs, links),
    },
  };
}

const SANITIZE_OPTIONS_BY_LINKS: Record<LinkRel, sanitizeHtml.IOptions> = {
  default: SANITIZE_OPTIONS,
  sponsored: optionsWithLinks('sponsored'),
  unpaid: optionsWithLinks('unpaid'),
};

export function sanitizeRenderedHtml(html: string, links: LinkRel = 'default'): string {
  return sanitizeHtml(html, SANITIZE_OPTIONS_BY_LINKS[links]);
}

export function parseMarkdown(content: string, links: LinkRel = 'default'): string {
  usedHeadingIds.clear();
  reserveHeadingIds(content);
  const result = marked.parse(content);
  return typeof result === 'string' ? sanitizeRenderedHtml(result, links) : '';
}
