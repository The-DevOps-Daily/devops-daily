'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Boxes, FileText, Lightbulb, Server, Wrench } from 'lucide-react';
import { ScenarioSkeleton, ScenarioTop } from '@/components/games/k8s30/scenario-frame';
import {
  LAB_SHELL_HEIGHT,
  SimComplete,
  SimFrame,
  SimLabCard,
  SimLabCardButton,
  SimLabPanel,
  SimLabSplit,
  SimResetButton,
  SimTerminal,
  focusTerminal,
  type SimTerminalLine,
} from '@/components/games/sim';
import { podView } from '@/lib/k8s30/cluster';
import { createCluster, evaluatePass, runCommand } from '@/lib/k8s30/kubectl';
import { saveSolvedDay, useSolvedDays } from '@/lib/k8s30/progress';
import {
  K8S30_DAYS,
  K8S30_HUB,
  dayDateLabel,
  isOpen,
  playHref,
  scenarioDataUrl,
} from '@/lib/k8s30/schedule';
import type { ClusterState, K8sScenario, LockedScenario } from '@/lib/k8s30/types';
import { cn } from '@/lib/utils';

type Load =
  | { kind: 'loading' }
  | { kind: 'locked'; opening: boolean }
  | { kind: 'error' }
  | { kind: 'ready'; scenario: K8sScenario };

/** Loads one day of the series: its brief, its broken cluster and its fix check. */
export function K8sScenarioLab({ day }: { day: number }) {
  // Client only (the simulator loads this for ?scenario= links), so the clock is the visitor's.
  const [open] = useState(() => isOpen(day));
  const [fetched, setLoad] = useState<Load>({ kind: 'loading' });
  const load: Load = open ? fetched : { kind: 'locked', opening: false };

  useEffect(() => {
    if (!open) return;
    let live = true;
    fetch(scenarioDataUrl(day))
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: K8sScenario | LockedScenario) => {
        if (!live) return;
        // Open by the clock, not yet in the deployed build: it is being published.
        if ('locked' in data) setLoad({ kind: 'locked', opening: true });
        else setLoad({ kind: 'ready', scenario: data });
      })
      .catch(() => live && setLoad({ kind: 'error' }));
    return () => {
      live = false;
    };
  }, [day, open]);

  if (load.kind === 'ready')
    return <ScenarioPlay key={load.scenario.id} scenario={load.scenario} />;
  if (load.kind === 'loading') return <ScenarioSkeleton day={day} />;
  return (
    <ScenarioSkeleton
      day={day}
      head={
        <SimLabCard
          kicker={`Day ${day}`}
          task={
            load.kind === 'error'
              ? 'This day could not be loaded. Check your connection and reload the page.'
              : load.opening
                ? `Day ${day} is being published right now. Reload in a few minutes.`
                : `Day ${day} opens on ${dayDateLabel(day)} at 00:00 UTC.`
          }
          buttons={
            <SimLabCardButton asChild>
              <Link href={K8S30_HUB}>All 30 days</Link>
            </SimLabCardButton>
          }
        />
      }
    />
  );
}

const WELCOME: SimTerminalLine[] = [
  { type: 'muted', content: 'You are on call. kubectl is pointed at the broken cluster.' },
  { type: 'muted', content: 'Type "help" for the commands this lab knows.' },
];

function uniqueCommands(scenario: K8sScenario): string[] {
  return [...new Set(scenario.reveal.map((r) => r.command))];
}

function ScenarioPlay({ scenario }: { scenario: K8sScenario }) {
  const day = scenario.day;
  const [cluster, setCluster] = useState<ClusterState>(() => createCluster(scenario));
  const [lines, setLines] = useState<SimTerminalLine[]>([]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyAt, setHistoryAt] = useState(-1);
  const [hints, setHints] = useState(0);
  const [showFix, setShowFix] = useState(false);
  const [commands, setCommands] = useState(0);
  const [solved, setSolved] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const solvedDays = useSolvedDays();
  const solvedBefore = !!solvedDays?.has(day);
  const steps = useMemo(() => uniqueCommands(scenario), [scenario]);

  const submit = useCallback(
    (raw: string) => {
      const line = raw.trim();
      setInput('');
      setHistoryAt(-1);
      if (!line) return;
      setHistory((h) => [line, ...h.filter((x) => x !== line)].slice(0, 30));
      const result = runCommand(cluster, line);
      if (result.clear) {
        setLines([]);
        return;
      }
      const next: SimTerminalLine[] = [{ type: 'input', content: line }];
      if (result.output)
        next.push({ type: result.error ? 'error' : 'output', content: result.output });
      if (result.note)
        next.push({ type: 'warning', content: `That did not fix it. ${result.note}` });
      const passed = !solved && evaluatePass(result.state).passed;
      if (passed) next.push({ type: 'success', content: `Fixed: ${scenario.pass.description}` });
      setLines((prev) => [...prev, ...next].slice(-400));
      setCluster(result.state);
      setCommands((n) => n + 1);
      if (passed) {
        setSolved(true);
        setKeepPlaying(false);
        saveSolvedDay(day);
      }
    },
    [cluster, day, scenario.pass.description, solved]
  );

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' && history.length) {
      event.preventDefault();
      const at = Math.min(historyAt + 1, history.length - 1);
      setHistoryAt(at);
      setInput(history[at]);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      const at = historyAt - 1;
      setHistoryAt(Math.max(at, -1));
      setInput(at >= 0 ? history[at] : '');
    } else if (event.key === 'c' && event.ctrlKey) {
      event.preventDefault();
      setLines((prev) => [...prev, { type: 'input', content: `${input}^C` }]);
      setInput('');
    } else if (event.key === 'l' && event.ctrlKey) {
      event.preventDefault();
      setLines([]);
    }
  };

  const reset = () => {
    setCluster(createCluster(scenario));
    setLines([]);
    setInput('');
    setHints(0);
    setShowFix(false);
    setCommands(0);
    setSolved(false);
    setKeepPlaying(false);
    focusTerminal(inputRef.current);
  };

  const useCommand = (command: string) => {
    setInput(command);
    focusTerminal(inputRef.current, true);
  };

  const pods = cluster.pods
    .filter((p) => p.namespace === scenario.namespace)
    .sort((a, b) => a.name.localeCompare(b.name));
  const nextDay = day < K8S30_DAYS ? day + 1 : null;
  const nextOpen = nextDay !== null && isOpen(nextDay);

  if (solved && !keepPlaying) {
    return (
      <SimFrame>
        <ScenarioTop day={day} title={scenario.title} solved />
        <SimComplete
          title={`Day ${day} fixed`}
          summary={scenario.pass.description}
          stats={[
            { label: 'Commands', value: commands },
            { label: 'Hints', value: hints + (showFix ? 1 : 0) },
          ]}
          learned={null}
          saveProgress={false}
          next={nextDay && nextOpen ? { title: `Day ${nextDay}`, href: playHref(nextDay) } : null}
          more={{ label: nextDay ? 'All 30 days' : 'See your badge', href: K8S30_HUB }}
          onPlayAgain={reset}
          playAgainLabel="Play again"
          actions={
            <SimLabCardButton
              variant="outline"
              className="h-10"
              onClick={() => setKeepPlaying(true)}
            >
              Back to the terminal
            </SimLabCardButton>
          }
        >
          <section className="space-y-3 rounded-lg border bg-card p-4 text-sm leading-relaxed">
            <h3 className="text-base font-semibold">What was wrong</h3>
            <p>{scenario.explanation.why}</p>
            <h3 className="text-base font-semibold">The fix</h3>
            <p>{scenario.explanation.fix}</p>
            <pre className="overflow-x-auto rounded-md bg-terminal p-3 font-mono text-xs text-terminal-foreground">
              {scenario.fix.join('\n')}
            </pre>
            <h3 className="text-base font-semibold">How to avoid it</h3>
            <p>{scenario.explanation.avoid}</p>
            <p className="font-medium">{scenario.lesson}</p>
            {nextDay && !nextOpen && (
              <p className="text-muted-foreground">
                Day {nextDay} opens on {dayDateLabel(nextDay)} at 00:00 UTC.
              </p>
            )}
          </section>
        </SimComplete>
      </SimFrame>
    );
  }

  const shownHints = steps.slice(0, hints);
  return (
    <SimFrame>
      <ScenarioTop
        day={day}
        title={scenario.title}
        solved={solvedBefore || solved}
        tools={<SimResetButton onReset={reset} label="Reset the cluster" />}
      />
      <SimLabSplit
        head={
          <section
            aria-labelledby={`${hintId}-title`}
            className={cn(
              'rounded-xl border-2 p-3 lg:p-4',
              solved ? 'border-correct/60 bg-correct/5' : 'border-hint/70 bg-hint/5'
            )}
          >
            <p className="mb-1 text-xs font-semibold text-partial-foreground">
              {scenario.difficulty} · namespace {scenario.namespace}
            </p>
            <h2 id={`${hintId}-title`} className="text-base font-semibold leading-snug lg:text-lg">
              {scenario.title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed">{scenario.brief}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {hints < steps.length ? (
                <SimLabCardButton aria-controls={hintId} onClick={() => setHints((n) => n + 1)}>
                  <Lightbulb className="h-4 w-4" aria-hidden="true" />
                  {hints === 0 ? 'Hint' : 'Next hint'}
                  <span className="sr-only">, {steps.length - hints} left</span>
                </SimLabCardButton>
              ) : (
                !showFix && (
                  <SimLabCardButton aria-controls={hintId} onClick={() => setShowFix(true)}>
                    <Wrench className="h-4 w-4" aria-hidden="true" />
                    Show the fix
                  </SimLabCardButton>
                )
              )}
            </div>
            {/* Only what is added is read out: the next hint, then the fix. */}
            <div id={hintId} aria-live="polite" aria-relevant="additions">
              {shownHints.length > 0 && (
                <ul
                  aria-label="Hints"
                  className="mt-2.5 space-y-1 border-t border-dashed border-hint/50 pt-2.5"
                >
                  {shownHints.map((command) => (
                    <li key={command}>
                      <CommandButton command={command} onUse={useCommand} />
                    </li>
                  ))}
                </ul>
              )}
              {showFix && (
                <ul aria-label="The fix" className="mt-2 space-y-1">
                  {scenario.fix.map((command) => (
                    <li key={command}>
                      <CommandButton command={command} onUse={useCommand} fix />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        }
        terminal={
          <SimTerminal
            label="kubectl"
            status={`ns: ${cluster.namespace}`}
            lines={lines.length ? lines : WELCOME}
            value={input}
            onChange={setInput}
            onSubmit={submit}
            onKeyDown={onKeyDown}
            inputRef={inputRef}
            autoFocus
            inline
            heightClassName={LAB_SHELL_HEIGHT}
          />
        }
        panels={
          <>
            <SimLabPanel
              title="Pods"
              icon={Server}
              defaultOpen
              summary={`${pods.filter((p) => podView(cluster, p).status === 'Running' && podView(cluster, p).ready === podView(cluster, p).total).length}/${pods.length} ready`}
            >
              {pods.length ? (
                <ul className="space-y-1.5">
                  {pods.map((pod) => {
                    const v = podView(cluster, pod);
                    const ok = v.status === 'Running' && v.ready === v.total;
                    return (
                      <li
                        key={pod.name}
                        className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5"
                      >
                        <span className="min-w-0 truncate font-mono text-xs">{pod.name}</span>
                        <span
                          className={cn(
                            'shrink-0 text-xs font-medium',
                            ok ? 'text-correct-foreground' : 'text-wrong-foreground'
                          )}
                        >
                          {v.status}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No pods in {scenario.namespace}.</p>
              )}
            </SimLabPanel>
            {Object.keys(cluster.files).length > 0 && (
              <SimLabPanel title="Files" icon={FileText}>
                {Object.entries(cluster.files).map(([name, body]) => (
                  <figure key={name} className="overflow-hidden rounded-md border">
                    <figcaption className="border-b bg-muted/50 px-2 py-1 font-mono text-xs font-semibold">
                      {name}
                    </figcaption>
                    <pre className="max-h-64 overflow-auto p-2 font-mono text-xs leading-relaxed">
                      <code>{body}</code>
                    </pre>
                  </figure>
                ))}
              </SimLabPanel>
            )}
            <SimLabPanel title="About the series" icon={Boxes}>
              <p className="text-sm text-muted-foreground">
                A new broken cluster every day from 18 Jan to 16 Feb 2027.{' '}
                <Link href={K8S30_HUB} className="underline underline-offset-2">
                  See all 30 days
                </Link>
                .
              </p>
            </SimLabPanel>
          </>
        }
      />
    </SimFrame>
  );
}

function CommandButton({
  command,
  onUse,
  fix = false,
}: {
  command: string;
  onUse: (command: string) => void;
  fix?: boolean;
}) {
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onUse(command)}
      className={cn(
        'w-full rounded-md bg-terminal px-2 py-1 text-left font-mono text-xs text-terminal-foreground [overflow-wrap:anywhere] hover:ring-1 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        fix && 'border-l-2 border-correct'
      )}
    >
      <span className="sr-only">
        {fix ? 'Fix, put in the terminal: ' : 'Hint, put in the terminal: '}
      </span>
      {command}
    </button>
  );
}
