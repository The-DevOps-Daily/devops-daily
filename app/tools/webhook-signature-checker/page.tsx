import Link from 'next/link';
import { ToolShell } from '@/components/tools/tool-shell';
import { WebhookSignatureChecker } from '@/components/tools/webhook-signature-checker';
import { buildToolMetadata } from '@/lib/tools';
import { sponsorHref, sponsors } from '@/lib/sponsors';

export const metadata = buildToolMetadata('webhook-signature-checker');

const linkClass = 'font-medium text-primary underline underline-offset-2';
const svix = sponsors.find((s) => s.name === 'Svix');

function Explainer() {
  return (
    <>
      <h3 className="mb-4 text-xl font-semibold">How a Standard Webhooks signature is checked</h3>
      <ol className="mb-6 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
        <li>
          Join the message ID, the timestamp and the raw body with dots:{' '}
          <code className="font-mono text-foreground">msg_123.1767225600.{'{"type":...}'}</code>.
        </li>
        <li>
          Take the secret, drop the <code className="font-mono">whsec_</code> prefix, and
          base64-decode the rest. Those bytes are the HMAC key.
        </li>
        <li>
          Compute HMAC-SHA256 of the joined string and base64-encode it. Prefix it with{' '}
          <code className="font-mono">v1,</code>.
        </li>
        <li>
          Accept the delivery if that value equals any of the space-separated values in{' '}
          <code className="font-mono">webhook-signature</code>, and the timestamp is within the
          window (5 minutes in the reference libraries).
        </li>
      </ol>
      <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
        Svix uses the same scheme with <code className="font-mono">svix-id</code>,{' '}
        <code className="font-mono">svix-timestamp</code> and{' '}
        <code className="font-mono">svix-signature</code> headers. The checker accepts both sets.
      </p>

      <h4 className="mb-2 text-sm font-semibold">Why verification fails</h4>
      <ul className="mb-6 space-y-2 text-sm text-muted-foreground">
        <li>
          <strong className="text-foreground">The body changed.</strong> The HMAC covers the exact
          bytes. Any change breaks it: <code className="font-mono">JSON.stringify</code> of the
          parsed JSON with different spacing, an added or removed trailing newline, or LF turned
          into CRLF. Read the raw body before any JSON middleware, such as{' '}
          <code className="font-mono">express.raw()</code> instead of{' '}
          <code className="font-mono">express.json()</code>. Text boxes in the browser turn CRLF
          into LF, so tick the CRLF option above for a body that used CRLF.
        </li>
        <li>
          <strong className="text-foreground">The secret is wrong.</strong> Each endpoint has its
          own secret. A rotated secret stops working after its grace period. Using the{' '}
          <code className="font-mono">whsec_</code> string as text instead of base64-decoding it
          gives a different key.
        </li>
        <li>
          <strong className="text-foreground">The timestamp is outside the window.</strong> The
          sender or receiver clock is off, the timestamp is in milliseconds, or you are testing with
          an old captured delivery. Turn off the window above to check old values.
        </li>
        <li>
          <strong className="text-foreground">Only the first signature is checked.</strong> During
          secret rotation the header carries several values. One match is enough.
        </li>
      </ul>

      <h4 className="mb-2 text-sm font-semibold">Constant-time comparison</h4>
      <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
        In your receiver, compare signatures with a constant-time function such as{' '}
        <code className="font-mono">crypto.timingSafeEqual</code> in Node or{' '}
        <code className="font-mono">hmac.compare_digest</code> in Python. A plain{' '}
        <code className="font-mono">==</code> can stop at the first wrong byte, and an attacker who
        measures that time can learn a valid signature byte by byte. This page uses a plain
        comparison because it runs in your browser on values you already have, so there is nothing
        to leak.
      </p>

      <h4 className="mb-2 text-sm font-semibold">Stripe and GitHub</h4>
      <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
        Stripe signs <code className="font-mono">timestamp.body</code> and sends{' '}
        <code className="font-mono">t=...,v1=&lt;hex&gt;</code> in{' '}
        <code className="font-mono">Stripe-Signature</code>. Its secret also starts with{' '}
        <code className="font-mono">whsec_</code>, but it is used as text, not decoded. GitHub signs
        only the body and sends <code className="font-mono">sha256=&lt;hex&gt;</code> in{' '}
        <code className="font-mono">X-Hub-Signature-256</code>. With no signed timestamp, a GitHub
        signature cannot tell a replay from a new delivery.
      </p>

      <div className="border-t border-border pt-5">
        <h4 className="mb-2 text-sm font-semibold">Further reading</h4>
        <p className="text-sm leading-relaxed text-muted-foreground">
          The{' '}
          <a
            href="https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md"
            className={linkClass}
            target="_blank"
            rel="noopener noreferrer"
          >
            Standard Webhooks spec
          </a>{' '}
          defines the scheme, and the{' '}
          <a
            href="https://docs.svix.com/receiving/verifying-payloads/how-manual"
            className={linkClass}
            target="_blank"
            rel="noopener noreferrer sponsored"
          >
            Svix docs
          </a>{' '}
          show how to verify by hand and with their libraries.{' '}
          {svix && (
            <>
              <a
                href={sponsorHref(svix, 'article')}
                className={linkClass}
                target="_blank"
                rel="noopener noreferrer sponsored"
              >
                Svix
              </a>{' '}
              sends webhooks with this scheme for you, including signing, retries and secret
              rotation.{' '}
            </>
          )}
          We tested ten providers&apos; schemes against replays, edited bodies and rotation in{' '}
          <Link href="/posts/webhook-signature-verification-tested" className={linkClass}>
            Webhook Signature Verification: Svix vs 9 APIs, Tested
          </Link>
          . To set up a receiver end to end, read{' '}
          <Link
            href="/posts/reliable-webhook-delivery-retries-signatures-idempotency"
            className={linkClass}
          >
            what it takes to deliver a webhook in production
          </Link>{' '}
          or the{' '}
          <Link href="/guides/cryptography-essentials/02-hashing" className={linkClass}>
            hashing and HMAC guide
          </Link>
          .
        </p>
      </div>
    </>
  );
}

export default function WebhookSignatureCheckerPage() {
  return (
    <ToolShell slug="webhook-signature-checker" explainer={<Explainer />}>
      <WebhookSignatureChecker />
    </ToolShell>
  );
}
