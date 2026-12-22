import { CVE_LIST_CLASS, CveRow } from '@/components/security/cve-row';
import type { CveListItem } from '@/lib/security/types';

/** Rows shown per list; the "All ..." link has the rest. */
const MAX_ROWS = 8;

interface SecurityListProps {
  id: string;
  title: string;
  /** "All ..." link to the full search. */
  more: { href: string; label: string };
  /** null: the list could not be read when the page was built. */
  items: CveListItem[] | null;
  /** CVEs with a static page in this build. */
  built: Set<string>;
  names: Record<string, string>;
  kevDate?: boolean;
  empty: string;
  /** Shown between the heading and the rows. */
  children?: React.ReactNode;
}

/** One /security list, from the build. */
export function SecurityList({
  id,
  title,
  more,
  items,
  built,
  names,
  kevDate,
  empty,
  children,
}: SecurityListProps) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-2xl font-bold">
          {title}
        </h2>
        <a href={more.href} className="shrink-0 text-sm text-primary hover:underline">
          {more.label}
        </a>
      </div>
      {children}
      {items?.length ? (
        <ul className={CVE_LIST_CLASS}>
          {items.slice(0, MAX_ROWS).map((item) => (
            <CveRow
              key={item.id}
              item={item}
              built={built.has(item.id)}
              names={names}
              kevDate={kevDate}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          {items
            ? empty
            : 'This list could not be loaded when the page was built. The search above has the live data.'}
        </p>
      )}
    </section>
  );
}
