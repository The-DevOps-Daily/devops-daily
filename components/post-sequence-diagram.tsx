'use client';

import React, { useId, useRef, useState } from 'react';
import { wrapText } from '@/lib/diagram-layout';
import type { SequenceDiagramSpec, SequenceKind, SequenceMessage } from '@/lib/post-diagram';

const KIND_TEXT: Record<SequenceKind, string> = {
  request: 'Request',
  return: 'Response',
  error: 'Error',
  retry: 'Retry',
};

const GUTTER = 34;
const ACTOR_MIN = 96;
const ACTOR_MAX = 170;
const LABEL_CHARS = 30;
const LINE = 15;
const SELF = 34;

const textW = (s: string, px: number) => s.length * px;

interface Row {
  m: SequenceMessage;
  lines: string[];
  top: number;
  /** y of the arrow */
  y: number;
  bottom: number;
}

/** Where the actors and messages go, and how wide the drawing has to be. */
export function sequenceGeometry(spec: SequenceDiagramSpec) {
  const actors = spec.actors;
  const index = new Map(actors.map((a, i) => [a.id, i]));
  const headerLines = actors.map((a) => wrapText(a.label, 16));
  const boxW = actors.map((a, i) =>
    Math.min(
      ACTOR_MAX,
      Math.max(
        ACTOR_MIN,
        Math.max(...headerLines[i].map((l) => textW(l, 8.6)), textW(a.sub ?? '', 7.2)) + 30
      )
    )
  );
  const headerH = Math.max(
    ...actors.map((a, i) => 22 + headerLines[i].length * 18 + (a.sub ? 18 : 0))
  );
  // Distance between neighbouring lifelines: room for the boxes first.
  const gaps = actors.slice(1).map((_, i) => (boxW[i] + boxW[i + 1]) / 2 + 18);
  const labelLines = spec.messages.map((m) => wrapText(m.label, LABEL_CHARS));
  const labelW = labelLines.map((ls) => Math.max(...ls.map((l) => textW(l, 6.9))) + 16);
  let rightExtra = boxW.at(-1)! / 2;
  // Then each message label must fit over the lifelines it spans.
  const order = spec.messages.map((_, i) => i);
  order.sort((a, b) => {
    const span = (i: number) =>
      Math.abs(index.get(spec.messages[i].to)! - index.get(spec.messages[i].from)!);
    return span(a) - span(b);
  });
  for (const i of order) {
    const m = spec.messages[i];
    const a = index.get(m.from)!;
    const b = index.get(m.to)!;
    if (a === b) {
      const need = SELF + 8 + labelW[i];
      if (a === actors.length - 1) rightExtra = Math.max(rightExtra, need);
      else if (gaps[a] < need + 12) gaps[a] = need + 12;
      continue;
    }
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const have = gaps.slice(lo, hi).reduce((s, g) => s + g, 0);
    const need = labelW[i] + 24;
    if (have < need) for (let k = lo; k < hi; k++) gaps[k] += (need - have) / (hi - lo);
  }
  const durW = Math.max(
    0,
    ...spec.messages.map((m) => (m.duration ? textW(m.duration, 6.9) + 16 : 0))
  );
  const xs: number[] = [GUTTER + boxW[0] / 2];
  gaps.forEach((g, i) => xs.push(xs[i] + g));
  const rows: Row[] = [];
  let y = headerH + 22;
  spec.messages.forEach((m, i) => {
    const self = m.from === m.to;
    const top = y;
    const arrow = top + labelLines[i].length * LINE + 6;
    const bottom = arrow + (self ? 22 : 0) + 16;
    rows.push({ m, lines: labelLines[i], top, y: arrow, bottom });
    y = bottom;
  });
  const width = Math.ceil(xs.at(-1)! + rightExtra + (durW ? durW + 8 : 8));
  return {
    xs,
    boxW,
    headerH,
    headerLines,
    rows,
    width,
    height: Math.ceil(y + 10),
    durX: width - 4,
    index,
  };
}

function Arrow({
  x1,
  x2,
  y,
  kind,
  hot,
}: {
  x1: number;
  x2: number;
  y: number;
  kind: SequenceKind;
  hot: boolean;
}) {
  const dir = Math.sign(x2 - x1) || 1;
  const tip = x2 - dir * 1;
  const cls = 'pd-seq-line k-' + kind + (hot ? ' hot' : '');
  const head =
    kind === 'return'
      ? `M${tip - dir * 8} ${y - 4.5} L${tip} ${y} L${tip - dir * 8} ${y + 4.5}`
      : `M${tip - dir * 9} ${y - 4.5} L${tip} ${y} L${tip - dir * 9} ${y + 4.5} Z`;
  return (
    <g className={cls}>
      <line x1={x1} y1={y} x2={tip - dir * 2} y2={y} />
      <path d={head} className={kind === 'return' ? 'pd-seq-open' : 'pd-seq-head'} />
      {kind === 'error' && (
        <path
          className="pd-seq-x"
          d={`M${x2 - dir * 22 - 4} ${y - 4} l8 8 M${x2 - dir * 22 - 4} ${y + 4} l8 -8`}
        />
      )}
    </g>
  );
}

function SelfArrow({
  x,
  y,
  kind,
  hot,
}: {
  x: number;
  y: number;
  kind: SequenceKind;
  hot: boolean;
}) {
  const cls = 'pd-seq-line k-' + kind + (hot ? ' hot' : '');
  return (
    <g className={cls}>
      <path
        className="pd-seq-self"
        d={`M${x} ${y} H${x + SELF} V${y + 20} H${x + 4}`}
        fill="none"
      />
      <path
        className={kind === 'return' ? 'pd-seq-open' : 'pd-seq-head'}
        d={`M${x + 12} ${y + 15.5} L${x + 3} ${y + 20} L${x + 12} ${y + 24.5}${kind === 'return' ? '' : ' Z'}`}
      />
      {kind === 'error' && (
        <path className="pd-seq-x" d={`M${x + 16} ${y + 16} l8 8 M${x + 16} ${y + 24} l8 -8`} />
      )}
    </g>
  );
}

/**
 * Actors with lifelines and numbered messages between them. Below `width`
 * the same messages are a numbered vertical conversation. Previous and Next
 * step through the messages one at a time in both layouts.
 */
export function SequenceDiagram({ spec, width }: { spec: SequenceDiagramSpec; width: number }) {
  const g = sequenceGeometry(spec);
  const wide = g.width <= width;
  const [step, setStep] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const uid = useId();
  const n = spec.messages.length;
  const label = (id: string) => spec.actors[g.index.get(id)!]?.label ?? id;
  const kinds = [...new Set(spec.messages.map((m) => m.kind ?? 'request'))];

  const go = (next: number | null) => {
    setStep(next);
    if (next === null || wide) return;
    listRef.current?.children[next]?.scrollIntoView?.({ block: 'nearest' });
  };
  const current = step === null ? null : spec.messages[step];

  return (
    <div className={'pdiag pd-seq' + (step !== null ? ' pd-stepping' : '')}>
      <div className="pd-toolbar">
        {spec.title && <span className="pd-title pd-title-inline">{spec.title}</span>}
        <div className="pd-stepper" role="group" aria-label="Step through the messages">
          <button
            type="button"
            className="pd-btn"
            aria-label="Previous message"
            disabled={step === 0}
            onClick={() => go(step === null ? n - 1 : step - 1)}
          >
            &#8592;
          </button>
          <span className="pd-step-count" aria-hidden="true">
            {step === null ? `${n} steps` : `${step + 1} / ${n}`}
          </span>
          <button
            type="button"
            className="pd-btn"
            aria-label="Next message"
            disabled={step === n - 1}
            onClick={() => go(step === null ? 0 : step + 1)}
          >
            &#8594;
          </button>
          {step !== null && (
            <button type="button" className="pd-btn" onClick={() => go(null)}>
              All
            </button>
          )}
        </div>
      </div>

      {wide && (
        <div className="pd-seq-scroll">
          <svg
            className="pd-seq-svg"
            viewBox={`0 0 ${g.width} ${g.height}`}
            width={g.width}
            height={g.height}
            aria-hidden="true"
          >
            {spec.actors.map((a, i) => (
              <line
                key={a.id}
                className="pd-lifeline"
                x1={g.xs[i]}
                y1={g.headerH}
                x2={g.xs[i]}
                y2={g.height - 6}
              />
            ))}
            {g.rows.map((r, i) => {
              const a = g.xs[g.index.get(r.m.from)!];
              const b = g.xs[g.index.get(r.m.to)!];
              const kind = r.m.kind ?? 'request';
              const hot = step === i;
              const self = a === b;
              const cx = self ? a + SELF + 8 : (a + b) / 2;
              return (
                <g
                  key={i}
                  className={
                    'pd-seq-row' +
                    (hot ? ' is-current' : '') +
                    (step !== null && !hot ? ' is-dim' : '')
                  }
                >
                  <text className="pd-seq-num" x={4} y={r.y + 4}>
                    {String(i + 1).padStart(2, '0')}
                  </text>
                  <text
                    className={'pd-seq-label k-' + kind}
                    x={cx}
                    y={r.top + 11}
                    textAnchor={self ? 'start' : 'middle'}
                  >
                    {r.lines.map((l, li) => (
                      <tspan key={li} x={cx} dy={li === 0 ? 0 : LINE}>
                        {kind === 'retry' && li === 0 ? '\u21bb ' : ''}
                        {l}
                      </tspan>
                    ))}
                  </text>
                  {self ? (
                    <SelfArrow x={a} y={r.y} kind={kind} hot={hot} />
                  ) : (
                    <Arrow x1={a} x2={b} y={r.y} kind={kind} hot={hot} />
                  )}
                  {r.m.duration && (
                    <text className="pd-seq-dur" x={g.durX} y={r.y + 4} textAnchor="end">
                      {r.m.duration}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <div className="pd-seq-actors" style={{ width: g.width, height: g.headerH }}>
            {spec.actors.map((a, i) => (
              <div
                key={a.id}
                className={'pd-seq-actor' + (a.tone ? ' t-' + a.tone : '')}
                style={{ left: g.xs[i] - g.boxW[i] / 2, width: g.boxW[i], height: g.headerH - 8 }}
              >
                <div className="pd-lab">
                  {g.headerLines[i].map((l, li) => (
                    <span key={li}>{l}</span>
                  ))}
                </div>
                {a.sub && (
                  <div className="pd-sub" title={a.sub}>
                    {a.sub}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <ol
        ref={listRef}
        className={wide ? 'pd-sr' : 'pd-seq-list'}
        aria-label={spec.title ?? 'Sequence of messages'}
      >
        {spec.messages.map((m, i) => {
          const kind = m.kind ?? 'request';
          const back = g.index.get(m.to)! < g.index.get(m.from)!;
          return (
            <li
              key={i}
              className={
                'pd-seq-item k-' +
                kind +
                (back ? ' is-back' : '') +
                (step === i ? ' is-current' : '') +
                (step !== null && step !== i ? ' is-dim' : '')
              }
              aria-current={step === i ? 'step' : undefined}
            >
              <span className="pd-step-number" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <div className="pd-seq-body">
                <div className="pd-seq-route">
                  {label(m.from)}
                  {m.from === m.to ? (
                    <span className="pd-sr"> to itself</span>
                  ) : (
                    <>
                      <span aria-hidden="true"> &#8594; </span>
                      <span className="pd-sr"> to </span>
                      {label(m.to)}
                    </>
                  )}
                </div>
                <div className="pd-seq-text">{m.label}</div>
                {(kind !== 'request' || m.duration) && (
                  <div className="pd-seq-meta">
                    {[kind !== 'request' ? KIND_TEXT[kind] : null, m.duration]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {(kinds.length > 1 || spec.legend) && (
        <ul className="pd-legend" aria-label="Legend">
          {(spec.legend ?? []).map((item) => (
            <li key={item.tone}>
              <span className={'pd-swatch t-' + item.tone} aria-hidden="true" />
              {item.label}
            </li>
          ))}
          {(kinds.length > 1 ? kinds : []).map((k) => (
            <li key={k}>
              <svg width="30" height="10" aria-hidden="true" className={'pd-seq-line k-' + k}>
                <line x1="1" y1="5" x2="26" y2="5" />
              </svg>
              {KIND_TEXT[k]}
            </li>
          ))}
        </ul>
      )}

      <p className="pd-sr" aria-live="polite" aria-atomic="true" id={uid}>
        {current
          ? `Step ${step! + 1} of ${n}: ${label(current.from)} to ${label(current.to)}, ${current.label}${
              current.duration ? `, ${current.duration}` : ''
            }`
          : ''}
      </p>
    </div>
  );
}
