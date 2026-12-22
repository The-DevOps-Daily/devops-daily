/**
 * Mounts React roots into the placeholder divs the markdown renderer emits.
 * Roots live in a registry keyed by node, not in a DOM flag, so an effect that
 * runs again before the previous cleanup's deferred unmount (React Strict
 * Mode, a remount) keeps the existing root instead of skipping the node and
 * then losing it to that unmount.
 */
export interface HydrationRoot {
  render(element: unknown): void;
  unmount(): void;
}

export interface HydrationNode {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  /** False once the node has left the document (DOM nodes have it). */
  readonly isConnected?: boolean;
}

interface Entry {
  root: HydrationRoot;
  /** Set while an unmount is scheduled. */
  timer?: ReturnType<typeof setTimeout>;
}

const registry = new WeakMap<HydrationNode, Entry>();
/** Scans of the wrappers that are still mounted. */
const liveScans = new Set<() => void>();

export function hydrateBlocks<N extends HydrationNode>(
  query: () => Iterable<N>,
  create: (node: N) => HydrationRoot,
  element: (node: N) => unknown | null
): () => void {
  const owned = new Set<N>();
  const scan = () => {
    for (const node of query()) {
      const entry = registry.get(node);
      if (entry) {
        // Live and owned by another wrapper: leave it alone.
        if (entry.timer === undefined) continue;
        clearTimeout(entry.timer);
        entry.timer = undefined;
      } else {
        const el = element(node);
        if (el === null || el === undefined) continue;
        const root = create(node);
        root.render(el);
        registry.set(node, { root });
        node.setAttribute('data-mounted', 'true');
      }
      owned.add(node);
    }
  };
  liveScans.add(scan);
  scan();
  return () => {
    liveScans.delete(scan);
    for (const node of owned) {
      const entry = registry.get(node);
      if (!entry || entry.timer !== undefined) continue;
      // Deferred so React is not unmounting a root during its own render pass.
      entry.timer = setTimeout(() => {
        entry.root.unmount();
        registry.delete(node);
        node.removeAttribute('data-mounted');
        // A node still on the page may belong to a wrapper that is still
        // mounted (it skipped the node while this one owned it).
        if (node.isConnected !== false) liveScans.forEach((s) => s());
      }, 0);
    }
  };
}
