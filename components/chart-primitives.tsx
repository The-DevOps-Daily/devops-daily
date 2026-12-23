import React from 'react';
import { paddedDomain, niceAxisTicks, logAxisTicks, logSubTicks } from '@/lib/post-charts';

/** Below this container width charts switch to their phone layout. */
export const NARROW = 480;
export const LOG_LABEL = 'log scale';

/** Marker shapes and dash patterns that tell compared series apart without color. */
export type Shape = 'circle' | 'square' | 'triangle' | 'diamond' | 'down' | 'cross';
export const SHAPES: Shape[] = ['circle', 'square', 'triangle', 'diamond', 'down', 'cross'];
export const DASHES: Array<string | undefined> = [undefined, '7 4', '2 3', '10 3 2 3'];

export function Mark({
  shape,
  x,
  y,
  size,
  color,
}: {
  shape: Shape;
  x: number;
  y: number;
  size: number;
  color: string;
}) {
  const s = size;
  if (shape === 'square')
    return (
      <rect
        x={x - s * 0.85}
        y={y - s * 0.85}
        width={s * 1.7}
        height={s * 1.7}
        style={{ fill: color }}
      />
    );
  if (shape === 'triangle') {
    return (
      <path
        d={`M${x} ${y - s * 1.15}L${x + s * 1.1} ${y + s * 0.8}L${x - s * 1.1} ${y + s * 0.8}Z`}
        style={{ fill: color }}
      />
    );
  }
  if (shape === 'down') {
    return (
      <path
        d={`M${x} ${y + s * 1.15}L${x + s * 1.1} ${y - s * 0.8}L${x - s * 1.1} ${y - s * 0.8}Z`}
        style={{ fill: color }}
      />
    );
  }
  if (shape === 'cross') {
    const a = s * 1.15;
    const b = s * 0.4;
    return (
      <path
        d={`M${x - b} ${y - a}H${x + b}V${y - b}H${x + a}V${y + b}H${x + b}V${y + a}H${x - b}V${y + b}H${x - a}V${y - b}H${x - b}Z`}
        style={{ fill: color }}
      />
    );
  }
  if (shape === 'diamond') {
    return (
      <path
        d={`M${x} ${y - s * 1.2}L${x + s * 1.2} ${y}L${x} ${y + s * 1.2}L${x - s * 1.2} ${y}Z`}
        style={{ fill: color }}
      />
    );
  }
  return <circle cx={x} cy={y} r={s} style={{ fill: color }} />;
}

export const textWidth = (text: string, fontSize: number) =>
  Array.from(text).length * fontSize * 0.58;

/** A horizontal value axis: linear with round ticks inside the padded data
 *  range, or log10 when asked for and every value is above 0. */
export function horizontalAxis(
  values: number[],
  log: boolean | undefined,
  pad: number,
  target: number
) {
  const logAxis = log ? logAxisTicks(values) : null;
  if (logAxis) {
    const { lo, hi } = logAxis;
    const frac = (v: number) =>
      (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo));
    // A tick per decade (with 2x and 5x on short axes); on a narrow chart every
    // other decade, or fewer, counted from the top end.
    const decades = logAxis.ticks;
    const fits = (n: number) => n <= Math.max(2, target + 1);
    let ticks = logSubTicks(decades);
    if (!fits(ticks.length)) {
      let step = 1;
      while (!fits(Math.ceil(decades.length / step))) step++;
      ticks = decades.filter((_, i) => (decades.length - 1 - i) % step === 0);
    }
    return { frac, ticks, log: true };
  }
  const [min, max] = paddedDomain(Math.min(...values), Math.max(...values), pad);
  // A coarse step can leave one round tick inside the range; ask for more until two fit.
  let inside: number[] = [];
  for (let t = target; t <= target + 4 && inside.length < 2; t++) {
    inside = niceAxisTicks(min, max, t).filter((v) => v >= min && v <= max);
  }
  return {
    frac: (v: number) => (v - min) / (max - min),
    ticks: inside.length >= 2 ? inside : [min, max],
    log: false,
  };
}

/** Keeps edge tick labels inside the SVG. */
export function tickAnchor(px: number, width: number): 'start' | 'middle' | 'end' {
  return px < 28 ? 'start' : px > width - 28 ? 'end' : 'middle';
}

export interface ChartProps<S> {
  spec: S;
  width: number;
  label: string;
  describedBy?: string;
}

/**
 * Anchors for axis tick labels between left and right, and which of them to
 * show: walking from the top end down, a label that would touch the one
 * after it is dropped.
 */
export function fitTickLabels(
  xs: number[],
  labels: string[],
  fontSize: number,
  left: number,
  right: number
) {
  const anchors = xs.map(
    (x) =>
      (x - left < 14 ? 'start' : right - x < 14 ? 'end' : 'middle') as 'start' | 'middle' | 'end'
  );
  const extent = (i: number): [number, number] => {
    const w = textWidth(labels[i], fontSize);
    return anchors[i] === 'start'
      ? [xs[i], xs[i] + w]
      : anchors[i] === 'end'
        ? [xs[i] - w, xs[i]]
        : [xs[i] - w / 2, xs[i] + w / 2];
  };
  const show = xs.map(() => false);
  let limit = Infinity;
  for (let i = xs.length - 1; i >= 0; i--) {
    const [a, b] = extent(i);
    if (b + 6 <= limit) {
      show[i] = true;
      limit = a;
    }
  }
  return { anchors, show };
}
