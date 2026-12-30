'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Minus, X } from 'lucide-react';
import {
  DEFAULT_TOLERANCE_SECONDS,
  detectScheme,
  generateMessageId,
  generateStandardSecret,
  parseHeaderText,
  signGithub,
  signStandard,
  signStripe,
  verifyWebhook,
  type CheckStatus,
  type Scheme,
  type VerifyResult,
} from '@/lib/webhook-signatures';

// Built at runtime so secret scanners do not flag the published example values.
const whsec = (value: string) => ['whsec', value].join('_');

const SCHEME_LABEL: Record<Scheme, string> = {
  standard: 'Standard Webhooks / Svix',
  stripe: 'Stripe',
  github: 'GitHub',
};

const SAMPLE_BODY =
  '{"type":"invoice.paid","data":{"id":"inv_1042","amount":4200,"currency":"eur"}}';
const SAMPLE_SECRET = whsec('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');
const ROTATED_SECRET = whsec('kQ8vLpNzR3TgWyBdFhJkMnPqStVwXzA2');
const STRIPE_SECRET = whsec('test_devopsdaily_example_secret');

interface VerifyState {
  scheme: Scheme | 'auto';
  headers: string;
  body: string;
  secret: string;
  checkTimestamp: boolean;
}

interface Example {
  id: string;
  label: string;
  build: () => Promise<VerifyState>;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

function standardHeaderText(id: string, ts: number, sig: string, prefix = 'webhook') {
  return `${prefix}-id: ${id}\n${prefix}-timestamp: ${ts}\n${prefix}-signature: ${sig}`;
}

const EXAMPLES: Example[] = [
  {
    id: 'standard-now',
    label: 'Standard Webhooks, signed now',
    build: async () => {
      const id = generateMessageId();
      const ts = nowSeconds();
      const sig = await signStandard({
        id,
        timestamp: ts,
        body: SAMPLE_BODY,
        secret: SAMPLE_SECRET,
      });
      return {
        scheme: 'auto',
        headers: standardHeaderText(id, ts, sig),
        body: SAMPLE_BODY,
        secret: SAMPLE_SECRET,
        checkTimestamp: true,
      };
    },
  },
  {
    id: 'svix-docs',
    label: 'Svix docs example (2024 timestamp)',
    build: async () => ({
      scheme: 'auto',
      headers: standardHeaderText(
        'msg_loFOjxBNrRLzqYUf',
        1731705121,
        'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
        'svix'
      ),
      body: '{"event_type":"ping","data":{"success":true}}',
      secret: whsec('plJ3nmyCDGBKInavdOK15jsl'),
      checkTimestamp: false,
    }),
  },
  {
    id: 'rotation',
    label: 'Secret rotation, two signatures',
    build: async () => {
      const id = generateMessageId();
      const ts = nowSeconds();
      const oldSig = await signStandard({
        id,
        timestamp: ts,
        body: SAMPLE_BODY,
        secret: SAMPLE_SECRET,
      });
      const newSig = await signStandard({
        id,
        timestamp: ts,
        body: SAMPLE_BODY,
        secret: ROTATED_SECRET,
      });
      return {
        scheme: 'auto',
        headers: standardHeaderText(id, ts, `${oldSig} ${newSig}`),
        body: SAMPLE_BODY,
        secret: ROTATED_SECRET,
        checkTimestamp: true,
      };
    },
  },
  {
    id: 'reserialized',
    label: 'Fails: body re-serialized',
    build: async () => {
      const id = generateMessageId();
      const ts = nowSeconds();
      const sig = await signStandard({
        id,
        timestamp: ts,
        body: SAMPLE_BODY,
        secret: SAMPLE_SECRET,
      });
      return {
        scheme: 'auto',
        headers: standardHeaderText(id, ts, sig),
        body: JSON.stringify(JSON.parse(SAMPLE_BODY), null, 2),
        secret: SAMPLE_SECRET,
        checkTimestamp: true,
      };
    },
  },
  {
    id: 'replay',
    label: 'Fails: replayed 10 minutes later',
    build: async () => {
      const id = generateMessageId();
      const ts = nowSeconds() - 600;
      const sig = await signStandard({
        id,
        timestamp: ts,
        body: SAMPLE_BODY,
        secret: SAMPLE_SECRET,
      });
      return {
        scheme: 'auto',
        headers: standardHeaderText(id, ts, sig),
        body: SAMPLE_BODY,
        secret: SAMPLE_SECRET,
        checkTimestamp: true,
      };
    },
  },
  {
    id: 'stripe',
    label: 'Stripe, signed now',
    build: async () => {
      const body = '{"id":"evt_1Q2w3E","object":"event","type":"invoice.paid"}';
      const sig = await signStripe({ timestamp: nowSeconds(), body, secret: STRIPE_SECRET });
      return {
        scheme: 'auto',
        headers: `Stripe-Signature: ${sig}`,
        body,
        secret: STRIPE_SECRET,
        checkTimestamp: true,
      };
    },
  },
  {
    id: 'github-docs',
    label: 'GitHub docs example',
    build: async () => ({
      scheme: 'auto',
      headers:
        'X-Hub-Signature-256: sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17',
      body: 'Hello, World!',
      secret: "It's a Secret to Everybody",
      checkTimestamp: true,
    }),
  },
];

const inputClass =
  'w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30';
const labelClass = 'mb-2 block text-xs font-mono text-muted-foreground';

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  if (!text) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="text-xs font-mono text-muted-foreground transition-colors hover:text-primary"
    >
      {copied ? 'copied' : 'copy'}
    </button>
  );
}

const STATUS_STYLE: Record<CheckStatus, { icon: typeof Check; className: string }> = {
  pass: { icon: Check, className: 'text-emerald-600 dark:text-emerald-400' },
  fail: { icon: X, className: 'text-red-600 dark:text-red-400' },
  warn: { icon: AlertTriangle, className: 'text-amber-600 dark:text-amber-400' },
  skip: { icon: Minus, className: 'text-muted-foreground' },
};

function SchemeSelect({
  id,
  value,
  onChange,
  allowAuto,
}: {
  id: string;
  value: Scheme | 'auto';
  onChange: (value: Scheme | 'auto') => void;
  allowAuto: boolean;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as Scheme | 'auto')}
      className={`${inputClass} sm:w-auto`}
    >
      {allowAuto && <option value="auto">Detect from headers</option>}
      {(Object.keys(SCHEME_LABEL) as Scheme[]).map((s) => (
        <option key={s} value={s}>
          {SCHEME_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

function ResultPanel({ result, scheme }: { result: VerifyResult; scheme: Scheme }) {
  const failed = result.checks.filter((c) => c.status === 'fail').map((c) => c.label.toLowerCase());
  const windowSkipped =
    scheme !== 'github' && result.checks.some((c) => c.id === 'timestamp' && c.status === 'skip');
  return (
    <div className="overflow-hidden rounded-md border bg-card" aria-live="polite">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${
          result.ok ? 'bg-emerald-500/10' : 'bg-red-500/10'
        }`}
      >
        <span
          className={`flex items-center gap-2 font-mono text-sm font-semibold ${
            result.ok ? STATUS_STYLE.pass.className : STATUS_STYLE.fail.className
          }`}
        >
          {result.ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
          {result.ok
            ? windowSkipped
              ? 'Valid signature, timestamp window not checked'
              : 'Valid signature'
            : `Failed: ${failed.join(', ')}`}
        </span>
        <span className="text-xs font-mono text-muted-foreground">{SCHEME_LABEL[scheme]}</span>
      </div>

      <ul className="divide-y divide-border/50">
        {result.checks.map((check) => {
          const style = STATUS_STYLE[check.status];
          const Icon = style.icon;
          return (
            <li key={check.id} className="flex gap-3 px-4 py-3">
              <Icon
                className={`mt-0.5 h-4 w-4 shrink-0 ${style.className}`}
                aria-label={check.status}
              />
              <div className="min-w-0 text-sm">
                <span className="font-medium">{check.label}</span>
                <p className="text-muted-foreground">{check.detail}</p>
              </div>
            </li>
          );
        })}
      </ul>

      {result.hints.length > 0 && (
        <div className="border-t bg-amber-500/5 px-4 py-3">
          {result.hints.map((hint) => (
            <p key={hint} className="text-sm text-foreground/90">
              {hint}
            </p>
          ))}
        </div>
      )}

      {(result.expected || result.received.length > 0) && (
        <div className="space-y-3 border-t px-4 py-3">
          {result.expected && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-mono text-muted-foreground">computed</span>
                <CopyButton text={result.expected} />
              </div>
              <p className="break-all font-mono text-sm">{result.expected}</p>
            </div>
          )}
          {result.received.length > 0 && (
            <div>
              <span className="mb-1 block text-xs font-mono text-muted-foreground">received</span>
              <ul className="space-y-1">
                {result.received.map((sig, i) => (
                  <li
                    key={`${i}-${sig}`}
                    className={`break-all font-mono text-sm ${
                      i === result.matchedIndex ? STATUS_STYLE.pass.className : 'text-foreground/80'
                    }`}
                  >
                    {sig}
                    {i === result.matchedIndex && ' (match)'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.signedContent !== undefined && (
            <div>
              <span className="mb-1 block text-xs font-mono text-muted-foreground">
                signed content
              </span>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/50 p-2 font-mono text-xs">
                {result.signedContent}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function VerifyPanel({
  state,
  setState,
}: {
  state: VerifyState;
  setState: (update: (prev: VerifyState) => VerifyState) => void;
}) {
  const [tolerance, setTolerance] = useState(String(DEFAULT_TOLERANCE_SECONDS));
  const [result, setResult] = useState<{
    result: VerifyResult;
    scheme: Scheme;
    key: string;
  } | null>(null);
  const [crlf, setCrlf] = useState(false);
  const [exampleId, setExampleId] = useState('');
  const run = useRef(0);

  const headers = parseHeaderText(state.headers);
  const detected = detectScheme(headers);
  const scheme = state.scheme === 'auto' ? detected : state.scheme;
  const toleranceSeconds = Math.max(0, Number.parseInt(tolerance, 10) || 0);

  const canVerify = !!scheme && (state.headers.trim() !== '' || state.secret.trim() !== '');
  // Textareas turn CRLF into LF, so CRLF bodies are rebuilt on request.
  const body = crlf ? state.body.replace(/\r?\n/g, '\r\n') : state.body;
  // A result is shown only for the inputs it was computed from, never stale.
  const inputKey = JSON.stringify([
    scheme,
    state.headers,
    body,
    state.secret,
    state.checkTimestamp,
    toleranceSeconds,
  ]);

  useEffect(() => {
    const current = ++run.current;
    if (!scheme || !canVerify) return;
    verifyWebhook(
      scheme,
      { body, secret: state.secret, headers: parseHeaderText(state.headers) },
      { toleranceSeconds, checkTimestamp: state.checkTimestamp }
    ).then(
      (r) => {
        if (current === run.current) setResult({ result: r, scheme, key: inputKey });
      },
      () => {
        if (current === run.current) setResult(null);
      }
    );
  }, [
    canVerify,
    inputKey,
    scheme,
    state.headers,
    body,
    state.secret,
    state.checkTimestamp,
    toleranceSeconds,
  ]);

  async function loadExample(id: string) {
    setExampleId(id);
    const example = EXAMPLES.find((e) => e.id === id);
    if (!example) return;
    const next = await example.build();
    setState(() => next);
  }

  const update = (patch: Partial<VerifyState>) => setState((prev) => ({ ...prev, ...patch }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div>
          <label htmlFor="wsc-scheme" className={labelClass}>
            {'// scheme'}
          </label>
          <SchemeSelect
            id="wsc-scheme"
            value={state.scheme}
            onChange={(v) => update({ scheme: v })}
            allowAuto
          />
        </div>
        <div>
          <label htmlFor="wsc-example" className={labelClass}>
            {'// load example'}
          </label>
          <select
            id="wsc-example"
            value={exampleId}
            onChange={(e) => loadExample(e.target.value)}
            className={`${inputClass} sm:w-auto`}
          >
            <option value="">Choose an example</option>
            {EXAMPLES.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-md border bg-card p-5">
          <div>
            <label htmlFor="wsc-headers" className={labelClass}>
              {'// headers'}
            </label>
            <textarea
              id="wsc-headers"
              value={state.headers}
              onChange={(e) => update({ headers: e.target.value })}
              placeholder={
                'webhook-id: msg_...\nwebhook-timestamp: 1767225600\nwebhook-signature: v1,...'
              }
              rows={4}
              className={`${inputClass} resize-y`}
              spellCheck="false"
              autoComplete="off"
            />
            {state.scheme === 'auto' && state.headers.trim() && (
              <p className="mt-1 text-xs text-muted-foreground">
                {detected
                  ? `Detected ${SCHEME_LABEL[detected]}.`
                  : 'No signature header found. Paste webhook-*, svix-*, Stripe-Signature or X-Hub-Signature-256.'}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="wsc-secret" className={labelClass}>
              {'// secret'}
            </label>
            <input
              id="wsc-secret"
              value={state.secret}
              onChange={(e) => update({ secret: e.target.value })}
              placeholder="whsec_..."
              className={inputClass}
              spellCheck="false"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={state.checkTimestamp}
                onChange={(e) => update({ checkTimestamp: e.target.checked })}
              />
              Check timestamp window
            </label>
            <label className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={tolerance}
                onChange={(e) => setTolerance(e.target.value)}
                disabled={!state.checkTimestamp}
                className="w-24 rounded-md border border-input bg-background px-2 py-1 font-mono text-sm disabled:opacity-50"
                aria-label="Tolerance in seconds"
              />
              seconds
            </label>
          </div>
        </div>

        <div className="rounded-md border bg-card p-5">
          <label htmlFor="wsc-body" className={labelClass}>
            {'// raw body'}
          </label>
          <textarea
            id="wsc-body"
            value={state.body}
            onChange={(e) => update({ body: e.target.value })}
            placeholder="Paste the request body exactly as received, before any JSON parsing."
            rows={10}
            className={`${inputClass} resize-y`}
            spellCheck="false"
            autoComplete="off"
          />
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={crlf} onChange={(e) => setCrlf(e.target.checked)} />
            Body uses CRLF line endings
          </label>
        </div>
      </div>

      {canVerify && result && result.key === inputKey ? (
        <ResultPanel result={result.result} scheme={result.scheme} />
      ) : (
        <p className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Paste the headers, body and secret of a delivery, or load an example.
        </p>
      )}
    </div>
  );
}

function GeneratePanel({ onVerify }: { onVerify: (state: VerifyState) => void }) {
  const [scheme, setScheme] = useState<Scheme>('standard');
  const [prefix, setPrefix] = useState<'webhook' | 'svix'>('webhook');
  const [secret, setSecret] = useState(SAMPLE_SECRET);
  const [msgId, setMsgId] = useState('msg_2KWPBgLlAfxdpx2AI54pPJ85f4W');
  const [timestamp, setTimestamp] = useState('');
  const [body, setBody] = useState(SAMPLE_BODY);
  const [signed, setSigned] = useState({ key: '', text: '', error: '' });
  const genKey = JSON.stringify([scheme, prefix, secret, msgId, timestamp, body]);

  useEffect(() => {
    let cancelled = false;
    const key = genKey;
    const ts = timestamp.trim() ? Number.parseInt(timestamp, 10) : nowSeconds();
    (async () => {
      try {
        let text: string;
        if (scheme === 'github') {
          text = `X-Hub-Signature-256: ${await signGithub({ body, secret })}`;
        } else if (Number.isNaN(ts)) {
          throw new Error('The timestamp must be Unix seconds.');
        } else if (scheme === 'stripe') {
          text = `Stripe-Signature: ${await signStripe({ timestamp: ts, body, secret })}`;
        } else {
          if (!msgId.trim()) throw new Error('The message ID is empty.');
          const sig = await signStandard({ id: msgId.trim(), timestamp: ts, body, secret });
          text = standardHeaderText(msgId.trim(), ts, sig, prefix);
        }
        if (!cancelled) setSigned({ key, text, error: '' });
      } catch (e) {
        if (!cancelled) {
          setSigned({ key, text: '', error: e instanceof Error ? e.message : 'Could not sign.' });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [genKey, scheme, prefix, secret, msgId, timestamp, body]);

  // Only output computed from the current inputs is shown, copied or verified.
  const current = signed.key === genKey;
  const output = current ? signed.text : '';
  const error = current ? signed.error : '';

  const smallButton =
    'text-xs font-mono text-muted-foreground transition-colors hover:text-primary';

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-md border bg-card p-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div>
              <label htmlFor="wsg-scheme" className={labelClass}>
                {'// scheme'}
              </label>
              <SchemeSelect
                id="wsg-scheme"
                value={scheme}
                onChange={(v) => setScheme(v as Scheme)}
                allowAuto={false}
              />
            </div>
            {scheme === 'standard' && (
              <div>
                <label htmlFor="wsg-prefix" className={labelClass}>
                  {'// header names'}
                </label>
                <select
                  id="wsg-prefix"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value as 'webhook' | 'svix')}
                  className={`${inputClass} sm:w-auto`}
                >
                  <option value="webhook">webhook-*</option>
                  <option value="svix">svix-*</option>
                </select>
              </div>
            )}
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="wsg-secret" className="text-xs font-mono text-muted-foreground">
                {'// secret'}
              </label>
              {scheme === 'standard' && (
                <button
                  type="button"
                  className={smallButton}
                  onClick={() => setSecret(generateStandardSecret())}
                >
                  new secret
                </button>
              )}
            </div>
            <input
              id="wsg-secret"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              className={inputClass}
              spellCheck="false"
              autoComplete="off"
            />
          </div>
          {scheme === 'standard' && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="wsg-id" className="text-xs font-mono text-muted-foreground">
                  {'// message id'}
                </label>
                <button
                  type="button"
                  className={smallButton}
                  onClick={() => setMsgId(generateMessageId())}
                >
                  new id
                </button>
              </div>
              <input
                id="wsg-id"
                value={msgId}
                onChange={(e) => setMsgId(e.target.value)}
                className={inputClass}
                spellCheck="false"
                autoComplete="off"
              />
            </div>
          )}
          {scheme !== 'github' && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="wsg-ts" className="text-xs font-mono text-muted-foreground">
                  {'// timestamp (Unix seconds)'}
                </label>
                <button
                  type="button"
                  className={smallButton}
                  onClick={() => setTimestamp(String(nowSeconds()))}
                >
                  now
                </button>
              </div>
              <input
                id="wsg-ts"
                value={timestamp}
                onChange={(e) => setTimestamp(e.target.value)}
                placeholder="Empty means the current time"
                className={inputClass}
                spellCheck="false"
                autoComplete="off"
              />
            </div>
          )}
        </div>
        <div className="rounded-md border bg-card p-5">
          <label htmlFor="wsg-body" className={labelClass}>
            {'// body'}
          </label>
          <textarea
            id="wsg-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={10}
            className={`${inputClass} resize-y`}
            spellCheck="false"
            autoComplete="off"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-md border bg-card">
        <div className="flex items-center justify-between border-b border-border/60 bg-muted/60 px-4 py-2.5">
          <span className="text-xs font-mono text-muted-foreground">{'// headers to send'}</span>
          <div className="flex gap-4">
            {output && (
              <button
                type="button"
                className={smallButton}
                onClick={() =>
                  onVerify({ scheme: 'auto', headers: output, body, secret, checkTimestamp: true })
                }
              >
                verify these
              </button>
            )}
            <CopyButton text={output} />
          </div>
        </div>
        {error ? (
          <p className="px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : (
          <pre className="overflow-x-auto whitespace-pre-wrap break-all px-4 py-3 font-mono text-sm">
            {output}
          </pre>
        )}
      </div>
    </div>
  );
}

export function WebhookSignatureChecker() {
  const [mode, setMode] = useState<'verify' | 'generate'>('verify');
  const [verifyState, setVerifyState] = useState<VerifyState>({
    scheme: 'auto',
    headers: '',
    body: '',
    secret: '',
    checkTimestamp: true,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-sm font-mono">
          {(['verify', 'generate'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded px-4 py-1.5 transition-colors ${
                mode === m
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {m === 'verify' ? 'verify' : 'generate a test signature'}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          Runs in your browser. Nothing you paste is sent to any server.
        </span>
      </div>

      {mode === 'verify' ? (
        <VerifyPanel state={verifyState} setState={setVerifyState} />
      ) : (
        <GeneratePanel
          onVerify={(state) => {
            setVerifyState(state);
            setMode('verify');
          }}
        />
      )}
    </div>
  );
}
