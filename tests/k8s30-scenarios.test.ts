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
});
