import type { BarRow } from '../post-charts';
import type { DatasetSnapshot } from './snapshot';
import type { DatasetCell, DatasetDefinition, DatasetTable } from './types';

interface ConfigSummary {
  config: string;
  n: number;
  dir: string;
  base_mbps: number | null;
  churn_mbps: number | null;
  churn_mbps_range: string | null;
  after_mbps: number | null;
  churn_conn_secs_med: number | null;
  churn_clamped_pct: number | null;
  reclaim_eff_pct: number | null;
  vmp_flow_pressure_windows: number | null;
  sock_throttled: number | null;
  TCPMemoryPressures: number | null;
  oom_kill: number | null;
}

interface RunSummary {
  run: string;
  config: string;
  rep: number;
  base_mbps: number | null;
  churn_mbps: number | null;
  after_mbps: number | null;
  churn_clamped_pct: number | null;
  reclaim_eff_pct: number | null;
  sock_throttled: number | null;
  high_events: number | null;
  max_events: number | null;
  min_rtt_us: number | null;
}

interface BatchSummary {
  code: string;
  kernel: string;
  configs: ConfigSummary[];
  runs: RunSummary[];
}

// The batches, in the order the page shows them.
const BATCHES = [
  { id: 'linux-6.8', label: 'Linux 6.8', dir: 'results/linux-6.8' },
  { id: 'linux-7.0', label: 'Linux 7.0', dir: 'results/linux-7.0' },
  { id: 'linux-7.0-k3s', label: 'Linux 7.0, k3s pod', dir: 'results/linux-7.0-k8s' },
] as const;

// What runs next to the flow in each config (scripts/lib/run_one.py MAIN).
// "thrash" is 400 MiB anonymous memory plus 256 MiB of hot mapped file in a
// 512 MiB memory.high cgroup.
const WORKLOADS: Record<string, string> = {
  'fetch-nochurn': 'nothing',
  'fetch-write': 'page-cache writes',
  'fetch-read': 'page-cache reads',
  'fetch-thrash': 'thrash',
  'fetch-thrash-max': 'thrash, memory.max instead of memory.high',
  'fetch-thrash-sibling': 'thrash in a sibling cgroup',
  'fetch-thrash-root': 'thrash, flow in the root cgroup',
  'fetch-thrash-high2g': 'thrash, memory.high 2 GiB',
  'fetch-thrash-reserve': 'thrash, SO_RESERVE_MEM 4 MiB',
  'fetch-thrash-rmem': 'thrash, tcp_rmem 1M/4M/16M',
  'fetch-write-nolimit': 'writes, no limits, host page cache full',
  'fetch-write-nolimit-root': 'writes, no limits, flow in the root cgroup',
  'serve-thrash': 'thrash, lab end sends',
  'serve-thrash-root': 'thrash, sender in the root cgroup',
  'long-thrash': 'thrash, one long connection',
  'k8s-same': 'pod: flow and thrash in one container, limit 512Mi',
  'k8s-split': 'pod: thrash in a second container',
};

/** `## name` sections of a 00-host.txt file. */
function hostSections(text: string): Record<string, string> {
  const sections: Record<string, string> = {};
  let current = '';
  for (const line of text.split('\n')) {
    const heading = line.match(/^## (.+)$/);
    if (heading) {
      current = heading[1].trim();
      sections[current] = '';
    } else if (current) {
      sections[current] += `${line}\n`;
    }
  }
  return sections;
}

function host(snapshot: DatasetSnapshot, dir: string) {
  const s = hostSections(snapshot.text(`${dir}/00-host.txt`));
  const memLine = s.memory.split('\n').find((line) => line.startsWith('Mem:')) ?? '';
  const swapLine = s.memory.split('\n').find((line) => line.startsWith('Swap:')) ?? '';
  const rtt = s['rtt to peer'].match(/= [\d.]+\/([\d.]+)\//);
  return {
    date: s.date.trim().slice(0, 10),
    os: s.os.trim(),
    kernel: s.kernel.trim(),
    cpus: Number(s.cpu.trim().split('\n')[0]),
    memMiB: Number(memLine.split(/\s+/)[1]),
    swapMiB: Number(swapLine.split(/\s+/)[1]),
    mglru: s.lru_gen.trim() !== '0x0000',
    rttMs: rtt ? Number(rtt[1]) : null,
    tools: s.versions
      .trim()
      .split('\n')
      .filter((line) => /^(Python|bpftrace) /.test(line))
      .join(', '),
  };
}

function range(text: string | null): [number | null, number | null] {
  const match = text?.match(/^([\d.]+) to ([\d.]+)$/);
  return match ? [Number(match[1]), Number(match[2])] : [null, null];
}

const pct = (value: number | null) => (value === null ? 'n/a' : `${value}%`);

export const memcgTcpThrottle: DatasetDefinition = {
  slug: 'memcg-tcp-throttle',
  title: 'Memory Cgroup TCP Throttling: Throughput Under Reclaim on Linux 6.8 and 7.0',
  description:
    'Measured TCP throughput of a flow inside a cgroup v2 memory cgroup while a workload next to it forces reclaim, on Linux 6.8, Linux 7.0 and in a k3s pod, across configs that change the workload, the limit and the cgroup layout. With the share of samples where the receive window was clamped to 4 x MSS, reclaim efficiency and the sock_throttled counter.',
  keywords: [
    'cgroup v2',
    'memory cgroup',
    'TCP throttling',
    'sock_throttled',
    'memory.high',
    'vmpressure',
    'rcv_ssthresh',
    'Kubernetes memory limit',
    'Linux 7.0',
    'Linux 6.8',
  ],
  coverCategory: 'linux',
  coverArt: 'linux-terminal-blueprint',
  datePublished: '2026-12-10',
  post: {
    title:
      "Linux Quietly Throttles TCP in a Memory Cgroup That Can't Reclaim: Reproduced on 6.8 and 7.0",
    path: '/posts/memory-cgroup-tcp-throttle-measured',
  },
  build(snapshot) {
    const batches = BATCHES.map((batch) => ({
      ...batch,
      summary: snapshot.json<BatchSummary>(`${batch.dir}/runs/summary.json`),
      host: host(snapshot, batch.dir),
    }));
    const k3s = snapshot.json<{ kubernetes: string }>(
      'results/linux-7.0-k8s/runs/k8s-same-r1/meta.json'
    ).kubernetes;

    const configRows: DatasetTable['rows'] = [];
    for (const batch of batches) {
      for (const c of batch.summary.configs) {
        const [low, high] = range(c.churn_mbps_range);
        configRows.push({
          environment: batch.id,
          kernel: batch.summary.kernel,
          config: c.config,
          workload: WORKLOADS[c.config] ?? null,
          direction: c.dir === 'send' ? 'lab sends' : 'lab receives',
          runs: c.n,
          before_mbps: c.base_mbps,
          during_mbps: c.churn_mbps,
          during_mbps_min: low,
          during_mbps_max: high,
          after_mbps: c.after_mbps,
          clamped_pct: c.churn_clamped_pct,
          fetch_secs_during: c.churn_conn_secs_med,
          reclaim_efficiency_pct: c.reclaim_eff_pct,
          pressure_windows: c.vmp_flow_pressure_windows,
          sock_throttled: c.sock_throttled,
          tcp_memory_pressures: c.TCPMemoryPressures,
          oom_kills: c.oom_kill,
        });
      }
    }

    const configs: DatasetTable = {
      id: 'configs',
      title: 'Per configuration (median of runs)',
      description:
        'MB/s of the flow before the workload, during it (20 s to 45 s, with the range of the per-run values) and after it. clamped_pct is the share of 100 ms TCP_INFO samples during the workload with rcv_ssthresh <= 4 x advmss. sock_throttled is the memory.events counter (Linux 6.19 and later; empty on 6.8 and when the flow is in the root cgroup).',
      columns: [
        { key: 'environment', label: 'Environment' },
        { key: 'config', label: 'Config' },
        { key: 'workload', label: 'Workload next to the flow', wrap: true },
        { key: 'direction', label: 'Direction' },
        { key: 'runs', label: 'Runs', numeric: true },
        { key: 'before_mbps', label: 'Before MB/s', numeric: true },
        { key: 'during_mbps', label: 'During MB/s', numeric: true },
        { key: 'during_mbps_min', label: 'During min', numeric: true },
        { key: 'during_mbps_max', label: 'During max', numeric: true },
        { key: 'after_mbps', label: 'After MB/s', numeric: true },
        { key: 'clamped_pct', label: 'Clamped %', numeric: true },
        { key: 'fetch_secs_during', label: 'Fetch s during', numeric: true },
        { key: 'reclaim_efficiency_pct', label: 'Reclaim efficiency %', numeric: true },
        { key: 'pressure_windows', label: 'Pressure windows', numeric: true },
        { key: 'sock_throttled', label: 'sock_throttled', numeric: true },
        { key: 'tcp_memory_pressures', label: 'TCPMemoryPressures', numeric: true },
        { key: 'oom_kills', label: 'OOM kills', numeric: true },
        { key: 'kernel', label: 'Kernel' },
      ],
      rows: configRows,
    };

    const runs: DatasetTable = {
      id: 'runs',
      title: 'Per run',
      description:
        'Every run of the main matrix. high_events and max_events are the memory.events counters of the flow cgroup.',
      columns: [
        { key: 'environment', label: 'Environment' },
        { key: 'run', label: 'Run' },
        { key: 'config', label: 'Config' },
        { key: 'rep', label: 'Rep', numeric: true },
        { key: 'before_mbps', label: 'Before MB/s', numeric: true },
        { key: 'during_mbps', label: 'During MB/s', numeric: true },
        { key: 'after_mbps', label: 'After MB/s', numeric: true },
        { key: 'clamped_pct', label: 'Clamped %', numeric: true },
        { key: 'reclaim_efficiency_pct', label: 'Reclaim efficiency %', numeric: true },
        { key: 'sock_throttled', label: 'sock_throttled', numeric: true },
        { key: 'high_events', label: 'high events', numeric: true },
        { key: 'max_events', label: 'max events', numeric: true },
        { key: 'min_rtt_ms', label: 'Min RTT ms', numeric: true },
      ],
      rows: batches.flatMap((batch) =>
        batch.summary.runs.map((r) => ({
          environment: batch.id,
          run: r.run,
          config: r.config,
          rep: r.rep,
          before_mbps: r.base_mbps,
          during_mbps: r.churn_mbps,
          after_mbps: r.after_mbps,
          clamped_pct: r.churn_clamped_pct,
          reclaim_efficiency_pct: r.reclaim_eff_pct,
          sock_throttled: r.sock_throttled,
          high_events: r.high_events,
          max_events: r.max_events,
          min_rtt_ms: r.min_rtt_us === null ? null : Number((r.min_rtt_us / 1000).toFixed(2)),
        }))
      ),
    };

    const row = (environment: string, config: string) =>
      configRows.find((r) => r.environment === environment && r.config === config) as
        Record<string, DatasetCell> | undefined;
    const num = (value: DatasetCell | undefined) => (typeof value === 'number' ? value : null);

    const chart = (environments: string[], title: string) => ({
      tableId: 'configs',
      spec: {
        type: 'bar' as const,
        title,
        unit: ' MB/s',
        tickLabel: 'before',
        rows: configRows
          .filter((r) => environments.includes(String(r.environment)) && r.during_mbps !== null)
          .map((r): BarRow => ({
            label: String(r.config),
            value: r.during_mbps as number,
            ...(r.before_mbps !== null ? { tick: r.before_mbps as number } : {}),
            series: (r.clamped_pct as number) >= 50 ? 'clamped' : 'not clamped',
          })),
        series: [
          { name: 'clamped', samples: [0], color: '#f472b6' },
          { name: 'not clamped', samples: [0], color: '#10b981' },
        ],
        caption:
          'Bars: median MB/s during the workload. Tick: median before it. "Clamped": the receive window sat at 4 x MSS in at least half of the samples.',
      },
    });

    const thrash68 = row('linux-6.8', 'fetch-thrash');
    const thrash70 = row('linux-7.0', 'fetch-thrash');
    const write68 = row('linux-6.8', 'fetch-write');
    const write70 = row('linux-7.0', 'fetch-write');
    const reserve70 = row('linux-7.0', 'fetch-thrash-reserve');
    const k8sSame = row('linux-7.0-k3s', 'k8s-same');
    const k8sSplit = row('linux-7.0-k3s', 'k8s-split');
    const notClamped = (env: string, configsToCheck: string[]) =>
      configsToCheck.every((c) => num(row(env, c)?.clamped_pct) === 0);
    const maxMemoryPressures = Math.max(...configRows.map((r) => num(r.tcp_memory_pressures) ?? 0));

    const h68 = batches[0].host;
    const h70 = batches[1].host;
    const k3sHost = batches[2].host;

    return {
      measuredOn: h70.date,
      variablesMeasured: [
        'TCP throughput (MB/s) before, during and after a memory workload',
        'share of samples with the receive window clamped to 4 x MSS',
        'reclaim efficiency',
        'vmpressure windows at medium pressure or above',
        'memory.events sock_throttled',
        'TcpExtTCPMemoryPressures',
      ],
      environment: [
        {
          label: 'Hosts',
          value: `DigitalOcean droplets, ${h70.cpus} vCPU and ${(h70.memMiB / 1024).toFixed(1)} GiB usable RAM each, swap ${h70.swapMiB === 0 ? 'off' : `${h70.swapMiB} MiB`}, MGLRU ${h70.mglru ? 'on' : 'off'}`,
        },
        { label: 'Linux 6.8 host', value: `${h68.os}, kernel ${h68.kernel}` },
        { label: 'Linux 7.0 host', value: `${h70.os}, kernel ${h70.kernel}` },
        { label: 'k3s host', value: `${k3sHost.os}, kernel ${k3sHost.kernel}, Kubernetes ${k3s}` },
        {
          label: 'Path to the peer',
          value: `20 ms netem delay on the peer, measured RTT ${h68.rttMs} ms (6.8) and ${h70.rttMs} ms (7.0)`,
        },
        { label: 'Tools', value: `6.8: ${h68.tools}; 7.0: ${h70.tools}` },
        {
          label: 'Code stamp',
          value: batches
            .map((b) => b.summary.code)
            .filter((c, i, all) => all.indexOf(c) === i)
            .join(', '),
        },
      ],
      method: [
        'A Python client in a cgroup v2 memory cgroup fetched one 4 MiB object per connection from a peer droplet for 60 seconds. A workload in the same cgroup (or a sibling cgroup, or with the flow in the root cgroup, depending on the config) ran from 15 s to 45 s; "during" is 20 s to 45 s.',
        'The default workload, "thrash", is 400 MiB of anonymous memory plus 256 MiB of hot mapped file pages in a cgroup with memory.high at 512 MiB. Other configs use page-cache writes or reads, memory.max, a 2 GiB limit, SO_RESERVE_MEM, larger tcp_rmem, or no limit at all.',
        'Every 100 ms the flow read its own TCP_INFO, and the harness sampled the cgroup files, /proc/vmstat, /proc/meminfo and TcpExt; ss -tmi ran every second.',
        "detect/vmpressure.bt reconstructed the kernel's vmpressure() decisions: scanned and reclaimed pages per 512-page window per cgroup, counting windows at medium pressure or above, the ones that set socket pressure.",
        'Each config ran 3 times, interleaved, on each kernel; the k3s pod configs ran 3 times on a separate 7.0 host. scripts/30-summarize.py refuses a batch with an incomplete run, a non-zero exit, a socket error on the lab end, an empty trace or mixed code stamps.',
      ],
      findings: [
        thrash68 && thrash70
          ? `Next to the thrash workload, the flow fell from ${thrash68.before_mbps} to ${thrash68.during_mbps} MB/s on Linux 6.8 and from ${thrash70.before_mbps} to ${thrash70.during_mbps} MB/s on Linux 7.0, clamped in ${pct(num(thrash68.clamped_pct))} and ${pct(num(thrash70.clamped_pct))} of samples.`
          : '',
        write68 && write70
          ? `Page-cache writes alone clamped the flow on 7.0 (${pct(num(write70.clamped_pct))} of samples, ${write70.during_mbps} MB/s during) but not on 6.8 (${pct(num(write68.clamped_pct))}, ${write68.during_mbps} MB/s).`
          : '',
        notClamped('linux-7.0', ['fetch-thrash-sibling', 'fetch-thrash-root']) &&
        notClamped('linux-6.8', ['fetch-thrash-sibling', 'fetch-thrash-root'])
          ? 'The same workload in a sibling cgroup, or with the flow in the root cgroup, never clamped the flow on either kernel.'
          : '',
        reserve70
          ? `SO_RESERVE_MEM kept the flow at ${reserve70.during_mbps} MB/s on 7.0 while sock_throttled still rose to ${reserve70.sock_throttled}: the counter counts back-off decisions, not slowdowns.`
          : '',
        k8sSame && k8sSplit
          ? `In a k3s pod, flow and workload in one container gave ${k8sSame.during_mbps} MB/s (${pct(num(k8sSame.clamped_pct))} clamped); with the workload in a second container, ${k8sSplit.during_mbps} MB/s (${pct(num(k8sSplit.clamped_pct))}).`
          : '',
        maxMemoryPressures === 0
          ? 'TcpExtTCPMemoryPressures stayed at 0 in every configuration.'
          : '',
      ].filter(Boolean),
      limits: [
        'Two small hosts and two Ubuntu kernels, no swap, MGLRU on. No classic LRU in the main matrix, no swap or zswap, no kernel after 7.0.',
        'A Python fetcher and server stand in for a real web server, and the thrash workload is synthetic.',
        'Three runs per config: the during ranges show how much single runs moved, and some write configs varied a lot between runs.',
        "The vmpressure window counts are a reconstruction from vmpressure()'s arguments, not the kernel's own state.",
      ],
      tables: [configs, runs],
      charts: [
        chart(['linux-6.8'], 'Linux 6.8: flow throughput during the workload'),
        chart(
          ['linux-7.0', 'linux-7.0-k3s'],
          'Linux 7.0 (k8s-* rows: k3s pod): flow throughput during the workload'
        ),
      ],
    };
  },
};
