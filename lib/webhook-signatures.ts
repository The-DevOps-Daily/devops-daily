/**
 * Webhook signature checks for the Webhook Signature Checker tool. Everything
 * runs on Web Crypto, so the same code verifies in the browser and in tests.
 *
 * Schemes:
 * - Standard Webhooks (and Svix, which uses it): HMAC-SHA256 over
 *   `${id}.${timestamp}.${body}` with the base64-decoded part of a `whsec_`
 *   secret, sent as a space-separated list of `v1,<base64>` values.
 * - Stripe: HMAC-SHA256 over `${t}.${body}` with the secret used as text,
 *   sent as `t=...,v1=<hex>[,v1=<hex>]`.
 * - GitHub: HMAC-SHA256 over the body with the secret used as text, sent as
 *   `X-Hub-Signature-256: sha256=<hex>`.
 */

export type Scheme = 'standard' | 'stripe' | 'github';
export type CheckStatus = 'pass' | 'fail' | 'warn' | 'skip';

export type FailureCode =
  | 'missing-header'
  | 'bad-secret'
  | 'bad-timestamp'
  | 'timestamp-too-old'
  | 'timestamp-too-new'
  | 'no-signature'
  | 'no-match';

export interface Check {
  id: 'headers' | 'secret' | 'timestamp' | 'signature';
  label: string;
  status: CheckStatus;
  detail: string;
  code?: FailureCode;
}

export interface VerifyResult {
  scheme: Scheme;
  ok: boolean;
  checks: Check[];
  /** Failure codes in check order. Empty when ok. */
  failures: FailureCode[];
  /** The signature we computed, in the header's own format. */
  expected?: string;
  /** Signatures found in the header. */
  received: string[];
  /** Index into `received` of the matching signature, or -1. */
  matchedIndex: number;
  /** now - timestamp in seconds. Positive means the timestamp is in the past. */
  skewSeconds?: number;
  /** The exact string that was signed, when we could build it. */
  signedContent?: string;
  /** Header names used, for display. */
  headerNames: string[];
  /** What probably went wrong, when no signature matched. */
  hints: string[];
}

export interface VerifyInput {
  body: string;
  secret: string;
  headers: Record<string, string>;
}

export interface VerifyOptions {
  /** Unix seconds. Defaults to the current time. */
  now?: number;
  /** Allowed clock difference in seconds. Defaults to 300. */
  toleranceSeconds?: number;
  /** Set false to skip the timestamp window, for old test values. */
  checkTimestamp?: boolean;
}

export const DEFAULT_TOLERANCE_SECONDS = 5 * 60;
const SECRET_PREFIX = 'whsec_';

/* Encoding */

const encoder = new TextEncoder();

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** Strict standard base64 (with padding), as the reference libraries decode it. */
export function base64ToBytes(text: string): Uint8Array | null {
  if (text.length === 0 || text.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    // atob accepts non-zero padding bits ("YR==" reads as "YQ=="); the reference decoder does not.
    return bytesToBase64(out) === text ? out : null;
  } catch {
    return null;
  }
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, data as BufferSource));
}

/* Headers */

/**
 * Parse pasted headers. Accepts `Name: value` lines, curl `-H 'Name: value'`
 * arguments, or a JSON object. Names are lowercased; the last value wins.
 */
export function parseHeaderText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof value === 'string' || typeof value === 'number') {
            out[name.trim().toLowerCase()] = String(value).trim();
          }
        }
        return out;
      }
    } catch {
      // Not JSON: fall through to line parsing.
    }
  }
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim().replace(/\s*\\$/, '');
    line = line.replace(/^(-H|--header)\s+/, '');
    if (/^(['"]).*\1$/.test(line)) line = line.slice(1, -1);
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!name || /\s/.test(name)) continue;
    out[name] = line.slice(colon + 1).trim();
  }
  return out;
}

/** Pick the scheme from the header names, or null when none is recognised. */
export function detectScheme(headers: Record<string, string>): Scheme | null {
  if ('webhook-signature' in headers || 'svix-signature' in headers) return 'standard';
  if ('stripe-signature' in headers) return 'stripe';
  if ('x-hub-signature-256' in headers || 'x-hub-signature' in headers) return 'github';
  return null;
}

/* Secrets */

export type SecretParse =
  { ok: true; key: Uint8Array; hadPrefix: boolean } | { ok: false; error: string };

/** Decode a Standard Webhooks secret: the base64 part after `whsec_`. */
export function parseStandardSecret(secret: string): SecretParse {
  const trimmed = secret.trim();
  if (!trimmed) return { ok: false, error: 'The secret is empty.' };
  if (trimmed.startsWith('whsk_') || trimmed.startsWith('whpk_')) {
    return {
      ok: false,
      error:
        'This is an ed25519 key (v2a, asymmetric signatures). This tool checks v1 HMAC signatures, which use a whsec_ secret.',
    };
  }
  const hadPrefix = trimmed.startsWith(SECRET_PREFIX);
  const encoded = hadPrefix ? trimmed.slice(SECRET_PREFIX.length) : trimmed;
  const key = base64ToBytes(encoded);
  if (!key) {
    return {
      ok: false,
      error: hadPrefix
        ? 'The part after whsec_ is not valid base64. Copy the whole secret again from the dashboard.'
        : 'The secret is not valid base64. Standard Webhooks secrets look like whsec_ followed by base64.',
    };
  }
  return { ok: true, key, hadPrefix };
}

/* Signing */

export function standardSignedContent(id: string, timestamp: number, body: string): string {
  return `${id}.${timestamp}.${body}`;
}

async function standardDigest(key: Uint8Array, id: string, timestamp: number, body: Uint8Array) {
  return bytesToBase64(await hmacSha256(key, concat(utf8(`${id}.${timestamp}.`), body)));
}

/** `v1,<base64>` for one secret. Throws if the secret cannot be decoded. */
export async function signStandard(args: {
  id: string;
  timestamp: number;
  body: string;
  secret: string;
}): Promise<string> {
  const parsed = parseStandardSecret(args.secret);
  if (!parsed.ok) throw new Error(parsed.error);
  return `v1,${await standardDigest(parsed.key, args.id, args.timestamp, utf8(args.body))}`;
}

async function stripeDigest(secret: string, timestamp: number, body: string) {
  return bytesToHex(await hmacSha256(utf8(secret), utf8(`${timestamp}.${body}`)));
}

/** A `Stripe-Signature` header value. */
export async function signStripe(args: {
  timestamp: number;
  body: string;
  secret: string;
}): Promise<string> {
  if (!args.secret.trim()) throw new Error('The secret is empty.');
  return `t=${args.timestamp},v1=${await stripeDigest(args.secret, args.timestamp, args.body)}`;
}

async function githubDigest(secret: string, body: string) {
  return bytesToHex(await hmacSha256(utf8(secret), utf8(body)));
}

/** An `X-Hub-Signature-256` header value. */
export async function signGithub(args: { body: string; secret: string }): Promise<string> {
  if (!args.secret.trim()) throw new Error('The secret is empty.');
  return `sha256=${await githubDigest(args.secret, args.body)}`;
}

/** A random secret in the Svix format: whsec_ plus 24 random bytes in base64. */
export function generateStandardSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return SECRET_PREFIX + bytesToBase64(bytes);
}

const ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** A random message ID shaped like Svix's (msg_ plus 27 base62 characters). */
export function generateMessageId(): string {
  const bytes = new Uint8Array(27);
  crypto.getRandomValues(bytes);
  return `msg_${Array.from(bytes, (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join('')}`;
}

/* Diagnostics */

/**
 * Body edits that commonly happen between the sender and the verifier. If a
 * signature matches one of them, the pasted body is not the one that was signed.
 */
export function bodyVariants(body: string): Array<{ label: string; body: string }> {
  const variants: Array<{ label: string; body: string }> = [];
  const add = (label: string, candidate: string) => {
    if (candidate !== body && !variants.some((v) => v.body === candidate)) {
      variants.push({ label, body: candidate });
    }
  };
  if (/\s$/.test(body)) add('with the trailing whitespace or newline removed', body.trimEnd());
  add('with a trailing newline added', `${body}\n`);
  if (body.includes('\n')) add('with CRLF line endings', body.replace(/\r?\n/g, '\r\n'));
  try {
    const parsed: unknown = JSON.parse(body);
    add('re-serialized as compact JSON (JSON.stringify)', JSON.stringify(parsed));
    add('re-serialized as pretty JSON (2 spaces)', JSON.stringify(parsed, null, 2));
  } catch {
    // Not JSON.
  }
  return variants;
}

const WS_HINT =
  'The signature matches the secret with the spaces or line breaks around it removed. Check how the secret is loaded, for example a trailing newline in an environment file.';

const RESERIALIZE_HINT =
  'Verify the raw request bytes before any JSON parsing. Frameworks such as Express with express.json() hand you a parsed object, and JSON.stringify of it is not the original body.';

/* Verification */

function finish(base: Omit<VerifyResult, 'ok' | 'failures'>): VerifyResult {
  const failures = base.checks
    .filter((c) => c.status === 'fail' && c.code)
    .map((c) => c.code as FailureCode);
  return { ...base, ok: failures.length === 0, failures };
}

function nowSeconds(options: VerifyOptions): number {
  return options.now ?? Math.floor(Date.now() / 1000);
}

/** Human form of a skew, such as "3 min 20 s in the past". */
export function describeSkew(skewSeconds: number): string {
  const abs = Math.abs(skewSeconds);
  const parts: string[] = [];
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const seconds = abs % 60;
  if (days) parts.push(`${days} d`);
  if (hours) parts.push(`${hours} h`);
  if (minutes && !days) parts.push(`${minutes} min`);
  if ((seconds || parts.length === 0) && !days && !hours) parts.push(`${seconds} s`);
  if (skewSeconds === 0) return 'exactly now';
  return `${parts.join(' ')} ${skewSeconds > 0 ? 'in the past' : 'in the future'}`;
}

function isoOrEmpty(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return Number.isFinite(date.getTime()) ? ` (${date.toISOString()})` : '';
}

function timestampCheck(
  timestamp: number,
  options: VerifyOptions,
  pastOnly: boolean
): { check: Check; skew: number } {
  const now = nowSeconds(options);
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const skew = now - timestamp;
  const when = `${describeSkew(skew)}${isoOrEmpty(timestamp)}`;
  if (options.checkTimestamp === false) {
    return {
      skew,
      check: {
        id: 'timestamp',
        label: 'Timestamp',
        status: 'skip',
        detail: `Window not checked. The timestamp is ${when}.`,
      },
    };
  }
  if (skew > tolerance) {
    return {
      skew,
      check: {
        id: 'timestamp',
        label: 'Timestamp',
        status: 'fail',
        code: 'timestamp-too-old',
        detail: `The timestamp is ${when}, outside the ${tolerance} s window. A receiver rejects this as a possible replay. Old test values need the window turned off.`,
      },
    };
  }
  if (-skew > tolerance) {
    if (pastOnly) {
      return {
        skew,
        check: {
          id: 'timestamp',
          label: 'Timestamp',
          status: 'warn',
          detail: `The timestamp is ${when}. stripe-node only rejects old timestamps, so it passes there, but other Stripe libraries may reject it. Check your clock.`,
        },
      };
    }
    return {
      skew,
      check: {
        id: 'timestamp',
        label: 'Timestamp',
        status: 'fail',
        code: 'timestamp-too-new',
        detail: `The timestamp is ${when}, outside the ${tolerance} s window. Standard Webhooks rejects timestamps too far in the future too. Check the clock on the sender or on this machine.`,
      },
    };
  }
  return {
    skew,
    check: {
      id: 'timestamp',
      label: 'Timestamp',
      status: 'pass',
      detail: `${when[0].toUpperCase()}${when.slice(1)}, inside the ${tolerance} s window.`,
    },
  };
}

/** Verify a Standard Webhooks or Svix delivery. */
export async function verifyStandard(
  input: VerifyInput,
  options: VerifyOptions = {}
): Promise<VerifyResult> {
  const h = input.headers;
  // Svix sends svix-* headers; Standard Webhooks senders send webhook-*.
  // The svix library accepts either, preferring svix-*.
  const pick = (field: 'id' | 'timestamp' | 'signature') => {
    const name = h[`svix-${field}`] !== undefined ? `svix-${field}` : `webhook-${field}`;
    return h[name] ? { name, value: h[name] } : null;
  };
  const id = pick('id');
  const ts = pick('timestamp');
  const sig = pick('signature');
  const headerNames = [id?.name, ts?.name, sig?.name].filter((n): n is string => !!n);
  const checks: Check[] = [];
  const hints: string[] = [];

  const missing = [
    !id && 'webhook-id (or svix-id)',
    !ts && 'webhook-timestamp (or svix-timestamp)',
    !sig && 'webhook-signature (or svix-signature)',
  ].filter((m): m is string => !!m);
  if (missing.length) {
    checks.push({
      id: 'headers',
      label: 'Headers',
      status: 'fail',
      code: 'missing-header',
      detail: `Missing ${missing.join(', ')}. All three are signed or carry the signature, so the delivery cannot be verified without them.`,
    });
  } else {
    const mixed = ['id', 'timestamp', 'signature'].some((f) => {
      const a = h[`svix-${f}`];
      const b = h[`webhook-${f}`];
      return a && b && a !== b;
    });
    checks.push({
      id: 'headers',
      label: 'Headers',
      status: mixed ? 'warn' : 'pass',
      detail: mixed
        ? 'Both svix-* and webhook-* headers are present with different values. The svix-* values are used.'
        : `Found ${headerNames.join(', ')}.`,
    });
  }

  const secret = parseStandardSecret(input.secret);
  if (secret.ok) {
    checks.push({
      id: 'secret',
      label: 'Secret',
      status: secret.hadPrefix ? 'pass' : 'warn',
      detail: secret.hadPrefix
        ? `Decoded the base64 after whsec_ into a ${secret.key.length}-byte key.`
        : `No whsec_ prefix. Decoded it as base64 into a ${secret.key.length}-byte key, as the reference libraries do.`,
    });
  } else {
    checks.push({
      id: 'secret',
      label: 'Secret',
      status: 'fail',
      code: 'bad-secret',
      detail: secret.error,
    });
  }

  let timestamp: number | null = null;
  let skewSeconds: number | undefined;
  if (ts) {
    const parsed = parseInt(ts.value, 10);
    if (Number.isNaN(parsed)) {
      checks.push({
        id: 'timestamp',
        label: 'Timestamp',
        status: 'fail',
        code: 'bad-timestamp',
        detail: `"${ts.value}" is not a Unix timestamp in seconds.`,
      });
    } else {
      timestamp = parsed;
      if (parsed > 1e11) {
        hints.push(
          'The timestamp looks like milliseconds. Standard Webhooks uses seconds since the epoch.'
        );
      }
      const t = timestampCheck(parsed, options, false);
      checks.push(t.check);
      skewSeconds = t.skew;
    }
  }

  const received = sig ? sig.value.split(' ').filter((s) => s.length > 0) : [];
  let expected: string | undefined;
  let matchedIndex = -1;
  let signedContent: string | undefined;

  if (id && timestamp !== null) {
    signedContent = standardSignedContent(id.value, timestamp, input.body);
  }

  if (sig) {
    const v1 = received.filter((s) => s.startsWith('v1,'));
    const others = received.filter((s) => !s.startsWith('v1,'));
    if (v1.length === 0) {
      checks.push({
        id: 'signature',
        label: 'Signature',
        status: 'fail',
        code: 'no-signature',
        detail: others.every((s) => s.startsWith('v2a,'))
          ? 'The header has only v2a (ed25519) signatures. This tool checks v1 HMAC signatures.'
          : 'No v1,<base64> value in the signature header.',
      });
    } else if (secret.ok && id && timestamp !== null) {
      const body = utf8(input.body);
      const digest = await standardDigest(secret.key, id.value, timestamp, body);
      expected = `v1,${digest}`;
      matchedIndex = received.indexOf(expected);
      if (matchedIndex >= 0) {
        checks.push({
          id: 'signature',
          label: 'Signature',
          status: 'pass',
          detail:
            received.length > 1
              ? `Signature ${matchedIndex + 1} of ${received.length} matches. Several values are normal during secret rotation; one match is enough.`
              : 'The computed signature matches the header.',
        });
      } else {
        checks.push({
          id: 'signature',
          label: 'Signature',
          status: 'fail',
          code: 'no-match',
          detail:
            received.length > 1
              ? `None of the ${received.length} signatures match.`
              : 'The computed signature does not match the header.',
        });
        hints.push(...(await standardHints(input, secret.key, id.value, timestamp, received)));
      }
      if (others.length) {
        hints.push(
          `Skipped ${others.length} value(s) that are not v1 (${others.map((s) => s.split(',')[0]).join(', ')}).`
        );
      }
    } else {
      checks.push({
        id: 'signature',
        label: 'Signature',
        status: 'skip',
        detail: 'Not computed: fix the problems above first.',
      });
    }
  }

  return finish({
    scheme: 'standard',
    checks,
    expected,
    received,
    matchedIndex,
    skewSeconds,
    signedContent,
    headerNames,
    hints,
  });
}

async function standardHints(
  input: VerifyInput,
  key: Uint8Array,
  id: string,
  timestamp: number,
  received: string[]
): Promise<string[]> {
  const hints: string[] = [];
  for (const variant of bodyVariants(input.body)) {
    const candidate = `v1,${await standardDigest(key, id, timestamp, utf8(variant.body))}`;
    if (received.includes(candidate)) {
      hints.push(
        `The signature matches this body ${variant.label}. So the body you pasted is probably not byte for byte the one that was signed. ${RESERIALIZE_HINT}`
      );
      return hints;
    }
  }
  const trimmed = input.secret.trim();
  const textKeys = [trimmed];
  if (trimmed.startsWith(SECRET_PREFIX)) textKeys.push(trimmed.slice(SECRET_PREFIX.length));
  for (const text of textKeys) {
    const candidate = `v1,${await standardDigest(utf8(text), id, timestamp, utf8(input.body))}`;
    if (received.includes(candidate)) {
      hints.push(
        'The signature matches the secret used as plain text, not base64-decoded. The sender probably skips the decoding step that the Standard Webhooks spec requires.'
      );
      return hints;
    }
  }
  hints.push(
    'Nothing close matched. Check that the secret belongs to this endpoint (each endpoint has its own, and a rotated secret stops working after its grace period), that the body is the raw request body, and that the three headers come from the same delivery.'
  );
  return hints;
}

/** Verify a Stripe delivery (`Stripe-Signature` header). */
export async function verifyStripe(
  input: VerifyInput,
  options: VerifyOptions = {}
): Promise<VerifyResult> {
  const header = input.headers['stripe-signature'];
  const checks: Check[] = [];
  const hints: string[] = [];
  const headerNames = header !== undefined ? ['stripe-signature'] : [];

  if (!header) {
    checks.push({
      id: 'headers',
      label: 'Headers',
      status: 'fail',
      code: 'missing-header',
      detail: 'Missing the Stripe-Signature header.',
    });
    return finish({ scheme: 'stripe', checks, received: [], matchedIndex: -1, headerNames, hints });
  }

  // Same parsing as stripe-node: comma-separated key=value pairs, `t` and `v1`.
  let timestamp = NaN;
  const received: string[] = [];
  for (const item of header.split(',')) {
    const [name, value] = item.split('=');
    if (name === 't') timestamp = parseInt(value, 10);
    if (name === 'v1' && value !== undefined) received.push(value);
  }

  if (Number.isNaN(timestamp) || received.length === 0) {
    checks.push({
      id: 'headers',
      label: 'Headers',
      status: 'fail',
      code: 'missing-header',
      detail: 'Could not find t=<timestamp> and at least one v1=<signature> in Stripe-Signature.',
    });
  } else {
    checks.push({
      id: 'headers',
      label: 'Headers',
      status: 'pass',
      detail: `Found t and ${received.length} v1 signature(s).`,
    });
  }

  // Used exactly as given, like stripe-node: whitespace around it changes the key.
  const secret = input.secret;
  if (!secret.trim()) {
    checks.push({
      id: 'secret',
      label: 'Secret',
      status: 'fail',
      code: 'bad-secret',
      detail: 'The secret is empty.',
    });
  } else {
    checks.push({
      id: 'secret',
      label: 'Secret',
      status: secret.trim().startsWith(SECRET_PREFIX) ? 'pass' : 'warn',
      detail: secret.trim().startsWith(SECRET_PREFIX)
        ? 'Used as text, whsec_ included. Stripe does not base64-decode its secrets.'
        : 'Stripe endpoint secrets start with whsec_. This one does not, so it may be an API key instead.',
    });
  }

  let skewSeconds: number | undefined;
  if (!Number.isNaN(timestamp)) {
    const t = timestampCheck(timestamp, options, true);
    checks.push(t.check);
    skewSeconds = t.skew;
  }

  let expected: string | undefined;
  let matchedIndex = -1;
  let signedContent: string | undefined;
  if (!Number.isNaN(timestamp)) signedContent = `${timestamp}.${input.body}`;

  if (input.body === '') {
    checks.push({
      id: 'signature',
      label: 'Signature',
      status: 'fail',
      code: 'no-match',
      detail:
        'The body is empty. stripe-node rejects an empty payload before checking the signature.',
    });
  } else if (secret.trim() && !Number.isNaN(timestamp) && received.length > 0) {
    const digest = await stripeDigest(secret, timestamp, input.body);
    expected = `v1=${digest}`;
    matchedIndex = received.indexOf(digest);
    if (matchedIndex >= 0) {
      checks.push({
        id: 'signature',
        label: 'Signature',
        status: 'pass',
        detail:
          received.length > 1
            ? `v1 signature ${matchedIndex + 1} of ${received.length} matches. Stripe sends one per active secret after you roll one.`
            : 'The computed signature matches the header.',
      });
    } else {
      checks.push({
        id: 'signature',
        label: 'Signature',
        status: 'fail',
        code: 'no-match',
        detail: 'No v1 signature matches.',
      });
      let found = false;
      if (
        secret !== secret.trim() &&
        received.includes(await stripeDigest(secret.trim(), timestamp, input.body))
      ) {
        hints.push(WS_HINT);
        found = true;
      }
      for (const variant of found ? [] : bodyVariants(input.body)) {
        if (received.includes(await stripeDigest(secret, timestamp, variant.body))) {
          hints.push(
            `The signature matches this body ${variant.label}. So the body you pasted is probably not byte for byte the one that was signed. ${RESERIALIZE_HINT}`
          );
          found = true;
          break;
        }
      }
      if (!found) {
        hints.push(
          'Nothing close matched. Each endpoint, and the Stripe CLI (stripe listen), has its own whsec_ secret. Check you use the one for the endpoint that received this event.'
        );
      }
    }
  } else if (received.length > 0) {
    checks.push({
      id: 'signature',
      label: 'Signature',
      status: 'skip',
      detail: 'Not computed: fix the problems above first.',
    });
  }

  return finish({
    scheme: 'stripe',
    checks,
    expected,
    received: received.map((r) => `v1=${r}`),
    matchedIndex,
    skewSeconds,
    signedContent,
    headerNames,
    hints,
  });
}

/** Verify a GitHub delivery (`X-Hub-Signature-256` header). */
export async function verifyGithub(input: VerifyInput): Promise<VerifyResult> {
  const header = input.headers['x-hub-signature-256'];
  const checks: Check[] = [];
  const hints: string[] = [];

  if (!header) {
    checks.push({
      id: 'headers',
      label: 'Headers',
      status: 'fail',
      code: 'missing-header',
      detail:
        input.headers['x-hub-signature'] !== undefined
          ? 'Only X-Hub-Signature (SHA-1) is present. GitHub sends X-Hub-Signature-256 too; verify that one.'
          : 'Missing the X-Hub-Signature-256 header.',
    });
    return finish({
      scheme: 'github',
      checks,
      received: [],
      matchedIndex: -1,
      headerNames: [],
      hints,
    });
  }

  const wellFormed = /^sha256=[0-9a-f]{64}$/.test(header);
  checks.push({
    id: 'headers',
    label: 'Headers',
    status: wellFormed ? 'pass' : 'fail',
    code: wellFormed ? undefined : 'no-signature',
    detail: wellFormed
      ? 'Found X-Hub-Signature-256.'
      : 'X-Hub-Signature-256 should be sha256= followed by 64 lowercase hex characters.',
  });

  // Used exactly as given: whitespace around it changes the key.
  const secret = input.secret;
  checks.push(
    secret.trim()
      ? { id: 'secret', label: 'Secret', status: 'pass', detail: 'Used as text.' }
      : {
          id: 'secret',
          label: 'Secret',
          status: 'fail',
          code: 'bad-secret',
          detail: 'The secret is empty.',
        }
  );
  checks.push({
    id: 'timestamp',
    label: 'Timestamp',
    status: 'skip',
    detail:
      'GitHub signs only the body. There is no signed timestamp, so the signature alone cannot stop a replay.',
  });

  let expected: string | undefined;
  let matchedIndex = -1;
  if (secret.trim() && wellFormed) {
    expected = `sha256=${await githubDigest(secret, input.body)}`;
    matchedIndex = header === expected ? 0 : -1;
    if (matchedIndex === 0) {
      checks.push({
        id: 'signature',
        label: 'Signature',
        status: 'pass',
        detail: 'The computed signature matches the header.',
      });
    } else {
      checks.push({
        id: 'signature',
        label: 'Signature',
        status: 'fail',
        code: 'no-match',
        detail: 'The computed signature does not match the header.',
      });
      let found = false;
      if (
        secret !== secret.trim() &&
        header === `sha256=${await githubDigest(secret.trim(), input.body)}`
      ) {
        hints.push(WS_HINT);
        found = true;
      }
      for (const variant of found ? [] : bodyVariants(input.body)) {
        if (header === `sha256=${await githubDigest(secret, variant.body)}`) {
          hints.push(
            `The signature matches this body ${variant.label}. So the body you pasted is probably not byte for byte the one that was signed. ${RESERIALIZE_HINT}`
          );
          found = true;
          break;
        }
      }
      if (!found) {
        hints.push(
          'Nothing close matched. Check the webhook secret in the repository or app settings, and that the body is the raw payload. For form-encoded deliveries the signed body is the encoded form, not the JSON inside it.'
        );
      }
    }
  }

  return finish({
    scheme: 'github',
    checks,
    expected,
    received: [header],
    matchedIndex,
    signedContent: input.body,
    headerNames: ['x-hub-signature-256'],
    hints,
  });
}

export async function verifyWebhook(
  scheme: Scheme,
  input: VerifyInput,
  options: VerifyOptions = {}
): Promise<VerifyResult> {
  if (scheme === 'stripe') return verifyStripe(input, options);
  if (scheme === 'github') return verifyGithub(input);
  return verifyStandard(input, options);
}
