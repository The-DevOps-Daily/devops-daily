const SPLIT_UNSAFE = ['blockquote', 'ul', 'ol', 'div', 'details', 'table', 'section', 'figure'];

/**
 * Splits rendered post HTML just before its first <h2>, so a block can sit
 * between the intro and the first section. Null when there is no <h2>, no
 * intro text before it, or the intro leaves an element open that the split
 * would cut in two.
 */
export function splitAtFirstH2(html: string): [intro: string, rest: string] | null {
  const at = html.search(/<h2[\s>]/i);
  if (at <= 0) return null;
  const intro = html.slice(0, at);
  if (intro.replace(/<[^>]*>/g, '').trim() === '') return null;
  for (const tag of SPLIT_UNSAFE) {
    const opened = intro.match(new RegExp(`<${tag}[\\s>]`, 'gi'))?.length ?? 0;
    const closed = intro.match(new RegExp(`</${tag}\\s*>`, 'gi'))?.length ?? 0;
    if (opened !== closed) return null;
  }
  return [intro, html.slice(at)];
}
