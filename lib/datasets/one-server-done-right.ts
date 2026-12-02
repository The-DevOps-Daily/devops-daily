import { median } from '../post-charts';
import type { DatasetDefinition, DatasetTable } from './types';

const SUMMARY = 'results/summary.json';
const SEED = 'results/seed-onebox-1gb.txt';

interface Provision {
  name: string;
  size: string;
  image: string;
  region: string;
  server_rev: string;
  started_at: string;
  s_to_active: number;
  s_to_first_https: number;
  s_to_ready: number;
}

interface Idle {
  name: string;
  mem_total_mb: number;
  mem_used_mb: number;
  mem_available_mb: number;
  swap_total_mb: number;
  swap_used_mb: number;
  service_mb: Record<string, number>;
  versions: Record<string, string>;
}

interface Load {
  name: string;
  size: string;
  swap: string;
  rate: number;
  req_per_s: number;
  ok_req_per_s: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
  max_ms: number;
  failed_pct: number;
  dropped_iterations: number;
  min_available_mb: number;
  max_swap_used_mb: number;
  oom_kills: number;
  cpu_busy_pct: number;
}

interface Spike {
  name: string;
  size: string;
  label: string;
  swap: string;
  spike_mb: number;
  spike_exit: number;
  job_seconds: number | null;
  oom_kills_whole_run: number;
  p95_before_ms: number;
  p95_during_ms: number;
  p95_after_ms: number;
  errors_during: number;
  requests_during: number;
  window_min_available_mb: number;
  window_max_swap_used_mb: number;
}

interface Reboot {
  name: string;
  runs: number;
  s_reboot_to_serving: number[];
  all_back: boolean;
}

interface KillUnit {
  ms_to_healthy: string[];
  state_after_30s?: string;
  state_after_60s?: string;
}

interface Summary {
  provision: Provision[];
  idle: Idle[];
  checks: { name: string; passed: number; total: number }[];
  load: Load[];
  spike: Spike[];
  reboot: Reboot[];
  kill: { name: string; units: Record<string, KillUnit> }[];
  backup: { name: string; s_backup: number; db_bytes: number; uploads_bytes: number }[];
  restore: {
    name: string;
    s_new_server_ready: number;
    s_restore_and_checks: number;
    s_total_zero_to_restored: number;
    passed: boolean;
  }[];
  uptime: {
    name: string;
    s_app_stopped_to_down: number;
    s_app_started_to_up: number;
    poll_interval_s: number;
  }[];
  server_revs: string[];
}

const MIB = 1024 * 1024;
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

/** `s-1vcpu-512mb-10gb` -> `512 MiB` */
function memoryLabel(size: string): string {
  const match = size.match(/-(\d+)(gb|mb)/);
  return match ? `${match[1]} ${match[2] === 'gb' ? 'GiB' : 'MiB'}` : size;
}

export const oneServerDoneRight: DatasetDefinition = {
  slug: 'one-server-done-right',
  title: 'One-Droplet App Benchmarks: Load, Memory Spikes, Reboots, Crashes and Restore',
  description:
    'Measured results for a Node.js and Postgres app on a single $6 (1 GiB) and $4 (512 MiB) DigitalOcean droplet: step load from 25 to 400 req/s with and without swap, a memory spike under load, five reboots, kill -9 on each service, backup, restore onto a new droplet and uptime-check detection time.',
  keywords: [
    'VPS benchmark',
    'DigitalOcean droplet',
    'Node.js',
    'PostgreSQL',
    'Caddy',
    'swap',
    'OOM killer',
    'systemd Restart',
    'restic backup',
    'k6 load test',
  ],
  coverCategory: 'linux',
  datePublished: '2026-12-09',
  post: {
    title: 'Your App on One $6 Droplet, Done Properly (2027 Edition)',
    path: '/posts/one-server-done-right-2027',
  },
  build(snapshot) {
    const s = snapshot.json<Summary>(SUMMARY);
    const seed = Object.fromEntries(
      snapshot
        .text(SEED)
        .split('\n')
        .flatMap((line) => line.trim().split(/\s+/))
        .map((pair) => pair.split('='))
        .filter((pair) => pair.length === 2)
    );
    const list = (values: Array<string | number>) =>
      values.length > 1
        ? `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`
        : String(values[0]);
    const sizeOf = new Map(s.provision.map((p) => [p.name, p.size]));
    const droplet = (name: string) => sizeOf.get(name) ?? name;
    const main = s.provision.filter((p) => p.name !== 'onebox-restore');
    const versions = s.idle[0].versions;

    const stepLoad: DatasetTable = {
      id: 'step-load',
      title: 'Step load',
      description:
        'k6 from a second droplet in the same region, one rate at a time. Latency is over all requests the run sent; ok_rps counts successful responses only.',
      columns: [
        { key: 'droplet_size', label: 'Droplet' },
        { key: 'swap', label: 'Swap' },
        { key: 'target_rps', label: 'Target req/s', numeric: true },
        { key: 'sent_rps', label: 'Sent req/s', numeric: true },
        { key: 'ok_rps', label: 'OK req/s', numeric: true },
        { key: 'p50_ms', label: 'p50 ms', numeric: true },
        { key: 'p95_ms', label: 'p95 ms', numeric: true },
        { key: 'p99_ms', label: 'p99 ms', numeric: true },
        { key: 'failed_pct', label: 'Failed %', numeric: true },
        { key: 'not_started', label: 'Not started', numeric: true },
        { key: 'min_mem_available_mb', label: 'Min MemAvailable MB', numeric: true },
        { key: 'max_swap_used_mb', label: 'Max swap MB', numeric: true },
        { key: 'oom_kills', label: 'OOM kills', numeric: true },
        { key: 'cpu_busy_pct', label: 'CPU %', numeric: true },
      ],
      rows: s.load.map((l) => ({
        droplet_size: l.size,
        swap: l.swap,
        target_rps: l.rate,
        sent_rps: l.req_per_s,
        ok_rps: l.ok_req_per_s,
        p50_ms: l.p50_ms,
        p95_ms: l.p95_ms,
        p99_ms: l.p99_ms,
        failed_pct: l.failed_pct,
        not_started: l.dropped_iterations,
        min_mem_available_mb: l.min_available_mb,
        max_swap_used_mb: l.max_swap_used_mb,
        oom_kills: l.oom_kills,
        cpu_busy_pct: l.cpu_busy_pct,
      })),
    };

    const spike: DatasetTable = {
      id: 'memory-spike',
      title: 'Memory spike under steady load',
      description:
        'A job that allocates spike_mb while k6 keeps a steady load on the app. Two runs per droplet and swap setting. An exit code of 137 means the OOM killer stopped the job.',
      columns: [
        { key: 'droplet_size', label: 'Droplet' },
        { key: 'swap', label: 'Swap' },
        { key: 'run', label: 'Run' },
        { key: 'spike_mb', label: 'Job MB', numeric: true },
        { key: 'job_exit', label: 'Job exit', numeric: true },
        { key: 'job_seconds', label: 'Job s', numeric: true },
        { key: 'oom_kills', label: 'OOM kills', numeric: true },
        { key: 'p95_before_ms', label: 'p95 before ms', numeric: true },
        { key: 'p95_during_ms', label: 'p95 during ms', numeric: true },
        { key: 'p95_after_ms', label: 'p95 after ms', numeric: true },
        { key: 'errors_during', label: 'Errors during', numeric: true },
        { key: 'requests_during', label: 'Requests during', numeric: true },
        { key: 'min_mem_available_mb', label: 'Min MemAvailable MB', numeric: true },
        { key: 'max_swap_used_mb', label: 'Max swap MB', numeric: true },
      ],
      rows: s.spike.map((x) => ({
        droplet_size: x.size,
        swap: x.swap,
        run: Number(x.label.split('-').pop()),
        spike_mb: x.spike_mb,
        job_exit: x.spike_exit,
        job_seconds: x.job_seconds,
        oom_kills: x.oom_kills_whole_run,
        p95_before_ms: x.p95_before_ms,
        p95_during_ms: x.p95_during_ms,
        p95_after_ms: x.p95_after_ms,
        errors_during: x.errors_during,
        requests_during: x.requests_during,
        min_mem_available_mb: x.window_min_available_mb,
        max_swap_used_mb: x.window_max_swap_used_mb,
      })),
    };

    const recoveryRows: DatasetTable['rows'] = [];
    for (const r of s.reboot) {
      const times = r.s_reboot_to_serving;
      recoveryRows.push({
        droplet_size: droplet(r.name),
        test: 'reboot, until HTTPS returns 200',
        runs: r.runs,
        min_s: round(Math.min(...times), 1),
        median_s: round(median(times), 1),
        max_s: round(Math.max(...times), 1),
        result: r.all_back ? 'came back every time' : 'did not always come back',
      });
    }
    for (const k of s.kill) {
      for (const [unit, data] of Object.entries(k.units)) {
        const times = data.ms_to_healthy.map(Number).filter(Number.isFinite);
        const state = data.state_after_30s ?? data.state_after_60s;
        recoveryRows.push({
          droplet_size: droplet(k.name),
          test: `kill -9 ${unit}`,
          runs: data.ms_to_healthy.length,
          min_s: times.length ? round(Math.min(...times) / 1000, 1) : null,
          median_s: times.length ? round(median(times) / 1000, 1) : null,
          max_s: times.length ? round(Math.max(...times) / 1000, 1) : null,
          result: times.length
            ? 'healthy again'
            : `stayed down (state ${state ?? 'unknown'} after ${data.state_after_30s ? 30 : 60} s)`,
        });
      }
    }
    const recovery: DatasetTable = {
      id: 'recovery',
      title: 'Reboots and kill -9',
      description:
        'Seconds until the service was healthy again. Our units and drop-ins use Restart=on-failure; the "packaged unit" rows ran once with the drop-in removed.',
      columns: [
        { key: 'droplet_size', label: 'Droplet' },
        { key: 'test', label: 'Test', wrap: true },
        { key: 'runs', label: 'Runs', numeric: true },
        { key: 'min_s', label: 'Min s', numeric: true },
        { key: 'median_s', label: 'Median s', numeric: true },
        { key: 'max_s', label: 'Max s', numeric: true },
        { key: 'result', label: 'Result', wrap: true },
      ],
      rows: recoveryRows,
    };

    const provisioning: DatasetTable = {
      id: 'provisioning',
      title: 'Create to serving',
      description:
        'Seconds from the create API call, for a fresh droplet running deploy/cloud-init.yaml, including its first-boot reboot. The restore row is the new droplet built for the restore test.',
      columns: [
        { key: 'droplet', label: 'Droplet' },
        { key: 'droplet_size', label: 'Size' },
        { key: 's_to_active', label: 'To active s', numeric: true },
        { key: 's_to_first_https', label: 'To first HTTPS s', numeric: true },
        { key: 's_to_ready', label: 'To ready s', numeric: true },
      ],
      rows: s.provision.map((p) => ({
        droplet: p.name === 'onebox-restore' ? 'restore target' : 'test droplet',
        droplet_size: p.size,
        s_to_active: round(p.s_to_active),
        s_to_first_https: round(p.s_to_first_https),
        s_to_ready: round(p.s_to_ready),
      })),
    };

    const idle: DatasetTable = {
      id: 'idle-memory',
      title: 'Memory at idle',
      description:
        'After setup and seeding, before any load. Per-service figures are the systemd unit memory (MB), page cache included.',
      columns: [
        { key: 'droplet_size', label: 'Droplet' },
        { key: 'mem_total_mb', label: 'Total MB', numeric: true },
        { key: 'mem_used_mb', label: 'Used MB', numeric: true },
        { key: 'mem_available_mb', label: 'Available MB', numeric: true },
        { key: 'swap_total_mb', label: 'Swap MB', numeric: true },
        { key: 'swap_used_mb', label: 'Swap used MB', numeric: true },
        { key: 'app_mb', label: 'App MB', numeric: true },
        { key: 'postgres_mb', label: 'Postgres MB', numeric: true },
        { key: 'caddy_mb', label: 'Caddy MB', numeric: true },
      ],
      rows: s.idle.map((i) => ({
        droplet_size: droplet(i.name),
        mem_total_mb: i.mem_total_mb,
        mem_used_mb: i.mem_used_mb,
        mem_available_mb: i.mem_available_mb,
        swap_total_mb: i.swap_total_mb,
        swap_used_mb: i.swap_used_mb,
        app_mb: i.service_mb.app,
        postgres_mb: i.service_mb.postgres,
        caddy_mb: i.service_mb.caddy,
      })),
    };

    const backup = s.backup[0];
    const restore = s.restore[0];
    const uptime = s.uptime[0];
    const operations: DatasetTable = {
      id: 'operations',
      title: 'Hardening checks, backup, restore and uptime check',
      description: 'Single measurements on the 1 GiB droplet, plus the hardening checks on both.',
      columns: [
        { key: 'droplet_size', label: 'Droplet' },
        { key: 'measurement', label: 'Measurement', wrap: true },
        { key: 'value', label: 'Value', numeric: true },
        { key: 'unit', label: 'Unit' },
      ],
      rows: [
        ...s.checks.map((c) => ({
          droplet_size: droplet(c.name),
          measurement: `hardening checks passed (of ${c.total})`,
          value: c.passed,
          unit: 'checks',
        })),
        {
          droplet_size: droplet(backup.name),
          measurement: 'backup of the database dump',
          value: round(backup.db_bytes / MIB),
          unit: 'MiB',
        },
        {
          droplet_size: droplet(backup.name),
          measurement: 'backup of uploaded files',
          value: round(backup.uploads_bytes / MIB),
          unit: 'MiB',
        },
        {
          droplet_size: droplet(backup.name),
          measurement: 'backup run time',
          value: round(backup.s_backup),
          unit: 's',
        },
        {
          droplet_size: droplet(restore.name),
          measurement: 'new droplet to ready',
          value: round(restore.s_new_server_ready),
          unit: 's',
        },
        {
          droplet_size: droplet(restore.name),
          measurement: 'restore and verification',
          value: round(restore.s_restore_and_checks),
          unit: 's',
        },
        {
          droplet_size: droplet(restore.name),
          measurement: `new droplet to restored and verified (${restore.passed ? 'passed' : 'failed'})`,
          value: round(restore.s_total_zero_to_restored),
          unit: 's',
        },
        {
          droplet_size: droplet(uptime.name),
          measurement: `uptime check: app stopped to DOWN (polls every ${uptime.poll_interval_s} s)`,
          value: uptime.s_app_stopped_to_down,
          unit: 's',
        },
        {
          droplet_size: droplet(uptime.name),
          measurement: 'uptime check: app started to UP',
          value: uptime.s_app_started_to_up,
          unit: 's',
        },
      ],
    };

    const series = [...new Set(s.load.map((l) => `${l.size}|${l.swap}`))].map((key) => {
      const [size, swap] = key.split('|');
      const points = s.load.filter((l) => l.size === size && l.swap === swap);
      return {
        name: `${size}, swap ${swap}`,
        data: points.map((l) => l.p95_ms),
        dash: swap === 'off' ? '6 5' : undefined,
      };
    });
    const rates = [...new Set(s.load.map((l) => l.rate))];

    const at = (size: string, swap: string, rate: number) =>
      s.load.find((l) => l.size === size && l.swap === swap && l.rate === rate);
    const big = main.find((p) => p.size.endsWith('-1gb'))?.size ?? main[0].size;
    const b200 = at(big, 'on', 200);
    const b400 = at(big, 'on', 400);
    const spikeOff = s.spike.filter((x) => x.size === big && x.swap === 'off');
    const spikeOn = s.spike.filter((x) => x.size === big && x.swap === 'on');
    const reboots = s.reboot.flatMap((r) => r.s_reboot_to_serving);
    const packagedDown = s.kill.flatMap((k) =>
      Object.keys(k.units).filter(
        (u) =>
          u.includes('packaged unit') &&
          !k.units[u].ms_to_healthy.some((v) => Number.isFinite(Number(v)))
      )
    );

    return {
      measuredOn: s.provision[0].started_at.slice(0, 10),
      variablesMeasured: [
        'request rate',
        'latency p50/p95/p99',
        'failed requests',
        'MemAvailable',
        'swap used',
        'OOM kills',
        'CPU busy',
        'time to recover after reboot and kill -9',
        'backup and restore time',
      ],
      environment: [
        { label: 'Provider and region', value: `DigitalOcean, ${main[0].region}` },
        { label: 'Droplets', value: main.map((p) => p.size).join(' and ') },
        { label: 'Image', value: main[0].image },
        { label: 'Kernel', value: versions.kernel },
        {
          label: 'Stack',
          value: `Node.js ${versions.node}, PostgreSQL ${versions.postgres}, Caddy ${versions.caddy}, restic ${versions.restic}`,
        },
        { label: 'Server code', value: `commit ${s.server_revs.join(', ')}` },
        {
          label: 'Seed data',
          value: `${Number(seed.notes).toLocaleString('en-US')} notes and ${seed.files} uploaded files`,
        },
      ],
      method: [
        "Each droplet was created with the repo's cloud-init file and set up by deploy/setup.sh: SSH keys only, Cloud Firewall plus ufw, unattended upgrades, a swap file, Postgres on a Unix socket, the app and Caddy under systemd with Restart=on-failure, persistent journald, and nightly restic backups.",
        `Load came from k6 on a second droplet in the same region, at ${list(rates)} requests per second, each with swap on and with swap off.`,
        `The memory spike test ran a job that allocates ${list(
          main.map((p) => {
            const mb = s.spike.find((x) => x.size === p.size)?.spike_mb;
            return `${mb} MiB (${memoryLabel(p.size)} droplet)`;
          })
        )} while k6 kept a steady load on the app.`,
        `Reboot and kill -9 tests ran ${list([...new Set(s.reboot.map((r) => r.runs))])} times per droplet and timed how long until HTTPS answered 200 again. The packaged Postgres and Caddy units were also tested once without our Restart= drop-in.`,
        'The restore test created a new droplet, restored the latest restic snapshot onto it and checked row counts, a checksum of every note and every file.',
        'Every result file is stamped with the git revision of the scripts and of the server code.',
      ],
      findings: [
        b200 && b400
          ? `The ${memoryLabel(big)} droplet (swap on) held a p95 of ${b200.p95_ms} ms at 200 req/s. At 400 req/s its CPU was at ${b400.cpu_busy_pct}% and p95 rose to ${(b400.p95_ms / 1000).toFixed(2)} s.`
          : '',
        spikeOff.length && spikeOn.length
          ? `A ${spikeOff[0].spike_mb} MiB job on the ${memoryLabel(big)} droplet was OOM-killed (exit ${spikeOff[0].spike_exit}) without swap and finished in ${spikeOn.map((x) => x.job_seconds).join(' and ')} s with swap${[...spikeOff, ...spikeOn].every((x) => x.errors_during === 0) ? ', with no failed app requests either way' : ''}.`
          : '',
        `Reboots came back to HTTPS 200 in ${Math.min(...reboots).toFixed(1)} to ${Math.max(...reboots).toFixed(1)} s across ${reboots.length} runs.`,
        packagedDown.length
          ? `Without a Restart= drop-in, the packaged ${[...new Set(packagedDown.map((u) => u.split(' ')[0]))].join(' and ')} units stayed down after kill -9.`
          : '',
        `A new droplet was restored from backup and verified in ${Math.round(restore.s_total_zero_to_restored)} s.`,
      ].filter(Boolean),
      limits: [
        'One run per droplet size for most tests, two for the memory spike and five for reboots and kill -9. Small samples: treat the numbers as what happened on these droplets on this day.',
        "One region and one synthetic app (a notes API with uploads). Your app's memory use and query mix will move the load results.",
        'The load generator ran in the same region, so the latency excludes the internet path to your users.',
        "The 512 MiB droplet's swap-off step load ran after Caddy and the app were restarted, because swapoff itself was OOM-killed twice right after the swap-on run (results/note-512mb-swapoff.txt). The two 512 MiB runs started from different memory states.",
        "Uptime-check timing depends on the checker's poll interval and its own confirmation rules.",
      ],
      tables: [stepLoad, spike, recovery, provisioning, idle, operations],
      charts: [
        {
          tableId: 'step-load',
          spec: {
            type: 'line',
            title: 'p95 latency by request rate (log scale)',
            unit: 'ms',
            log: true,
            x: rates,
            series,
            caption: 'Dashed lines are runs with swap off.',
          },
        },
        {
          tableId: 'recovery',
          spec: {
            type: 'bar',
            title: 'Median seconds to healthy after a reboot or kill -9',
            unit: 's',
            rows: recoveryRows
              .filter((r) => r.median_s !== null)
              .map((r) => ({
                label: `${String(r.test).replace(', until HTTPS returns 200', '')} (${memoryLabel(String(r.droplet_size))})`,
                value: r.median_s as number,
                series: String(r.droplet_size),
              })),
          },
        },
      ],
    };
  },
};
