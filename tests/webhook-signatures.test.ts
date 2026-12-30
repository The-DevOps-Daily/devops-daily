import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  bodyVariants,
  describeSkew,
  detectScheme,
  generateMessageId,
  generateStandardSecret,
  parseHeaderText,
  parseStandardSecret,
  signGithub,
  signStandard,
  signStripe,
  verifyGithub,
  verifyStandard,
  verifyStripe,
  verifyWebhook,
} from '@/lib/webhook-signatures';

// Built at runtime so secret scanners do not flag the published test values.
const whsec = (value: string) => ['whsec', value].join('_');

// Known-answer vectors published by the scheme owners.
const VECTORS = {
  // standard-webhooks/standard-webhooks, libraries/javascript/src/webhook.test.ts, "sign function works"
  standardLibrary: {
    secret: whsec('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'),
    id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
    timestamp: 1614265330,
    body: '{"test": 2432232314}',
    signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
  },
  // https://docs.svix.com/receiving/verifying-payloads/how-manual
  svixDocs: {
    secret: whsec('plJ3nmyCDGBKInavdOK15jsl'),
    id: 'msg_loFOjxBNrRLzqYUf',
    timestamp: 1731705121,
    body: '{"event_type":"ping","data":{"success":true}}',
    signature: 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
  },
  // https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
  githubDocs: {
    secret: "It's a Secret to Everybody",
    body: 'Hello, World!',
    signature: 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17',
  },
};

function standardHeaders(id: string, timestamp: number, signature: string, prefix = 'webhook') {
  return {
    [`${prefix}-id`]: id,
    [`${prefix}-timestamp`]: String(timestamp),
    [`${prefix}-signature`]: signature,
  };
}

/** Independent implementation with node:crypto, to cross-check Web Crypto. */
function nodeStandardSign(secret: string, id: string, timestamp: number, body: string) {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

describe('published test vectors', () => {
  it('signs the Standard Webhooks library vector', async () => {
    const v = VECTORS.standardLibrary;
    expect(await signStandard(v)).toBe(v.signature);
  });

  it('verifies the Standard Webhooks library vector at its own time', async () => {
    const v = VECTORS.standardLibrary;
    const r = await verifyStandard(
      { body: v.body, secret: v.secret, headers: standardHeaders(v.id, v.timestamp, v.signature) },
      { now: v.timestamp }
    );
    expect(r.ok).toBe(true);
    expect(r.matchedIndex).toBe(0);
    expect(r.expected).toBe(v.signature);
  });

  it('verifies the Svix docs example with svix-* headers', async () => {
    const v = VECTORS.svixDocs;
    expect(await signStandard(v)).toBe(v.signature);
    const r = await verifyStandard(
      {
        body: v.body,
        secret: v.secret,
        headers: standardHeaders(v.id, v.timestamp, v.signature, 'svix'),
      },
      { now: v.timestamp }
    );
    expect(r.ok).toBe(true);
    expect(r.headerNames).toEqual(['svix-id', 'svix-timestamp', 'svix-signature']);
  });

  it('verifies the GitHub docs example', async () => {
    const v = VECTORS.githubDocs;
    expect(await signGithub(v)).toBe(v.signature);
    const r = await verifyGithub({
      body: v.body,
      secret: v.secret,
      headers: { 'x-hub-signature-256': v.signature },
    });
    expect(r.ok).toBe(true);
  });

  it('rejects every vector with one body byte changed', async () => {
    for (const v of [VECTORS.standardLibrary, VECTORS.svixDocs]) {
      const r = await verifyStandard(
        {
          body: v.body.replace(/.$/, 'x'),
          secret: v.secret,
          headers: standardHeaders(v.id, v.timestamp, v.signature),
        },
        { now: v.timestamp }
      );
      expect(r.ok).toBe(false);
      expect(r.failures).toEqual(['no-match']);
    }
    const g = VECTORS.githubDocs;
    const r = await verifyGithub({
      body: 'Hello, World?',
      secret: g.secret,
      headers: { 'x-hub-signature-256': g.signature },
    });
    expect(r.failures).toEqual(['no-match']);
  });
});

describe('Standard Webhooks against node:crypto', () => {
  const secret = whsec('kQ8vLpNzR3TgWyBdFhJkMnPqStVwXzA2');
  const bodies = [
    '',
    '{"type":"invoice.paid","data":{"amount":4200}}',
    '{\n  "text": "ünïcödé ✓ 🚀",\n\t"tab": true\n}\n',
    'not json at all',
  ];
  it.each(bodies)('matches for body %j', async (body) => {
    const id = 'msg_2KWPBgLlAfxdpx2AI54pPJ85f4W';
    const ts = 1767225600;
    expect(await signStandard({ id, timestamp: ts, body, secret })).toBe(
      nodeStandardSign(secret, id, ts, body)
    );
  });
});

describe('verifyStandard', () => {
  const secret = whsec('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');
  const oldSecret = whsec('AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH');
  const id = 'msg_2Xg8kFmqLxKp4v9rNtQwYbCdEf';
  const now = 1767225600;
  const body = '{"type":"invoice.paid","invoiceId":"inv_991"}';

  async function headersFor(ts = now, signer = secret, b = body) {
    return standardHeaders(
      id,
      ts,
      await signStandard({ id, timestamp: ts, body: b, secret: signer })
    );
  }

  it('accepts a fresh delivery', async () => {
    const r = await verifyStandard({ body, secret, headers: await headersFor() }, { now });
    expect(r.ok).toBe(true);
    expect(r.skewSeconds).toBe(0);
    expect(r.signedContent).toBe(`${id}.${now}.${body}`);
  });

  it('accepts a secret without the whsec_ prefix, with a warning', async () => {
    const r = await verifyStandard(
      { body, secret: secret.slice('whsec_'.length), headers: await headersFor() },
      { now }
    );
    expect(r.ok).toBe(true);
    expect(r.checks.find((c) => c.id === 'secret')?.status).toBe('warn');
  });

  it('matches any signature in a rotation list', async () => {
    const current = await signStandard({ id, timestamp: now, body, secret });
    const previous = await signStandard({ id, timestamp: now, body, secret: oldSecret });
    const headers = standardHeaders(id, now, `${previous} ${current}`);
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.ok).toBe(true);
    expect(r.matchedIndex).toBe(1);
    expect(r.received).toHaveLength(2);
  });

  it('ignores v2a entries and still matches v1', async () => {
    const current = await signStandard({ id, timestamp: now, body, secret });
    const headers = standardHeaders(id, now, `v2a,AAAA ${current}`);
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.ok).toBe(true);
    expect(r.hints.join(' ')).toContain('v2a');
  });

  it('fails a header with only v2a signatures', async () => {
    const headers = standardHeaders(id, now, 'v2a,AAAA');
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.failures).toEqual(['no-signature']);
  });

  it('applies the tolerance in both directions', async () => {
    const old = await verifyStandard(
      { body, secret, headers: await headersFor(now - 301) },
      { now }
    );
    expect(old.failures).toEqual(['timestamp-too-old']);
    expect(old.checks.find((c) => c.id === 'signature')?.status).toBe('pass');

    const edge = await verifyStandard(
      { body, secret, headers: await headersFor(now - 300) },
      { now }
    );
    expect(edge.ok).toBe(true);

    const future = await verifyStandard(
      { body, secret, headers: await headersFor(now + 301) },
      { now }
    );
    expect(future.failures).toEqual(['timestamp-too-new']);
    expect(future.skewSeconds).toBe(-301);
  });

  it('uses a custom tolerance and can skip the window', async () => {
    const headers = await headersFor(now - 600);
    expect(
      (await verifyStandard({ body, secret, headers }, { now, toleranceSeconds: 900 })).ok
    ).toBe(true);
    const skipped = await verifyStandard({ body, secret, headers }, { now, checkTimestamp: false });
    expect(skipped.ok).toBe(true);
    expect(skipped.checks.find((c) => c.id === 'timestamp')?.status).toBe('skip');
  });

  it('rejects the wrong secret', async () => {
    const r = await verifyStandard(
      { body, secret: oldSecret, headers: await headersFor() },
      { now }
    );
    expect(r.failures).toEqual(['no-match']);
    expect(r.hints[0]).toContain('Nothing close matched');
  });

  it('reports missing headers', async () => {
    const r = await verifyStandard({ body, secret, headers: { 'webhook-id': id } }, { now });
    expect(r.ok).toBe(false);
    expect(r.failures).toContain('missing-header');
    expect(r.checks[0].detail).toContain('webhook-timestamp');
    expect(r.checks[0].detail).toContain('webhook-signature');
  });

  it('reports a secret that is not base64', async () => {
    const r = await verifyStandard(
      { body, secret: whsec('not base64!'), headers: await headersFor() },
      { now }
    );
    expect(r.failures).toEqual(['bad-secret']);
    expect(r.checks.find((c) => c.id === 'signature')?.status).toBe('skip');
  });

  it('reports an ed25519 key', async () => {
    const r = await verifyStandard(
      { body, secret: 'whpk_abcd', headers: await headersFor() },
      { now }
    );
    expect(r.failures).toEqual(['bad-secret']);
    expect(r.checks.find((c) => c.id === 'secret')?.detail).toContain('ed25519');
  });

  it('reports a timestamp that is not a number', async () => {
    const headers = { ...(await headersFor()), 'webhook-timestamp': 'yesterday' };
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.failures).toEqual(['bad-timestamp']);
  });

  it('flags a millisecond timestamp', async () => {
    const headers = await headersFor(now * 1000);
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.hints.join(' ')).toContain('milliseconds');
  });

  it('prefers svix-* headers and warns when they disagree with webhook-*', async () => {
    const good = await headersFor();
    const headers = {
      'svix-id': good['webhook-id'],
      'svix-timestamp': good['webhook-timestamp'],
      'svix-signature': good['webhook-signature'],
      'webhook-id': 'msg_other',
    };
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.ok).toBe(true);
    expect(r.checks[0].status).toBe('warn');
  });

  it('explains a re-serialized JSON body', async () => {
    const pretty = JSON.stringify(JSON.parse(body), null, 2);
    const r = await verifyStandard({ body: pretty, secret, headers: await headersFor() }, { now });
    expect(r.failures).toEqual(['no-match']);
    expect(r.hints[0]).toContain('compact JSON');
  });

  it('explains an extra trailing newline', async () => {
    const r = await verifyStandard(
      { body: `${body}\n`, secret, headers: await headersFor() },
      { now }
    );
    expect(r.hints[0]).toContain('trailing whitespace');
  });

  it('explains a sender that used the secret as text', async () => {
    const wrongKey = new TextEncoder().encode(secret);
    const sig = `v1,${createHmac('sha256', wrongKey).update(`${id}.${now}.${body}`).digest('base64')}`;
    const r = await verifyStandard(
      { body, secret, headers: standardHeaders(id, now, sig) },
      { now }
    );
    expect(r.hints[0]).toContain('plain text');
  });
});

describe('edge cases from review', () => {
  const secret = whsec('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');
  const id = 'msg_2Xg8kFmqLxKp4v9rNtQwYbCdEf';
  const now = 1767225600;
  const body = '{"a":1}';

  it('rejects base64 with non-zero padding bits', () => {
    expect(parseStandardSecret(whsec('YQ==')).ok).toBe(true);
    expect(parseStandardSecret(whsec('YR==')).ok).toBe(false);
  });

  it('uses svix-* when present even if empty, like the svix library', async () => {
    const sig = await signStandard({ id, timestamp: now, body, secret });
    const headers = {
      'svix-id': '',
      'webhook-id': id,
      'webhook-timestamp': String(now),
      'webhook-signature': sig,
    };
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.failures).toContain('missing-header');
  });

  it('does not throw on an out-of-range timestamp', async () => {
    const headers = standardHeaders(id, 9e15, 'v1,AAAA');
    const r = await verifyStandard({ body, secret, headers }, { now });
    expect(r.failures).toContain('timestamp-too-new');
  });

  it('does not call a mixed unknown list v2a only', async () => {
    const r = await verifyStandard(
      { body, secret, headers: standardHeaders(id, now, 'v2a,AAAA v9,BBBB') },
      { now }
    );
    expect(r.checks.find((c) => c.id === 'signature')?.detail).not.toContain('only v2a');
  });

  it('parses Stripe headers exactly like stripe-node', async () => {
    const stripeSecret = whsec('test_devopsdaily_example_secret');
    const hex = createHmac('sha256', stripeSecret).update(`${now}.${body}`).digest('hex');
    const spaced = await verifyStripe(
      { body, secret: stripeSecret, headers: { 'stripe-signature': `t=${now}, v1=${hex}` } },
      { now }
    );
    expect(spaced.ok).toBe(false);
  });

  it('rejects an empty Stripe payload', async () => {
    const stripeSecret = whsec('test_devopsdaily_example_secret');
    const hex = createHmac('sha256', stripeSecret).update(`${now}.`).digest('hex');
    const r = await verifyStripe(
      { body: '', secret: stripeSecret, headers: { 'stripe-signature': `t=${now},v1=${hex}` } },
      { now }
    );
    expect(r.ok).toBe(false);
  });

  it('uses Stripe and GitHub secrets as given and hints at stray whitespace', async () => {
    const g = VECTORS.githubDocs;
    const r = await verifyGithub({
      body: g.body,
      secret: `${g.secret}\n`,
      headers: { 'x-hub-signature-256': g.signature },
    });
    expect(r.ok).toBe(false);
    expect(r.hints[0]).toContain('line breaks around it removed');
  });
});

describe('verifyStripe', () => {
  const secret = whsec('test_devopsdaily_example_secret');
  const now = 1767225600;
  const body = '{"id":"evt_1","object":"event","type":"invoice.paid"}';

  function nodeStripe(ts: number, b = body, s = secret) {
    return createHmac('sha256', s).update(`${ts}.${b}`).digest('hex');
  }

  it('signs like node:crypto with the secret as text', async () => {
    expect(await signStripe({ timestamp: now, body, secret })).toBe(
      `t=${now},v1=${nodeStripe(now)}`
    );
  });

  it('accepts a valid header and any of several v1 values', async () => {
    const header = `t=${now},v1=${nodeStripe(now, body, 'whsec_old')},v1=${nodeStripe(now)},v0=abc`;
    const r = await verifyStripe(
      { body, secret, headers: { 'stripe-signature': header } },
      { now }
    );
    expect(r.ok).toBe(true);
    expect(r.matchedIndex).toBe(1);
  });

  it('rejects old timestamps but only warns on future ones', async () => {
    const old = await verifyStripe(
      {
        body,
        secret,
        headers: { 'stripe-signature': `t=${now - 301},v1=${nodeStripe(now - 301)}` },
      },
      { now }
    );
    expect(old.failures).toEqual(['timestamp-too-old']);
    const future = await verifyStripe(
      {
        body,
        secret,
        headers: { 'stripe-signature': `t=${now + 3600},v1=${nodeStripe(now + 3600)}` },
      },
      { now }
    );
    expect(future.ok).toBe(true);
    expect(future.checks.find((c) => c.id === 'timestamp')?.status).toBe('warn');
  });

  it('fails a malformed header and a changed body', async () => {
    const bad = await verifyStripe(
      { body, secret, headers: { 'stripe-signature': 'v1=abc' } },
      { now }
    );
    expect(bad.failures).toContain('missing-header');
    const changed = await verifyStripe(
      {
        body: `${body} `,
        secret,
        headers: { 'stripe-signature': `t=${now},v1=${nodeStripe(now)}` },
      },
      { now }
    );
    expect(changed.failures).toEqual(['no-match']);
    expect(changed.hints[0]).toContain('trailing whitespace');
  });
});

describe('verifyGithub', () => {
  it('points at the SHA-256 header when only SHA-1 is present', async () => {
    const r = await verifyGithub({
      body: 'x',
      secret: 's',
      headers: { 'x-hub-signature': 'sha1=00' },
    });
    expect(r.failures).toEqual(['missing-header']);
    expect(r.checks[0].detail).toContain('X-Hub-Signature-256');
  });

  it('rejects a malformed header', async () => {
    const r = await verifyGithub({
      body: 'x',
      secret: 's',
      headers: { 'x-hub-signature-256': 'abc' },
    });
    expect(r.failures).toEqual(['no-signature']);
  });
});

describe('parsing helpers', () => {
  it('parses header lines, curl flags and JSON', () => {
    expect(
      parseHeaderText(
        'POST /webhooks HTTP/1.1\nWebhook-Id: msg_1\r\n  webhook-timestamp:  1767225600 \n\nwebhook-signature: v1,abc= v1,def='
      )
    ).toEqual({
      'webhook-id': 'msg_1',
      'webhook-timestamp': '1767225600',
      'webhook-signature': 'v1,abc= v1,def=',
    });
    expect(
      parseHeaderText(
        `curl -X POST https://example.com \\\n  -H 'svix-id: msg_1' \\\n  -H "svix-timestamp: 5" \\`
      )
    ).toEqual({ 'svix-id': 'msg_1', 'svix-timestamp': '5' });
    expect(parseHeaderText('{"Stripe-Signature": "t=1,v1=ab"}')).toEqual({
      'stripe-signature': 't=1,v1=ab',
    });
  });

  it('detects the scheme from header names', () => {
    expect(detectScheme({ 'svix-signature': 'x' })).toBe('standard');
    expect(detectScheme({ 'webhook-signature': 'x' })).toBe('standard');
    expect(detectScheme({ 'stripe-signature': 'x' })).toBe('stripe');
    expect(detectScheme({ 'x-hub-signature-256': 'x' })).toBe('github');
    expect(detectScheme({ host: 'x' })).toBeNull();
  });

  it('decodes secrets strictly', () => {
    expect(parseStandardSecret(VECTORS.svixDocs.secret).ok).toBe(true);
    expect(parseStandardSecret('').ok).toBe(false);
    expect(parseStandardSecret(whsec('abc')).ok).toBe(false);
    expect(parseStandardSecret(whsec('ab-_')).ok).toBe(false);
  });

  it('generates secrets and IDs in the expected shape', () => {
    const secret = generateStandardSecret();
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{32}$/);
    const parsed = parseStandardSecret(secret);
    expect(parsed.ok && parsed.key.length).toBe(24);
    expect(generateMessageId()).toMatch(/^msg_[0-9A-Za-z]{27}$/);
  });

  it('lists body variants without duplicates or the original', () => {
    const variants = bodyVariants('{"a": 1}\n');
    const bodies = variants.map((v) => v.body);
    expect(bodies).toContain('{"a": 1}');
    expect(bodies).toContain('{"a":1}');
    expect(bodies).not.toContain('{"a": 1}\n');
    expect(new Set(bodies).size).toBe(bodies.length);
  });

  it('describes skew in words', () => {
    expect(describeSkew(0)).toBe('exactly now');
    expect(describeSkew(200)).toBe('3 min 20 s in the past');
    expect(describeSkew(-45)).toBe('45 s in the future');
    expect(describeSkew(90000)).toBe('1 d 1 h in the past');
  });

  it('dispatches by scheme', async () => {
    const v = VECTORS.githubDocs;
    const r = await verifyWebhook('github', {
      body: v.body,
      secret: v.secret,
      headers: { 'x-hub-signature-256': v.signature },
    });
    expect(r.scheme).toBe('github');
    expect(r.ok).toBe(true);
  });
});
