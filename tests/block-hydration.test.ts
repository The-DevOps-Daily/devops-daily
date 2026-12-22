import { describe, it, expect, vi, afterEach } from 'vitest';
import { hydrateBlocks, type HydrationNode } from '@/lib/block-hydration';

class FakeNode implements HydrationNode {
  attrs = new Map<string, string>();
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
  }
}

function fakeRoots() {
  const roots: Array<{ node: FakeNode; rendered: unknown[]; unmounted: boolean }> = [];
  const create = (node: FakeNode) => {
    const root = { node, rendered: [] as unknown[], unmounted: false };
    roots.push(root);
    return {
      render: (el: unknown) => root.rendered.push(el),
      unmount: () => {
        root.unmounted = true;
      },
    };
  };
  return { roots, create };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('hydrateBlocks', () => {
  it('survives the Strict Mode setup, cleanup, setup sequence', () => {
    vi.useFakeTimers();
    const nodes = [new FakeNode(), new FakeNode()];
    const { roots, create } = fakeRoots();
    const render = (n: FakeNode) => `chart-${nodes.indexOf(n)}`;

    const cleanup = hydrateBlocks(() => nodes, create, render);
    cleanup();
    // The second setup runs before the deferred unmount of the first.
    const cleanup2 = hydrateBlocks(() => nodes, create, render);
    vi.runAllTimers();

    expect(roots).toHaveLength(2);
    expect(roots.every((r) => !r.unmounted)).toBe(true);
    expect(nodes.every((n) => n.attrs.get('data-mounted') === 'true')).toBe(true);

    cleanup2();
    vi.runAllTimers();
    expect(roots.every((r) => r.unmounted)).toBe(true);
    expect(nodes.every((n) => !n.attrs.has('data-mounted'))).toBe(true);
  });

  it('mounts again after a real unmount instead of skipping the node', () => {
    vi.useFakeTimers();
    const node = new FakeNode();
    const { roots, create } = fakeRoots();
    hydrateBlocks(
      () => [node],
      create,
      () => 'x'
    )();
    vi.runAllTimers();
    hydrateBlocks(
      () => [node],
      create,
      () => 'y'
    );
    expect(roots).toHaveLength(2);
    expect(roots[1].rendered).toEqual(['y']);
    expect(roots[1].unmounted).toBe(false);
  });

  it('leaves nodes that another live wrapper owns, and skips invalid specs', () => {
    const owned = new FakeNode();
    const invalid = new FakeNode();
    const { roots, create } = fakeRoots();
    hydrateBlocks(
      () => [owned],
      create,
      () => 'a'
    );
    hydrateBlocks(
      () => [owned, invalid],
      create,
      (n) => (n === invalid ? null : 'b')
    );
    expect(roots).toHaveLength(1);
    expect(invalid.attrs.has('data-mounted')).toBe(false);
  });

  it('hands a node to a wrapper that is still mounted when its owner unmounts', () => {
    vi.useFakeTimers();
    const node = new FakeNode();
    const { roots, create } = fakeRoots();
    const first = hydrateBlocks(
      () => [node],
      create,
      () => 'first'
    );
    hydrateBlocks(
      () => [node],
      create,
      () => 'second'
    );
    expect(roots).toHaveLength(1);
    first();
    vi.runAllTimers();
    expect(roots).toHaveLength(2);
    expect(roots[0].unmounted).toBe(true);
    expect(roots[1].rendered).toEqual(['second']);
    expect(node.attrs.get('data-mounted')).toBe('true');
  });
});
