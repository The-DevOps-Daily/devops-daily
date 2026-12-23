import { escapeHtml as e } from './chart-data';
import {
  formatTimelineDate,
  graphNodes,
  type DiagramGroup,
  type DiagramNode,
  type DiagramSpec,
} from './post-diagram';

const KIND_TEXT = { request: '', return: 'response', error: 'error', retry: 'retry' } as const;

function nodeText(n: { label: string; sub?: string }): string {
  return n.sub ? `${e(n.label)} (${e(n.sub)})` : e(n.label);
}

function list(tag: 'ol' | 'ul', items: string[]): string {
  return items.length ? `<${tag}>${items.map((i) => `<li>${i}</li>`).join('')}</${tag}>` : '';
}

function groups(gs: DiagramGroup[]): string {
  return list(
    'ul',
    gs.map((g) => nodeText(g) + groups(g.groups ?? []) + list('ul', (g.nodes ?? []).map(nodeText)))
  );
}

/**
 * Build-time HTML inside a diagram placeholder: the same steps, events,
 * messages or connections as plain lists, readable without JavaScript. The
 * diagram replaces it when it mounts.
 */
export function diagramStaticHtml(spec: DiagramSpec): string {
  const out: string[] = ['<figure class="post-chart-static">'];
  if (spec.title) out.push(`<p><strong>${e(spec.title)}</strong></p>`);
  if (spec.type === 'timeline') {
    out.push(
      list(
        'ol',
        spec.events.map(
          (ev) =>
            `<time datetime="${e(ev.date)}">${e(formatTimelineDate(ev.date))}</time>: ${e(ev.label)}${ev.note ? `. ${e(ev.note)}` : ''}`
        )
      )
    );
  } else if (spec.type === 'sequence') {
    const label = new Map(spec.actors.map((a) => [a.id, a.label]));
    out.push(
      list(
        'ol',
        spec.messages.map((m) => {
          const extra = [KIND_TEXT[m.kind ?? 'request'], m.duration].filter(Boolean).join(', ');
          return `${e(label.get(m.from))} to ${e(label.get(m.to))}: ${e(m.label)}${extra ? ` (${e(extra)})` : ''}`;
        })
      )
    );
  } else if (spec.type === 'graph') {
    const nodes = graphNodes(spec);
    const label = new Map(nodes.map((n) => [n.id, n.label]));
    out.push(list('ul', nodes.map(nodeText)));
    if (spec.edges.length) {
      out.push('<p>Connections:</p>');
      out.push(
        list(
          'ul',
          spec.edges.map(
            ([from, to, text]) =>
              `${e(label.get(from) ?? from)} to ${e(label.get(to) ?? to)}${text ? ` (${e(text)})` : ''}`
          )
        )
      );
    }
  } else if (spec.type === 'infra') {
    if (spec.flow?.length) out.push(list('ol', spec.flow.map(nodeText)));
    out.push(groups(spec.groups));
  } else {
    out.push(
      list(
        'ol',
        spec.nodes.map((n: DiagramNode) => nodeText(n))
      )
    );
    if (spec.type === 'loop' && (spec.loopTop || spec.loopBack)) {
      out.push(
        `<p>${e([spec.loopTop, spec.loopBack].filter(Boolean).join(': '))}, then back to step 1.</p>`
      );
    }
    if (spec.type === 'branch' && spec.branch.length) {
      out.push('<p>Outcomes:</p>', list('ul', spec.branch.map(nodeText)));
    }
  }
  out.push('</figure>');
  return out.join('');
}
