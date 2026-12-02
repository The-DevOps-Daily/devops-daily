import saved from './pricing.json';

// DevOps Daily Pro plans and prices, as GET /api/pricing on the learning app
// answers them. scripts/fetch-pro-pricing.ts refreshes pricing.json from there
// at the start of every build, so /pro and the menu badge follow the app; when
// the call fails the build keeps the committed copy.

export interface Price {
  full: number;
  price: number;
}

export interface ProPricing {
  currency: string;
  offer: { label: string; note: string; percentOff: number; whileSubscribed: boolean } | null;
  plans: {
    free: { price: number; features: string[] };
    pro: {
      monthly: Price;
      annual: { perMonth: Price; perYear: Price };
      annualNote: string;
      features: string[];
    };
    team: { perSeatMonth: Price; features: string[] };
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 10_000;

const isPrice = (value: unknown): value is Price =>
  isObject(value) && isAmount(value.full) && isAmount(value.price) && value.price <= value.full;

const isText = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= 20 &&
  value.every((item) => isText(item));

function isOffer(value: unknown): value is NonNullable<ProPricing['offer']> {
  return (
    isObject(value) &&
    isText(value.label, 40) &&
    isText(value.note, 80) &&
    isAmount(value.percentOff) &&
    value.percentOff > 0 &&
    value.percentOff < 100 &&
    typeof value.whileSubscribed === 'boolean'
  );
}

/** The answer when it has the expected shape, keeping only the known fields; otherwise null. */
export function parsePricing(raw: unknown): ProPricing | null {
  if (!isObject(raw) || !isText(raw.currency, 8) || !isObject(raw.plans)) return null;
  if (raw.offer !== null && !isOffer(raw.offer)) return null;
  const { free, pro, team } = raw.plans;
  if (!isObject(free) || !isAmount(free.price) || !isList(free.features)) return null;
  if (!isObject(pro) || !isPrice(pro.monthly) || !isObject(pro.annual)) return null;
  if (!isPrice(pro.annual.perMonth) || !isPrice(pro.annual.perYear)) return null;
  if (!isText(pro.annualNote, 40) || !isList(pro.features)) return null;
  if (!isObject(team) || !isPrice(team.perSeatMonth) || !isList(team.features)) return null;
  const offer = raw.offer as ProPricing['offer'];
  return {
    currency: raw.currency,
    offer: offer && {
      label: offer.label,
      note: offer.note,
      percentOff: offer.percentOff,
      whileSubscribed: offer.whileSubscribed,
    },
    plans: {
      free: { price: free.price, features: free.features },
      pro: {
        monthly: pro.monthly,
        annual: { perMonth: pro.annual.perMonth, perYear: pro.annual.perYear },
        annualNote: pro.annualNote,
        features: pro.features,
      },
      team: { perSeatMonth: team.perSeatMonth, features: team.features },
    },
  };
}

/** The prices this build uses. An unreadable file means no offer and no badge, never a broken page. */
export const PRO_PRICING: ProPricing | null = parsePricing(saved);

/** The badge on the "Pro" menu item: the offer while it runs, nothing otherwise. */
export const proNavBadge = (pricing: ProPricing | null = PRO_PRICING): string | undefined =>
  pricing?.offer?.label;

/** "$9.50", "$19", "$0". */
export const money = (amount: number) => `$${amount.toFixed(2).replace(/\.00$/, '')}`;
