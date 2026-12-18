import type { DatasetCell, DatasetTable } from '@/lib/datasets/types';

function formatCell(value: DatasetCell | undefined): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'number') return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return value;
}

export function DatasetTableView({ table, csvPath }: { table: DatasetTable; csvPath: string }) {
  return (
    <section aria-labelledby={`table-${table.id}`} className="scroll-mt-24" id={table.id}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`table-${table.id}`} className="text-lg font-semibold">
          {table.title}
        </h3>
        <a
          href={csvPath}
          download
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {table.id}.csv
        </a>
      </div>
      <p className="mb-3 text-sm text-muted-foreground">{table.description}</p>
      <div
        className="overflow-x-auto rounded-lg border border-border"
        role="region"
        aria-labelledby={`table-${table.id}`}
        tabIndex={0}
      >
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{table.title}</caption>
          <thead className="bg-muted/50">
            <tr>
              {table.columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`whitespace-nowrap border-b border-border px-3 py-2 font-semibold ${
                    column.numeric ? 'text-right' : 'text-left'
                  }`}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="border-b border-border/60 last:border-0 even:bg-muted/20">
                {table.columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-3 py-1.5 ${
                      column.numeric
                        ? 'whitespace-nowrap text-right tabular-nums'
                        : column.wrap
                          ? 'min-w-[14rem] text-left'
                          : 'whitespace-nowrap text-left'
                    }`}
                  >
                    {formatCell(row[column.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
