import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { createCluster, evaluatePass, runCommand } from '@/lib/k8s30/kubectl';
import type { ClusterState, K8sScenario } from '@/lib/k8s30/types';

const DIR = path.join(process.cwd(), 'content', 'k8s-fix-the-cluster');
const scenarios: K8sScenario[] = fs
  .readdirSync(DIR)
  .filter((f) => /^day\d{2}\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')));

function run(state: ClusterState, lines: string[]): ClusterState {
  let s = state;
  for (const line of lines) s = runCommand(s, line).state;
  return s;
}

function failing(state: ClusterState) {
  return evaluatePass(state)
    .results.filter((r) => !r.ok)
    .map((r) => `${r.check.resource} ${r.check.jsonpath} = "${r.actual}"`);
}

describe('30 Days of Kubernetes scenarios', () => {
  it('has 30 days, one per day from 18 Jan 2027', () => {
    expect(scenarios).toHaveLength(30);
    scenarios.forEach((s, i) => {
      expect(s.day).toBe(i + 1);
      expect(s.id).toBe(`day${String(i + 1).padStart(2, '0')}`);
      expect(s.date).toBe(new Date(Date.UTC(2027, 0, 18 + i)).toISOString().slice(0, 10));
    });
  });

  describe.each(scenarios.map((s) => [s.id, s] as const))('%s', (_id, scenario) => {
    it('starts broken', () => {
      const state = createCluster(scenario);
      expect(evaluatePass(state).passed).toBe(false);
    });

    it('shows each revealing command with its tell-tale line', () => {
      let state = createCluster(scenario);
      let stage = 0;
      const byStage = [...scenario.reveal].sort((a, b) => a.stage - b.stage);
      for (const reveal of byStage) {
        while (stage < reveal.stage) state = runCommand(state, scenario.fix[stage++]).state;
        const out = runCommand(state, reveal.command);
        expect(out.output, reveal.command).toContain(reveal.expect);
      }
    });

    it('passes after the exact fix commands', () => {
      const state = run(createCluster(scenario), scenario.fix);
      expect(failing(state)).toEqual([]);
      expect(evaluatePass(state).passed).toBe(true);
    });

    it('answers the verify commands after the fix', () => {
      let state = run(createCluster(scenario), scenario.fix);
      for (const v of scenario.verify) {
        const out = runCommand(state, v.command);
        state = out.state;
        expect(out.output, v.command).toContain(v.expect);
      }
    });

    it('does not pass after the wrong first move', () => {
      const out = runCommand(createCluster(scenario), scenario.trap.command);
      expect(evaluatePass(out.state).passed).toBe(false);
      if (scenario.trap.expect) expect(out.output).toContain(scenario.trap.expect);
      expect(out.note).toBe(scenario.trap.note);
    });

    it('can still be fixed after the wrong first move', () => {
      const trapped = runCommand(createCluster(scenario), scenario.trap.command).state;
      const fixed = run(trapped, scenario.fix);
      expect(evaluatePass(fixed).passed).toBe(!scenario.trap.breaksFix);
    });
  });

  it('day 22: after the extra restart, undo to the first revision still fixes it', () => {
    const day = scenarios[21];
    let state = runCommand(createCluster(day), day.trap.command).state;
    state = run(state, ['kubectl rollout undo deployment/landing --to-revision=1']);
    expect(failing(state)).toEqual([]);
  });

  it('accepts other valid fixes where the pass check allows them', () => {
    const day3 = scenarios[2];
    let state = run(createCluster(day3), [
      'kubectl set resources deployment/report-worker --limits=memory=512Mi',
    ]);
    expect(failing(state)).toEqual([]);
    const day24 = scenarios[23];
    state = run(createCluster(day24), [
      `kubectl patch pdb auth-api --type=merge -p '{"spec":{"minAvailable":1}}'`,
    ]);
    expect(failing(state)).toEqual([]);
  });

  it('does not let a delete-only answer pass a config fault', () => {
    const day1 = scenarios[0];
    const state = run(createCluster(day1), [
      'kubectl delete pod -l app=cart-cache',
      'kubectl rollout restart deployment/cart-cache',
    ]);
    expect(evaluatePass(state).passed).toBe(false);
  });

  describe('does not pass on near misses', () => {
    const day = (n: number) => scenarios[n - 1];
    const passes = (n: number, lines: string[]) =>
      evaluatePass(run(createCluster(day(n)), lines)).passed;

    it('ignores --dry-run', () => {
      expect(
        passes(2, ['kubectl set image deployment/storefront nginx=nginx:1.27 --dry-run=client'])
      ).toBe(false);
      expect(
        passes(2, ['kubectl set image deployment/storefront nginx=nginx:1.27 --dry-run=server'])
      ).toBe(false);
    });

    it('matches whole values, not parts of them', () => {
      const netpol = (app: string) =>
        `kubectl patch networkpolicy inventory-allow-frontend --type=json -p='[{"op":"replace","path":"/spec/ingress/0/from/0/podSelector/matchLabels/app","value":"${app}"}]'`;
      expect(passes(11, [netpol('storefront-old')])).toBe(false);
      expect(passes(11, [netpol('storefront')])).toBe(true);
      const group = (g: string) =>
        `kubectl patch role deployer --type=json -p='[{"op":"replace","path":"/rules/0/apiGroups","value":["${g}"]}]'`;
      expect(passes(17, [group('myapps')])).toBe(false);
      expect(
        passes(10, [
          'kubectl set env deployment/orders-api PAYMENTS_URL=http://evil-payments-api.finance',
        ])
      ).toBe(false);
      expect(
        passes(10, [
          'kubectl set env deployment/orders-api PAYMENTS_URL=http://payments-api.finance.svc.cluster.local',
        ])
      ).toBe(true);
    });

    it('day 17: a fixed Role with no binding is still forbidden', () => {
      const d = day(17);
      expect(passes(17, ['kubectl delete rolebinding deployer', d.fix[0]])).toBe(false);
    });

    it('day 6: the startup probe must reach port 8080 and wait out the start', () => {
      const probe = (p: string) =>
        `kubectl patch deployment invoice-api -p '{"spec":{"template":{"spec":{"containers":[{"name":"api","startupProbe":${p}}]}}}}'`;
      expect(
        passes(6, [
          probe(
            '{"httpGet":{"path":"/healthz","port":9999},"periodSeconds":5,"failureThreshold":30}'
          ),
        ])
      ).toBe(false);
      expect(
        passes(6, [
          probe(
            '{"httpGet":{"path":"/healthz","port":8080},"periodSeconds":1,"failureThreshold":12}'
          ),
        ])
      ).toBe(false);
      expect(
        passes(6, [probe('{"httpGet":{"path":"/healthz","port":8080},"failureThreshold":12}')])
      ).toBe(true);
    });

    it('day 5: scaling the StatefulSet does not skip the finalizer', () => {
      expect(
        passes(5, [
          'kubectl scale statefulset orders-db --replicas=0',
          'kubectl scale statefulset orders-db --replicas=1',
        ])
      ).toBe(false);
    });

    it('day 23: requests on the template of a paused rollout do not reach the pods', () => {
      expect(
        passes(23, [
          'kubectl rollout pause deployment/quotes-api',
          'kubectl set resources deployment/quotes-api --requests=cpu=100m',
        ])
      ).toBe(false);
    });
  });

  it('accepts spec.paused: false and a fix made from another namespace', () => {
    expect(
      evaluatePass(
        run(createCluster(scenarios[27]), [
          `kubectl patch deployment www --type=merge -p '{"spec":{"paused":false}}'`,
        ])
      ).passed
    ).toBe(true);
    const d1 = scenarios[0];
    const state = run(createCluster(d1), [
      'kubectl config set-context --current --namespace=default',
      `${d1.fix[0]} -n cart`,
    ]);
    expect(failing(state)).toEqual([]);
  });

  it('survives any input: odd commands leave the cluster as it was', () => {
    const start = createCluster(scenarios[0]);
    for (const line of [
      'kubectl rollout restart configmap/redis-config',
      'kubectl scale deployment/cart-cache --replicas=100000',
      `kubectl patch deployment cart-cache --type=merge -p '{"spec":{"template":"oops"}}'`,
      `kubectl patch deployment cart-cache --type=json -p='[{"op":"remove","path":"/spec/template/spec/containers"}]'`,
      'kubectl get pods -o jsonpath=\'{.items[?(@.x=="y")].metadata.name\'',
      'kubectl get --all',
      'kubectl -n',
      'kubectl patch',
      'kubectl apply -f nope.yaml',
      'rm -rf /',
      "'",
    ]) {
      const out = runCommand(start, line);
      expect(typeof out.output).toBe('string');
      expect(evaluatePass(out.state).passed).toBe(false);
      runCommand(out.state, 'kubectl get pods');
    }
    expect(runCommand(start, 'kubectl scale deployment/cart-cache --replicas=100000').error).toBe(
      true
    );
  });
});
