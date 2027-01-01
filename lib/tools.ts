import {
  Network,
  KeyRound,
  Binary,
  Fingerprint,
  Clock,
  Container,
  CalendarClock,
  Hash,
  Webhook,
  type LucideIcon,
} from 'lucide-react';

export interface ToolFaq {
  question: string;
  answer: string;
}

export interface Tool {
  slug: string;
  title: string;
  shortTitle: string;
  description: string;
  /** Tagline shown on tool pages under the title */
  tagline: string;
  icon: LucideIcon;
  /** Search keywords so the tool shows up for common queries */
  keywords: string[];
  /** Category used for grouping on the index page */
  category: 'networking' | 'encoding' | 'security' | 'scheduling' | 'kubernetes';
  /** Related content slugs for cross-linking on the tool result */
  relatedPosts?: string[];
  relatedSimulators?: string[];
  /** FAQ emitted as FAQPage schema for AI search / Google rich results */
  faqs?: ToolFaq[];
  /** A tool a sponsor paid for: its name in lib/sponsors.ts and its go.devops-daily.com campaign. */
  sponsor?: { name: string; campaign: string };
}

export const TOOLS: Tool[] = [
  {
    slug: 'cidr-calculator',
    title: 'CIDR Subnet Calculator',
    shortTitle: 'CIDR Calculator',
    description:
      'CIDR subnet calculator: parse a CIDR block to get network range, subnet mask, broadcast address, usable IPs, and check whether an IP belongs to the network.',
    tagline: 'Parse CIDR blocks, compute ranges, split into smaller subnets, and check whether an IP lives inside a network.',
    icon: Network,
    keywords: ['cidr', 'subnet', 'ip', 'vpc', 'networking', 'calculator'],
    category: 'networking',
    relatedSimulators: ['aws-vpc-simulator', 'packet-journey', 'dns-simulator'],
    faqs: [
      {
        question: 'What does /24 mean in CIDR?',
        answer:
          'A /24 CIDR block has 24 bits of network prefix, leaving 8 bits for hosts. That gives 256 total addresses, of which 254 are usable (the first is the network address, the last is broadcast).',
      },
      {
        question: 'How many usable IP addresses does a /16 have?',
        answer:
          'A /16 has 2^16 = 65,536 total addresses. Subtracting the network and broadcast addresses leaves 65,534 usable host addresses. AWS VPCs commonly use /16 as the VPC CIDR.',
      },
      {
        question: 'Can I split a CIDR block into smaller subnets?',
        answer:
          'Yes. Use the subnet splitter on this page to divide a parent CIDR into equal-sized children. For example, a /16 can be split into 4 /18 subnets, 16 /20 subnets, and so on.',
      },
      {
        question: 'How do I check if an IP is inside a CIDR range?',
        answer:
          'Enter the CIDR block, then paste the IP into the checker. The tool bit-masks the IP with the subnet mask and compares it to the network address to confirm inclusion.',
      },
    ],
  },
  {
    slug: 'jwt-decoder',
    title: 'JWT Decoder',
    shortTitle: 'JWT Decoder',
    description:
      'JWT decoder that parses the header, payload, and signature in your browser. Shows human-readable expiry and issued-at, with no token sent to any server.',
    tagline: 'Inspect any JWT in your browser. Nothing is sent to a server.',
    icon: KeyRound,
    keywords: ['jwt', 'json web token', 'decode', 'oauth', 'security'],
    category: 'security',
    relatedSimulators: ['ssl-tls-handshake'],
    faqs: [
      {
        question: 'Does this decoder send my JWT to a server?',
        answer:
          'No. Decoding happens entirely in your browser using base64url decoding. Nothing is transmitted.',
      },
      {
        question: 'Can a JWT be decoded without the secret?',
        answer:
          'Yes. JWT payloads are base64url-encoded, not encrypted. Anyone with the token can read its header and payload. The signature requires the secret to verify, not to read.',
      },
      {
        question: 'What do iat and exp mean?',
        answer:
          '`iat` is the issued-at timestamp (UNIX seconds). `exp` is the expiration timestamp. Both should be integers. This decoder shows them in ISO format plus a relative "N minutes ago" or "in N minutes" indicator.',
      },
      {
        question: 'Why should I never put secrets in a JWT?',
        answer:
          'The payload is not encrypted, just encoded. Anyone who intercepts the token can read every claim. If you need confidentiality, encrypt the payload (JWE) or use opaque tokens.',
      },
    ],
  },
  {
    slug: 'base64',
    title: 'Base64 and URL Encoder / Decoder',
    shortTitle: 'Base64 / URL',
    description:
      'Encode or decode base64 and URL-safe strings. Handy for secrets, Kubernetes manifests, and API debugging.',
    tagline: 'Encode or decode base64 and URL strings in real time.',
    icon: Binary,
    keywords: ['base64', 'encode', 'decode', 'url encode', 'kubernetes secret'],
    category: 'encoding',
    faqs: [
      {
        question: 'Is base64 encryption?',
        answer:
          'No. Base64 is an encoding, not a cipher. It is trivially reversible. Never use base64 alone to hide secret data.',
      },
      {
        question: 'Why are Kubernetes Secrets base64-encoded?',
        answer:
          'So binary data can round-trip through YAML, which is text. It is not a security feature. Anyone with read access to the Secret can base64-decode the value.',
      },
      {
        question: 'What is the difference between base64 and URL encoding?',
        answer:
          'Base64 turns arbitrary bytes into 64 printable characters (A-Z, a-z, 0-9, +, /). URL encoding (percent-encoding) escapes characters that would otherwise have special meaning in a URL.',
      },
    ],
  },
  {
    slug: 'uuid-generator',
    title: 'UUID and Secret Generator',
    shortTitle: 'UUID / Secret',
    description:
      'Generate UUIDs (v4, v7), random hex tokens, and base64 secrets suitable for Kubernetes secrets or API keys.',
    tagline: 'Cryptographically secure random identifiers and secrets, generated in your browser.',
    icon: Fingerprint,
    keywords: ['uuid', 'guid', 'secret', 'token', 'random', 'generator'],
    category: 'security',
    faqs: [
      {
        question: 'What is the difference between UUID v4 and UUID v7?',
        answer:
          'UUID v4 is fully random. UUID v7 embeds a millisecond timestamp in the first bytes, so IDs sort by creation time. v7 is the better choice for database primary keys because it avoids the B-tree index fragmentation that v4 causes.',
      },
      {
        question: 'Are these UUIDs cryptographically secure?',
        answer:
          'Yes. All values are generated with the browser Web Crypto API (crypto.getRandomValues). You should still not use a browser tool to mint secrets that require hardware-backed randomness (HSM).',
      },
      {
        question: 'How do I put this into a Kubernetes Secret?',
        answer:
          'Use the "Kube Secret" format. It generates 32 random bytes and base64-encodes them, ready to paste into the data field of a Secret manifest.',
      },
    ],
  },
  {
    slug: 'cron-parser',
    title: 'Cron Expression Parser',
    shortTitle: 'Cron Parser',
    description:
      'Cron expression parser that translates schedules into plain English and previews the next 5 run times in your local timezone. Validates 5 and 6-field syntax.',
    tagline: 'Decode cron expressions with the next 5 run times, in your local timezone.',
    icon: Clock,
    keywords: ['cron', 'crontab', 'schedule', 'kubernetes cronjob'],
    category: 'scheduling',
    faqs: [
      {
        question: 'What does * * * * * mean?',
        answer:
          'Every minute of every hour of every day. The five fields are minute, hour, day-of-month, month, day-of-week. An asterisk in any field means "any value".',
      },
      {
        question: 'How do I run a job every 15 minutes?',
        answer:
          'Use `*/15 * * * *`. The slash introduces a step value; `*/15` means every 15 minutes starting at minute 0.',
      },
      {
        question: 'What timezone do the next run times use?',
        answer:
          'Your local timezone, as reported by the browser. If your server runs cron in UTC, remember to adjust mentally before scheduling.',
      },
      {
        question: 'Are @daily and 0 0 * * * the same?',
        answer:
          'Yes. `@daily` and `@midnight` are shortcuts for `0 0 * * *`. This parser expands them automatically when computing the next run times.',
      },
    ],
  },
  {
    slug: 'k8s-resources',
    title: 'Kubernetes Resource Calculator',
    shortTitle: 'K8s Resources',
    description:
      'Size CPU and memory requests / limits for a Pod based on workload characteristics, replicas, and headroom.',
    tagline: 'Plan Kubernetes requests and limits without guessing. See node-fit, cluster totals, and recommended burst.',
    icon: Container,
    keywords: [
      'kubernetes',
      'k8s',
      'memory calculator',
      'cpu',
      'request',
      'limit',
      'pod',
      'sizing',
    ],
    category: 'kubernetes',
    relatedSimulators: ['k8s-scheduler', 'scaling-simulator'],
    faqs: [
      {
        question: 'What is the difference between requests and limits?',
        answer:
          'Requests are what Kubernetes guarantees a container. The scheduler uses them to place Pods on nodes. Limits are the hard ceiling; exceeding them for CPU causes throttling, for memory causes an OOMKill.',
      },
      {
        question: 'Should I set CPU limits?',
        answer:
          'This is debated. CPU limits cause throttling under load, which can hurt latency even when the node has spare capacity. Many teams set CPU requests but leave limits off. This calculator defaults to a limit for safety but lets you unset it.',
      },
      {
        question: 'What headroom should I use?',
        answer:
          'A common rule of thumb is 25-50% headroom over measured peak usage. The calculator lets you set a multiplier so you can size from real metrics and add buffer explicitly.',
      },
    ],
  },
  {
    slug: 'yaml-json-formatter',
    title: 'YAML / JSON Formatter and Linter',
    shortTitle: 'YAML / JSON',
    description:
      'Paste YAML or JSON to validate, pretty-print, and convert between the two. Runs entirely in your browser.',
    tagline: 'Validate, format, and convert YAML and JSON. Browser-only.',
    icon: Binary,
    keywords: ['yaml', 'json', 'format', 'lint', 'validator', 'converter'],
    category: 'encoding',
    faqs: [
      {
        question: 'Can I convert JSON to YAML and back?',
        answer:
          'Yes. Pick the target format and the tool will validate the input first, then emit a pretty-printed version in the other format.',
      },
      {
        question: 'Does this support YAML anchors or multi-document streams?',
        answer:
          'It supports standard YAML 1.2 features via js-yaml. Multi-document YAML (--- separators) is parsed; only the first document is converted to JSON (JSON cannot represent multiple root documents).',
      },
      {
        question: 'Is my data sent anywhere?',
        answer:
          'No. Parsing and formatting happen entirely in your browser.',
      },
    ],
  },
  {
    slug: 'timestamp-converter',
    title: 'Unix Timestamp Converter',
    shortTitle: 'Timestamp',
    description:
      'Convert Unix epoch timestamps to and from human-readable dates. Auto-detects seconds vs milliseconds, shows UTC, local time, ISO 8601, and relative time. Runs entirely in your browser.',
    tagline: 'Epoch to date and back. UTC, local, ISO 8601, and relative time, with a live clock.',
    icon: CalendarClock,
    keywords: [
      'unix timestamp',
      'epoch',
      'time converter',
      'epoch to date',
      'date to epoch',
      'iso 8601',
      'utc',
      'date +%s',
    ],
    category: 'scheduling',
    relatedPosts: [],
    faqs: [
      {
        question: 'What is a Unix timestamp?',
        answer:
          'The number of seconds since 1970-01-01 00:00:00 UTC (the Unix epoch), ignoring leap seconds. It is the standard way computers store a point in time. `date +%s` prints the current one.',
      },
      {
        question: 'Seconds or milliseconds?',
        answer:
          'Unix tools use seconds (10 digits until the year 2286). JavaScript, Java, and many APIs use milliseconds (13 digits). This tool auto-detects which you pasted by its length and tells you which it assumed.',
      },
      {
        question: 'What is the year 2038 problem?',
        answer:
          'A signed 32-bit timestamp overflows on 2038-01-19 03:14:07 UTC. Systems still storing time in a 32-bit int will wrap to a negative number. The fix is 64-bit time, which most modern systems already use.',
      },
      {
        question: 'Is my input sent to a server?',
        answer: 'No. All conversion happens locally in your browser.',
      },
    ],
  },
  {
    slug: 'hash-generator',
    title: 'Hash and Checksum Generator',
    shortTitle: 'Hash / Checksum',
    description:
      'Generate MD5, SHA-1, SHA-256, SHA-384, and SHA-512 hashes of text or a file, and verify a download against an expected checksum. Runs entirely in your browser.',
    tagline: 'MD5 / SHA hashes of text or a file, plus a checksum verifier. Browser-only.',
    icon: Hash,
    keywords: [
      'hash',
      'checksum',
      'md5',
      'sha256',
      'sha-256',
      'sha1',
      'sha512',
      'sha256sum',
      'file integrity',
      'verify download',
    ],
    category: 'security',
    relatedPosts: [],
    faqs: [
      {
        question: 'Which hash should I use?',
        answer:
          'Use SHA-256 for integrity and checksums; it is the modern default (`sha256sum`). MD5 and SHA-1 are broken for security (collisions are practical) but still appear on download pages, so they are here for verification, not for protecting anything.',
      },
      {
        question: 'Can I verify a downloaded file?',
        answer:
          'Yes. Drop the file in, pick the algorithm the project publishes, and paste their expected checksum into the verify box. The tool highlights a match or mismatch. The file is read locally and never uploaded.',
      },
      {
        question: 'Is a hash the same as encryption?',
        answer:
          'No. Hashing is one-way: you cannot recover the input from the hash. Encryption is reversible with a key. Hashes are for integrity and fingerprints; never use a raw hash to store passwords (use bcrypt/argon2 instead).',
      },
      {
        question: 'Is my data uploaded anywhere?',
        answer:
          'No. SHA hashing uses the browser Web Crypto API and MD5 runs in JavaScript, both locally. Nothing leaves your machine.',
      },
    ],
  },
  {
    slug: 'webhook-signature-checker',
    title: 'Webhook Signature Checker (Svix and Standard Webhooks)',
    shortTitle: 'Webhook Signatures',
    description:
      'Check Svix and Standard Webhooks signatures in your browser, plus Stripe and GitHub. See which part failed: secret, body, timestamp or signature.',
    tagline:
      'Paste the headers, raw body and secret of a delivery to see if the signature is valid, and if not, why.',
    icon: Webhook,
    keywords: [
      'webhook signature',
      'verify webhook',
      'svix',
      'standard webhooks',
      'webhook-signature',
      'whsec',
      'hmac',
      'stripe-signature',
      'x-hub-signature-256',
      'webhook security',
    ],
    category: 'security',
    relatedSimulators: ['webhook-delivery-simulator'],
    sponsor: { name: 'Svix', campaign: 'svix' },
    faqs: [
      {
        question: 'Is my webhook secret sent to a server?',
        answer:
          'No. The page computes the HMAC with the Web Crypto API in your browser. The secret, body and headers never leave the page. Still, prefer test secrets over production ones in any web tool.',
      },
      {
        question: 'How is a Standard Webhooks or Svix signature computed?',
        answer:
          'HMAC-SHA256 over `webhook-id.webhook-timestamp.body`, keyed with the base64-decoded part of the `whsec_` secret, then base64-encoded and sent as `v1,<signature>` in `webhook-signature`. Svix sends the same values in `svix-id`, `svix-timestamp` and `svix-signature`.',
      },
      {
        question: 'Why does verification fail after I parse the JSON?',
        answer:
          'The signature covers the exact bytes that were sent. `JSON.stringify(JSON.parse(body))` can change whitespace, key order or number formatting, so the HMAC no longer matches. Verify the raw body first, then parse it.',
      },
      {
        question: 'Why does the signature header contain more than one value?',
        answer:
          'During secret rotation the sender signs with the old and the new secret and sends both, separated by spaces. A receiver accepts the delivery if any one of them matches.',
      },
      {
        question: 'What timestamp tolerance should I use?',
        answer:
          "The Standard Webhooks and Svix libraries reject a timestamp more than 5 minutes in the past or the future. Stripe's Node library also uses 5 minutes but only rejects old timestamps. A window stops a captured delivery from being replayed later, but not inside the window: for that, store the message ID and skip deliveries you already processed.",
      },
    ],
  },
];

export function getToolBySlug(slug: string): Tool | undefined {
  return TOOLS.find((t) => t.slug === slug);
}

/**
 * Build Next.js Metadata for a tool page. Keeps title / description /
 * canonical / OG / Twitter image consistent across all tools so adding a
 * new one only requires writing the page body.
 */
export function buildToolMetadata(slug: string) {
  const tool = getToolBySlug(slug);
  if (!tool) {
    return { title: 'Tool | DevOps Daily' };
  }
  const imagePath = `/images/tools/${tool.slug}.jpg`;
  return {
    title: `${tool.title} | DevOps Daily`,
    description: tool.description,
    alternates: { canonical: `/tools/${tool.slug}` },
    openGraph: {
      title: tool.title,
      description: tool.tagline,
      url: `/tools/${tool.slug}`,
      type: 'website' as const,
      images: [
        {
          url: imagePath,
          width: 1200,
          height: 630,
          alt: tool.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image' as const,
      title: tool.title,
      description: tool.tagline,
      images: [imagePath],
    },
  };
}

export const CATEGORY_LABEL: Record<Tool['category'], string> = {
  networking: 'Networking',
  encoding: 'Encoding',
  security: 'Security',
  scheduling: 'Scheduling',
  kubernetes: 'Kubernetes',
};
