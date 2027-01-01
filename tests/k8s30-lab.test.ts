// @vitest-environment jsdom

import fs from 'fs';
import path from 'path';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { K8sScenarioLab } from '@/components/games/k8s30/k8s-scenario-lab';
import { SIM_KEY } from '@/lib/learning-path-progress';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    createElement('a', { href, ...rest }, children),
}));

const day1 = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'content/k8s-fix-the-cluster/day01.json'), 'utf8')
);

let container: HTMLDivElement;
let root: Root;

async function render(element: ReactElement) {
  await act(async () => root.render(element));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const input = () =>
  container.querySelector('input[aria-label="Terminal command"]') as HTMLInputElement;

async function run(cmd: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(input(), cmd);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    input().form?.requestSubmit();
  });
}

beforeEach(() => {
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Kubernetes 30 scenario lab', () => {
  it('says when a day opens, without loading it early', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-18T12:00:00Z'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await render(createElement(K8sScenarioLab, { day: 5 }));
    expect(container.textContent).toContain('Day 5 opens on Fri 22 Jan at 00:00 UTC.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('plays an open day: brief, hints, the fix, the result saved', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-20T12:00:00Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => day1 }))
    );
    await render(createElement(K8sScenarioLab, { day: 1 }));
    expect(container.querySelector('h2')?.textContent).toBe(day1.title);
    expect(container.textContent).toContain(day1.brief);

    const hint = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Hint')
    )!;
    await act(async () => hint.click());
    expect(container.querySelector('ul[aria-label="Hints"]')?.textContent).toContain(
      'kubectl get pods'
    );

    await run(day1.trap.command);
    expect(container.textContent).toContain('That did not fix it.');
    await run(day1.fix[0]);
    expect(container.textContent).toContain('Day 1 fixed');
    expect(container.textContent).toContain(day1.explanation.why);
    // Day 2 is open on 20 Jan: the card links to it.
    expect(
      container.querySelector('a[href="/games/kubernetes-terminal-simulator?scenario=day02"]')
    ).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(SIM_KEY) ?? '[]')).toContain('k8s30-day01');
  });
});
