import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  diagramIssues,
  formatTimelineDate,
  parseDiagramSpec,
  timelineTime,
} from '@/lib/post-diagram';
import { DiagramBlock } from '@/components/post-diagram-blocks';
import { parseMarkdown } from '@/lib/markdown';
import { toPortableMarkdown } from '@/lib/portable-markdown';

const messages = (spec: unknown) => diagramIssues(spec).map((i) => `${i.path}: ${i.message}`);

describe('diagramIssues', () => {
  it('accepts a valid graph', () => {
    expect(
      diagramIssues({
        type: 'graph',
        columns: [
          [{ id: 'a', label: 'A', detail: 'more' }],
          [{ id: 'b', label: 'B', icon: 'database' }],
        ],
        edges: [['a', 'b', 'SQL']],
      })
    ).toEqual([]);
  });

  it('reports graph edges to unknown nodes and duplicate or missing ids', () => {
    expect(
      messages({
        type: 'graph',
        columns: [
          [
            { id: 'a', label: 'A' },
            { id: 'a', label: 'A again' },
          ],
          [{ label: 'no id' }],
        ],
        edges: [['a', 'zz'], ['a']],
      })
    ).toEqual([
      'columns[0][1].id: "a" duplicates columns[0][0].id',
      'columns[1][0].id: graph nodes need an id',
      'edges[0][1]: "zz" is not a node id',
      'edges[1]: must be [fromId, toId] or [fromId, toId, "label"]',
    ]);
  });

  it('reports a branch without outcomes', () => {
    expect(messages({ type: 'branch', nodes: [{ label: 'a' }] })).toEqual([
      'branch: a branch diagram needs a non-empty "branch" array of outcomes',
    ]);
  });

  it('reports nodes the renderer would drop or restyle silently', () => {
    expect(
      messages({
        type: 'flow',
        nodes: [
          { label: 'a', tone: 'pink', icon: 'databse', detail: 'x' },
          { sub: 'no label' },
          'text',
        ],
      })
    ).toEqual([
      'nodes[0].detail: unknown field "detail"; allowed: id, label, sub, icon, tone, variant, status',
      'nodes[0].tone: must be one of slate, blue, green, violet, red, amber, accent',
      expect.stringMatching(/^nodes\[0\]\.icon: "databse" is not a built-in icon/),
      'nodes[1]: must be a node object with a string "label"; the renderer drops it',
      'nodes[2]: must be a node object with a string "label"; the renderer drops it',
    ]);
    expect(diagramIssues({ type: 'flow', nodes: [{ label: 'a', icon: '🚀' }] })).toEqual([]);
  });

  it('reports fields a type does not use and nodes hidden by nested groups', () => {
    expect(
      messages({
        type: 'infra',
        goal: 'x',
        groups: [{ label: 'host', groups: [{ label: 'vm' }], nodes: [{ label: 'lost' }] }],
      })
    ).toEqual([
      'goal: unknown field "goal"; allowed: type, title, groups, flow, legend',
      'groups[0].nodes: is ignored when the group also has "groups"; nest the nodes in a child group',
    ]);
  });

  it('marks unrenderable specs fatal, matching the parser', () => {
    for (const spec of [
      { type: 'pie' },
      { type: 'flow', nodes: [] },
      { type: 'graph' },
      { type: 'infra', groups: [] },
    ]) {
      expect(diagramIssues(spec).some((i) => i.fatal)).toBe(true);
      expect(parseDiagramSpec(JSON.stringify(spec))).toBeNull();
    }
  });
});

const AUTO = {
  type: 'graph',
  layout: 'auto',
  title: 'Two drift detectors',
  nodes: [
    { id: 'art', label: 'Infrahub artifacts', status: 'ok' },
    { id: 'dc', label: 'drift_check.py', tone: 'blue' },
    { id: 'plan', label: 'tofu plan', tone: 'violet' },
    { id: 'dns', label: 'PowerDNS', detail: 'The live zone' },
  ],
  edges: [
    ['art', 'dc', 'fetch'],
    ['dc', 'dns', 'API'],
    ['plan', 'dns', 'refresh'],
  ],
  legend: [{ tone: 'blue', label: 'Script' }],
};

const SEQ = {
  type: 'sequence',
  actors: [
    { id: 'client', label: 'Client' },
    { id: 'kb', label: 'Knowledge base' },
    { id: 'llm', label: 'Claude Haiku 5.5' },
  ],
  messages: [
    { from: 'client', to: 'kb', label: 'Retrieve question' },
    { from: 'kb', to: 'client', label: 'Top 3 chunks', kind: 'return', duration: '0.73 s' },
    { from: 'client', to: 'llm', label: 'Prompt and context', kind: 'retry' },
    { from: 'llm', to: 'client', label: '502', kind: 'error' },
    { from: 'client', to: 'client', label: 'Back off' },
  ],
};

const TIMELINE = {
  type: 'timeline',
  title: 'Dirty Frag disclosure timeline',
  events: [
    { date: '2026-04-30', label: 'Reported to maintainers' },
    { date: '2026-05-07', label: 'Public disclosure', tone: 'red' },
    { date: '2026-05-07', label: 'ESP fix merged', tone: 'green', note: 'netdev tree' },
  ],
};

describe('auto graphs, sequences and timelines', () => {
  it('accepts valid specs', () => {
    expect(diagramIssues(AUTO)).toEqual([]);
    expect(diagramIssues({ ...AUTO, direction: 'TB' })).toEqual([]);
    expect(diagramIssues(SEQ)).toEqual([]);
    expect(diagramIssues(TIMELINE)).toEqual([]);
  });

  it('reports auto graph mistakes', () => {
    expect(
      messages({
        ...AUTO,
        direction: 'down',
        columns: [],
        edges: [
          ['art', 'art'],
          ['dc', 'nope', ''],
        ],
        legend: [
          { tone: 'red', label: 'Unused' },
          { tone: 'blue', label: '' },
        ],
      })
    ).toEqual([
      'legend[0].tone: no node uses tone "red"',
      'legend[1].label: must be a non-empty string',
      'columns: is not used with "layout": "auto"; list the nodes in "nodes"',
      'direction: must be "LR" or "TB"',
      'edges[0]: connects a node to itself; the auto layout draws no loops',
      'edges[1][1]: "nope" is not a node id',
      'edges[1][2]: is an empty label; leave it out',
    ]);
    expect(
      messages({
        type: 'graph',
        direction: 'TB',
        nodes: [{ id: 'a', label: 'A' }],
        columns: [[{ id: 'a', label: 'A' }]],
      })
    ).toEqual([
      'nodes: needs "layout": "auto"; without it a graph takes "columns"',
      'direction: needs "layout": "auto"',
    ]);
  });

  it('reports unknown actors, empty messages and bad kinds in a sequence', () => {
    expect(
      messages({
        type: 'sequence',
        actors: [
          { id: 'a', label: 'A' },
          { id: 'a', label: 'Again' },
          { id: 'b', label: '' },
        ],
        messages: [
          { from: 'a', to: 'zz', label: '' },
          { from: 'a', to: 'b', label: 'ok', kind: 'reply', duration: ' ', note: 'x' },
        ],
      })
    ).toEqual([
      'actors[1].id: "a" duplicates actors[0].id',
      'actors[2].label: must be a non-empty string',
      'messages[0].to: "zz" is not an actor id (a, b)',
      'messages[0].label: must be a non-empty string',
      'messages[1].note: unknown field "note"; allowed: from, to, label, kind, duration',
      'messages[1].duration: is empty; leave it out',
      'messages[1].kind: must be one of request, return, error, retry',
    ]);
    expect(
      diagramIssues({ type: 'sequence', actors: [{ id: 'a', label: 'A' }], messages: [] }).filter(
        (i) => i.fatal
      )
    ).toHaveLength(2);
  });

  it('reports bad dates and events out of order', () => {
    expect(
      messages({
        type: 'timeline',
        events: [
          { date: '2026-05-07', label: 'b' },
          { date: '2026-04-30', label: 'a' },
          { date: '2026-02-31', label: 'c' },
          { date: 'May 7', label: '' },
        ],
      })
    ).toEqual([
      'events[1].date: 2026-04-30 is before events[0].date 2026-05-07; list events in date order',
      'events[2].date: "2026-02-31" is not YYYY, YYYY-MM, YYYY-MM-DD or YYYY-MM-DDTHH:MMZ',
      'events[3].label: must be a non-empty string',
      'events[3].date: "May 7" is not YYYY, YYYY-MM, YYYY-MM-DD or YYYY-MM-DDTHH:MMZ',
    ]);
  });

  it('parses what the renderers need and drops what they cannot draw', () => {
    const auto = parseDiagramSpec(JSON.stringify(AUTO));
    expect(auto).toMatchObject({
      type: 'graph',
      layout: 'auto',
      direction: 'LR',
      legend: [{ tone: 'blue', label: 'Script' }],
    });
    const seq = parseDiagramSpec(
      JSON.stringify({
        ...SEQ,
        messages: [...SEQ.messages, { from: 'ghost', to: 'kb', label: 'x' }],
      })
    );
    expect(seq?.type === 'sequence' && seq.messages.map((m) => m.kind)).toEqual([
      'request',
      'return',
      'retry',
      'error',
      'request',
    ]);
    expect(
      parseDiagramSpec(JSON.stringify({ type: 'sequence', actors: SEQ.actors, messages: [] }))
    ).toBeNull();
    expect(
      parseDiagramSpec(JSON.stringify({ type: 'timeline', events: [{ date: 'soon', label: 'x' }] }))
    ).toBeNull();
  });

  it('checks seconds in timeline times', () => {
    expect(
      messages({
        type: 'timeline',
        events: [
          { date: '2026-03-01T10:00:59Z', label: 'a' },
          { date: '2026-03-01T10:00:01Z', label: 'b' },
          { date: '2026-03-01T10:00:99Z', label: 'c' },
        ],
      })
    ).toEqual([
      'events[1].date: 2026-03-01T10:00:01Z is before events[0].date 2026-03-01T10:00:59Z; list events in date order',
      'events[2].date: "2026-03-01T10:00:99Z" is not YYYY, YYYY-MM, YYYY-MM-DD or YYYY-MM-DDTHH:MMZ',
    ]);
    expect(formatTimelineDate('2026-03-01T10:00:59Z')).toBe('1 Mar 2026, 10:00:59 UTC');
  });

  it('formats timeline dates as precisely as they are written', () => {
    expect(formatTimelineDate('2026-05-07')).toBe('7 May 2026');
    expect(formatTimelineDate('2026-05')).toBe('May 2026');
    expect(formatTimelineDate('2026')).toBe('2026');
    expect(formatTimelineDate('2026-05-07T14:05Z')).toBe('7 May 2026, 14:05 UTC');
    expect(formatTimelineDate('2026-05-07T14:05+02:00')).toBe('7 May 2026, 14:05 UTC+02:00');
    expect(timelineTime('2026-05-07T14:05+02:00')).toBe(Date.parse('2026-05-07T12:05:00Z'));
  });
});

const render = (spec: unknown, width = 720) =>
  renderToStaticMarkup(
    createElement(DiagramBlock, {
      spec: parseDiagramSpec(JSON.stringify(spec))!,
      initialWidth: width,
    })
  );

describe('diagram rendering', () => {
  it('draws an auto graph with legend, connections and focusable nodes', () => {
    const html = render(AUTO);
    expect(html).toContain('class="pd-agraph"');
    expect(
      html.match(/class="pd-node pd-clickable[^"]*"[^>]*tabindex="0"[^>]*role="button"/g)
    ).toHaveLength(4);
    expect(html).toContain('>Full screen</button>');
    expect(html).toMatch(
      /<ul class="pd-legend" aria-label="Legend"><li><span class="pd-swatch t-blue"[^>]*><\/span>Script<\/li><li><span class="pd-dot pd-dot-inline s-ok"[^>]*><\/span>OK<\/li><\/ul>/
    );
    expect(html).toContain('<summary>Connections</summary>');
    expect(html).toMatch(
      /Infrahub artifacts<span aria-hidden="true"> → <\/span><span class="pd-sr"> to <\/span>drift_check.py<span class="pd-conn-label">fetch<\/span>/
    );
    expect(html).toContain('data-direction="LR"');
  });

  it('turns a wide auto graph top to bottom on a phone when that fits', () => {
    const chain = {
      type: 'graph',
      layout: 'auto',
      nodes: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: `Service ${id}` })),
      edges: [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['d', 'e'],
      ],
    };
    expect(render(chain, 720)).toContain('data-direction="LR"');
    expect(render(chain, 340)).toContain('data-direction="TB"');
    expect(render({ ...chain, direction: 'TB' }, 720)).toContain('data-direction="TB"');
  });

  it('draws a sequence with lifelines when it fits and a numbered list when it does not', () => {
    const wide = render(SEQ, 720);
    expect(wide).toContain('class="pd-seq-svg"');
    expect(wide.match(/class="pd-lifeline"/g)).toHaveLength(3);
    expect(wide).toContain('<ol class="pd-sr"');
    expect(wide).toContain('0.73 s');
    const narrow = render(SEQ, 340);
    expect(narrow).not.toContain('pd-seq-svg');
    expect(narrow).toContain('<ol class="pd-seq-list"');
    expect(narrow.match(/<li class="pd-seq-item/g)).toHaveLength(5);
    expect(narrow).toContain('<span class="pd-sr"> to itself</span>');
    expect(narrow).toContain('Response · 0.73 s');
    expect(narrow).toContain('aria-label="Next message"');
    // A legend for the arrow styles in use.
    for (const kind of ['Request', 'Response', 'Retry', 'Error'])
      expect(narrow).toContain(`</svg>${kind}</li>`);
  });

  it('labels auto graph edges by their own index when the renderer skips one', () => {
    const html = render({
      type: 'graph',
      layout: 'auto',
      nodes: [
        { id: 'a', label: 'One' },
        { id: 'b', label: 'Two' },
      ],
      edges: [
        ['a', 'a', 'discarded'],
        ['a', 'b', 'kept'],
      ],
    });
    expect(html).toContain('>kept</tspan>');
    expect(html).not.toContain('>discarded</tspan>');
  });

  it('draws self messages with their kind and shows an author legend on a sequence', () => {
    const html = render({
      type: 'sequence',
      actors: [
        { id: 'a', label: 'A', tone: 'blue' },
        { id: 'b', label: 'B' },
      ],
      messages: [
        { from: 'a', to: 'b', label: 'call' },
        { from: 'a', to: 'a', label: 'fails', kind: 'error' },
        { from: 'b', to: 'b', label: 'done', kind: 'return' },
      ],
      legend: [{ tone: 'blue', label: 'External service' }],
    });
    expect(html).toContain('External service</li>');
    expect(html.match(/class="pd-seq-x"/g)).toHaveLength(1);
    expect(html).toMatch(
      /k-return[^>]*><path class="pd-seq-self"[^>]*><\/path><path class="pd-seq-open"/
    );
  });

  it('draws a timeline as an ordered list with machine-readable dates', () => {
    const html = render(TIMELINE);
    expect(html).toContain('<ol aria-label="Dirty Frag disclosure timeline"');
    expect(html).toContain('<time dateTime="2026-04-30"');
    expect(html).toContain('>7 May 2026</time>');
    expect(html).toContain('>ESP fix merged</p>');
    expect(html).toContain('>netdev tree</p>');
  });

  it('keeps the text of every new type in the static HTML and portable Markdown', () => {
    const seq = parseMarkdown('```diagram\n' + JSON.stringify(SEQ) + '\n```');
    expect(seq).toContain('<li>Knowledge base to Client: Top 3 chunks (response, 0.73 s)</li>');
    const tl = parseMarkdown('```diagram\n' + JSON.stringify(TIMELINE) + '\n```');
    expect(tl).toContain(
      '<li><time datetime="2026-04-30">30 Apr 2026</time>: Reported to maintainers</li>'
    );
    const graph = parseMarkdown('```diagram\n' + JSON.stringify(AUTO) + '\n```');
    expect(graph).toContain('<li>tofu plan to PowerDNS (refresh)</li>');

    expect(toPortableMarkdown('```diagram\n' + JSON.stringify(SEQ) + '\n```')).toContain(
      '2. Knowledge base -> Client: Top 3 chunks (response, 0.73 s)'
    );
    expect(toPortableMarkdown('```diagram\n' + JSON.stringify(TIMELINE) + '\n```')).toContain(
      '- **7 May 2026**: ESP fix merged. netdev tree'
    );
    expect(toPortableMarkdown('```diagram\n' + JSON.stringify(AUTO) + '\n```')).toContain(
      '- **tofu plan** -> **PowerDNS** (refresh)'.replace(/\*\*/g, '')
    );
  });
});
