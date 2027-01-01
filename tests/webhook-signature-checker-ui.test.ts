// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WebhookSignatureChecker } from '@/components/tools/webhook-signature-checker';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(WebhookSignatureChecker)));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** Let the async Web Crypto work and the effects that wait on it finish. */
async function settle() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(el);
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(
    new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })
  );
}

async function loadExample(id: string) {
  const select = container.querySelector<HTMLSelectElement>('#wsc-example')!;
  await act(async () => setValue(select, id));
  await settle();
}

describe('webhook signature checker UI', () => {
  it.each([
    ['standard-now', 'Valid signature'],
    ['svix-docs', 'Valid signature, timestamp window not checked'],
    ['rotation', 'Valid signature'],
    ['stripe', 'Valid signature'],
    ['github-docs', 'Valid signature'],
    ['reserialized', 'Failed: signature'],
    ['replay', 'Failed: timestamp'],
  ])('example %s shows %s', async (id, verdict) => {
    await loadExample(id);
    expect(container.textContent).toContain(verdict);
  });

  it('shows the re-serialization hint for a changed body', async () => {
    await loadExample('reserialized');
    expect(container.textContent).toContain('compact JSON');
  });

  it('renders pasted input as text, never as HTML', async () => {
    await loadExample('standard-now');
    const body = container.querySelector<HTMLTextAreaElement>('#wsc-body')!;
    const payload = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
    await act(async () => setValue(body, payload));
    await settle();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain(payload);
    expect((window as { __xss?: number }).__xss).toBeUndefined();
  });

  it('generates headers that verify', async () => {
    const tab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('generate')
    )!;
    await act(async () => tab.click());
    await settle();
    const verify = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'verify these'
    )!;
    expect(container.textContent).toContain('webhook-signature: v1,');
    await act(async () => verify.click());
    await settle();
    expect(container.textContent).toContain('Valid signature');
  });
});
