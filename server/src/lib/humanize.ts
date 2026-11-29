/**
 * Post-processing + readable labels for AI output.
 * The model sometimes echoes internal field names (doseBefore_ug, two_wheeler, ...) back into user-facing text.
 * Numbers are never changed here — only the identifier tokens around them are removed or turned into words.
 */

const KNOWN: Record<string, string> = {
  two_wheeler: 'two-wheeler',
  two_ev: 'electric two-wheeler',
  recommendedCADR_m3_per_h: 'recommended CADR',
  recommendedCadr: 'recommended CADR',
  outdoorPm2_5: 'outdoor PM2.5',
  outdoorUsAqi: 'outdoor US AQI',
  usAqi: 'US AQI',
  pm2_5: 'PM2.5',
  pm10: 'PM10',
  roomAreaM2: 'room area',
  roomVolumeM3: 'room volume',
  targetACH: 'target ACH',
};

// camelCase (optionally with _suffix) or snake_case identifiers
const IDENT = /\b(?:[a-z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+(?:_[A-Za-z0-9]+)*|[a-z0-9]+(?:_[A-Za-z0-9]+)+)\b/g;
// "(doseBefore_ug 48.38 µg)", "(reductionPercent 95)", "(co2Avoided_g 430)"
const PAREN_IDENT_NUM =
  /\s*\(\s*(?:[a-z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+(?:_[A-Za-z0-9]+)*|[a-z0-9]+(?:_[A-Za-z0-9]+)+)\s*[:=]?\s*[-+]?\d[\d.,]*\s*[%A-Za-zµ³²/]*\s*\)/g;

function wordsOf(token: string): string {
  return token
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
}

export function cleanAiText(input: string): string {
  if (!input) return input;
  let t = input.replace(PAREN_IDENT_NUM, '');
  t = t.replace(IDENT, (m) => KNOWN[m] ?? wordsOf(m));
  // single-asterisk / underscore emphasis is not rendered by the app; keep **bold** only
  t = t.replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, '$1$2');
  return t.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

// enum-valued keys that must stay machine-readable
const SKIP_KEYS = new Set([
  'overallRisk', 'impact', 'effort', 'cost', 'category', 'difficulty', 'priority', 'icon', 'day', 'date', 'generatedAt',
]);

/** Recursively clean every free-text string in an AI result (leaves enum fields and numbers alone). */
export function cleanDeep<T>(value: T, key = ''): T {
  if (typeof value === 'string') return (SKIP_KEYS.has(key) ? value : cleanAiText(value)) as any;
  if (Array.isArray(value)) return value.map((v) => cleanDeep(v, key)) as any;
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(value as any)) out[k] = cleanDeep(v, k);
    return out;
  }
  return value;
}

// ---- readable labels for profile enums (what the model sees and may repeat) ----
const COMMUTE: Record<string, string> = {
  walk: 'walking', bike: 'bicycle', bus: 'bus', metro: 'metro', car: 'car',
  two_wheeler: 'petrol two-wheeler (motorbike/scooter)', wfh: 'working from home',
};
const FUEL: Record<string, string> = { lpg: 'LPG', induction: 'induction/electric', biomass: 'wood/dung/coal', other: 'other fuel' };
const VEHICLE: Record<string, string> = { petrol: 'petrol vehicle', diesel: 'diesel vehicle', ev: 'electric vehicle', cng: 'CNG vehicle', none: 'no vehicle owned' };
const WINDOWS: Record<string, string> = { sealed: 'well-sealed', standard: 'standard', open: 'often open / leaky' };
const MASK: Record<string, string> = { none: 'no mask', cloth: 'cloth mask', surgical: 'surgical mask', n95: 'N95/FFP2 mask' };

export const label = {
  commute: (v?: string) => (v && COMMUTE[v]) || v,
  fuel: (v?: string) => (v && FUEL[v]) || v,
  vehicle: (v?: string) => (v && VEHICLE[v]) || v,
  windows: (v?: string) => (v && WINDOWS[v]) || v,
  mask: (v?: string) => (v && MASK[v]) || v,
};

/** Exact-match labels for the short "current"/"alternative" fields of the Alternatives route. */
const ALT_LABELS: Record<string, string> = {
  lpg: 'LPG stove', none: 'No vehicle', induction: 'Induction stove', biomass: 'Wood/dung/coal stove',
  two_wheeler: 'Petrol two-wheeler', two_ev: 'Electric two-wheeler', ev: 'Electric vehicle', cng: 'CNG vehicle',
  petrol: 'Petrol vehicle', diesel: 'Diesel vehicle', metro: 'Metro', bus: 'Bus', walk: 'Walking', bike: 'Bicycle', car: 'Car', wfh: 'Working from home',
};
export const altLabel = (s: string) => {
  const k = s.trim().toLowerCase();
  if (ALT_LABELS[k]) return ALT_LABELS[k];
  return cleanAiText(s).replace(/^./, (c) => c.toUpperCase());
};

/** Deterministic wording for boundary-layer height — same thresholds as the dashboard card. */
export const blhNote = (m?: number | null) =>
  m == null ? null : m < 500 ? 'shallow — traps pollution near the ground' : m < 1000 ? 'moderate mixing' : 'deep — normally disperses pollution';
