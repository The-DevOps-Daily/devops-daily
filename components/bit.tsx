import type { ReactNode } from 'react';
import { BIT_COMPACT_MAX, type BitAccessory, type BitState } from '@/lib/bit';
import { cn } from '@/lib/utils';

const INK = '#17171d';
const AMBER = '#f59e0b';
const WHITE = '#fafafa';
const PUPIL = '#0b0b0f';
const GREEN = '#34d399';
const RED = '#f87171';
const GREY = '#a1a1aa';
const DIM = '#52525b';

const LED: Partial<Record<BitState, string>> = {
  running: GREEN,
  passed: GREEN,
  celebrate: GREEN,
  failed: RED,
  asleep: DIM,
};

interface Geometry {
  outline: number;
  eye: number;
  pupil: number;
  eyeX: [number, number];
  stroke: number;
  led: number;
  compact: boolean;
}

const REGULAR: Geometry = {
  outline: 2,
  eye: 3,
  pupil: 1.25,
  eyeX: [19, 29],
  stroke: 2,
  led: 1.5,
  compact: false,
};
const COMPACT: Geometry = {
  outline: 2.5,
  eye: 3.5,
  pupil: 1.7,
  eyeX: [18.5, 29.5],
  stroke: 2.5,
  led: 2,
  compact: true,
};
const EYE_Y = 23;

function line(color: string, width: number) {
  return {
    stroke: color,
    strokeWidth: width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
}

function Eyes({
  g,
  look = [0.5, 0.5],
  sizes,
}: {
  g: Geometry;
  look?: [number, number];
  sizes?: [number, number];
}) {
  return (
    <g className="bit-eyes">
      {g.eyeX.map((x, i) => {
        const r = sizes?.[i] ?? g.eye;
        const shift = r / 3;
        return (
          <g key={x}>
            <circle cx={x} cy={EYE_Y} r={r} fill={WHITE} />
            <circle
              cx={x + look[0] * shift}
              cy={EYE_Y + look[1] * shift}
              r={(g.pupil * r) / g.eye}
              fill={PUPIL}
            />
          </g>
        );
      })}
    </g>
  );
}

function face(state: BitState, g: Geometry, extras: boolean): ReactNode {
  const s = (color: string, width = g.stroke) => line(color, width);
  const bar = (color = GREEN, width = 4) => (
    <rect
      x={24 - width / 2}
      y={30}
      width={width}
      height={g.compact ? 2.5 : 2}
      rx={1}
      fill={color}
    />
  );
  const happy = g.eyeX.map((x) => (
    <path key={x} d={`M${x - 3} ${EYE_Y + 1.5}q3-4.5 6 0`} {...s(WHITE)} />
  ));
  const smile = <path d="M20.5 30q3.5 4 7 0" {...s(GREEN)} />;

  switch (state) {
    case 'running':
      return (
        <>
          <Eyes g={g} look={[1, -1]} />
          {bar(GREEN, 2.5)}
        </>
      );
    case 'passed':
      return (
        <>
          {happy}
          {smile}
        </>
      );
    case 'failed':
      return (
        <>
          {g.eyeX.map((x) => (
            <path key={x} d={`M${x - 2.5} ${EYE_Y}h5`} {...s(WHITE)} />
          ))}
          <path d="M20.5 33q3.5-3.5 7 0" {...s(RED)} />
          {extras && <circle cx={35} cy={19} r={1.5} fill="#38bdf8" opacity={0.85} />}
        </>
      );
    case 'asleep':
      return (
        <>
          {g.eyeX.map((x) => (
            <path key={x} d={`M${x - 3} ${EYE_Y}q3 3 6 0`} {...s(GREY)} />
          ))}
          {bar(DIM, 3)}
          {extras && (
            <g className="bit-z" {...line(GREY, 1.6)}>
              <path d="M38 3.5h4l-4 4h4" />
              <path d="M43.5.8h2.5l-2.5 2.5h2.5" strokeWidth={1.2} />
            </g>
          )}
        </>
      );
    case 'celebrate':
      return (
        <>
          {happy}
          <path d="M19 31.5q5 6 10 0" {...s(GREEN)} />
          {extras && (
            <g className="bit-spark">
              <path d="M8 1.5l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z" fill="#fbbf24" />
              <path d="M41 4l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9z" fill={GREEN} />
            </g>
          )}
        </>
      );
    case 'lost':
      return (
        <>
          <Eyes g={g} look={[-1, -0.4]} sizes={[g.eye, g.eye + 0.8]} />
          <circle cx={24} cy={31.5} r={1.6} {...s(GREEN, 1.6)} />
          {extras && (
            <g className="bit-q">
              <path d="M40 3.5a2.6 2.6 0 1 1 3.4 2.5c-.8.3-.9.8-.9 1.6" {...line(AMBER, 1.8)} />
              <circle cx={42.5} cy={10.4} r={1} fill={AMBER} />
            </g>
          )}
        </>
      );
    case 'busy':
      return (
        <>
          {g.eyeX.map((x) => (
            <g key={x}>
              <path
                d={`M${x - g.eye} ${EYE_Y}a${g.eye} ${g.eye} 0 0 0 ${2 * g.eye} 0z`}
                fill={WHITE}
              />
              <circle cx={x} cy={EYE_Y + 1.1} r={g.pupil} fill={PUPIL} />
            </g>
          ))}
          {bar(GREEN, 5)}
          {extras && (
            <path
              className="bit-hourglass"
              d="M39 1.5h6M39 9.5h6M40 1.5c0 2.8 4 2.8 4 4s-4 1.2-4 4M44 1.5c0 2.8-4 2.8-4 4s4 1.2 4 4"
              {...line(AMBER, 1.4)}
            />
          )}
        </>
      );
    case 'wave':
      return (
        <>
          <Eyes g={g} />
          {smile}
        </>
      );
    case 'typing':
      return (
        <>
          <Eyes g={g} look={[0.3, 1.3]} />
          {bar(GREEN, 3)}
        </>
      );
    default:
      return (
        <>
          <Eyes g={g} />
          {bar()}
        </>
      );
  }
}

function accessory(name: BitAccessory, g: Geometry): ReactNode {
  switch (name) {
    case 'hardhat':
      return (
        <>
          <path d="M13 11a11 9 0 0 1 22 0z" fill="#fbbf24" stroke={INK} strokeWidth={1} />
          <rect x={22.5} y={3} width={3} height={8} rx={1} fill={AMBER} />
          <rect
            x={9}
            y={9.5}
            width={30}
            height={3}
            rx={1.5}
            fill="#fbbf24"
            stroke={INK}
            strokeWidth={1}
          />
        </>
      );
    case 'headset':
      return (
        <>
          <path d="M7 24v-6a17 14 0 0 1 34 0v6" stroke={GREY} strokeWidth={2.2} fill="none" />
          <rect x={3} y={19} width={5} height={10} rx={2} fill={GREY} />
          <rect x={40} y={19} width={5} height={10} rx={2} fill={GREY} />
          <path d="M43 28q0 6-11 5" {...line(GREY, 1.6)} />
          <circle cx={31} cy={33} r={1.8} fill={GREY} />
        </>
      );
    case 'partyhat':
      return (
        <>
          <path d="M18 11.5L25 1.5l6 10z" fill={AMBER} stroke={INK} strokeWidth={1} />
          <path d="M21.5 6.5l5.5 2.5M19.8 9.4l7.5 1.7" {...line(GREEN, 1.3)} />
          <circle cx={25} cy={2} r={1.9} fill={GREEN} />
        </>
      );
    case 'santa':
      return (
        <>
          <path d="M11 11Q15 1 28 2.5Q38 4 42 12L37 11z" fill="#ef4444" />
          <rect x={8.5} y={8.5} width={31} height={4} rx={2} fill={WHITE} />
          <circle cx={42} cy={13} r={2.4} fill={WHITE} />
        </>
      );
    case 'gradcap':
      return (
        <>
          <rect
            x={15}
            y={7}
            width={18}
            height={5}
            rx={1}
            fill={INK}
            stroke={AMBER}
            strokeWidth={1.2}
          />
          <path
            d="M24 1L44 6.5 24 12 4 6.5z"
            fill={INK}
            stroke={AMBER}
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          <path d="M24 6.5L39 8.5v6" {...line('#fbbf24', 1.3)} />
          <rect x={37.8} y={14} width={2.4} height={3.5} rx={1} fill="#fbbf24" />
        </>
      );
    case 'magnifier': {
      const x = g.eyeX[1];
      return (
        <g className="bit-lens">
          <circle cx={x} cy={EYE_Y} r={4.6} fill={WHITE} />
          <circle cx={x + 0.8} cy={EYE_Y + 0.4} r={2.1} fill={PUPIL} />
          <circle
            cx={x}
            cy={EYE_Y}
            r={7}
            stroke={GREY}
            strokeWidth={2.2}
            fill={WHITE}
            fillOpacity={0.12}
          />
          <path
            d={`M${x + 5} ${EYE_Y + 5}l5.5 5.5`}
            stroke={GREY}
            strokeWidth={3}
            strokeLinecap="round"
          />
        </g>
      );
    }
  }
}

export interface BitProps {
  state?: BitState;
  accessory?: BitAccessory | BitAccessory[];
  /** Pixels. At 28 and below Bit uses the compact drawing. */
  size?: number;
  /** Plays the state's motion (app/globals.css, .bit-anim). Off under reduced motion. */
  animate?: boolean;
  /** Decorative by default; pass a label only when Bit carries meaning on its own. */
  label?: string;
  className?: string;
}

/** Bit, the DevOps Daily terminal mascot, as inline SVG. */
export function Bit({
  state = 'idle',
  accessory: extra,
  size = 48,
  animate = true,
  label,
  className,
}: BitProps) {
  const g = size <= BIT_COMPACT_MAX ? COMPACT : REGULAR;
  const extras = extra === undefined ? [] : Array.isArray(extra) ? extra : [extra];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      overflow="visible"
      data-bit={state}
      className={cn('bit shrink-0', animate && 'bit-anim', `bit-${state}`, className)}
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true, focusable: false })}
    >
      {state === 'wave' && (
        <g className="bit-arm">
          <path d="M39 28l4.5-13" stroke={AMBER} strokeWidth={7} strokeLinecap="round" />
          <path d="M39 28l4.5-13" stroke={INK} strokeWidth={3.4} strokeLinecap="round" />
          <circle cx={43.6} cy={13} r={3.4} fill={INK} stroke={AMBER} strokeWidth={1.8} />
        </g>
      )}
      <rect
        x={7}
        y={10}
        width={34}
        height={30}
        rx={8}
        fill={INK}
        stroke={AMBER}
        strokeWidth={g.outline}
      />
      <circle className="bit-led" cx={12.5} cy={15} r={g.led} fill={LED[state] ?? AMBER} />
      {face(state, g, !g.compact && !extras.some((a) => a === 'santa' || a === 'gradcap'))}
      {state === 'typing' && (
        <>
          <rect
            x={11}
            y={42}
            width={26}
            height={5}
            rx={1.5}
            fill={INK}
            stroke={AMBER}
            strokeWidth={1.4}
          />
          <g className="bit-keys" fill={GREY}>
            {[14, 19, 24, 29].map((x, i) => (
              <rect key={x} x={x} y={43.8} width={i === 3 ? 4 : 3} height={1.4} rx={0.5} />
            ))}
          </g>
        </>
      )}
      {extras.map((name) => (
        <g key={name}>{accessory(name, g)}</g>
      ))}
    </svg>
  );
}
