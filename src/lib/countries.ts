export type CountryOption = {
  code: string;
  name: string;
  flag: string;
};

export const TIER_1_CODES = ['US', 'GB', 'CA', 'AU', 'NZ'] as const;
export const EU_TOP_CODES = ['DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'NO'] as const;

const EXCLUDED_REGION_CODES = new Set([
  // Legacy / deprecated aliases superseded by active ISO-3166-1 alpha-2 codes
  'AN',
  'BU',
  'CS',
  'DD',
  'DY',
  'FX',
  'HV',
  'NH',
  'RH',
  'SU',
  'TP',
  'UK',
  'VD',
  'YD',
  'YU',
  'ZR',
  // Exceptional / reserved / supranational / pseudo region codes
  'AC',
  'CP',
  'CQ',
  'DG',
  'EA',
  'EU',
  'EZ',
  'IC',
  'QO',
  'TA',
  'UN',
  'XA',
  'XB',
  'ZZ',
]);

function isoToFlag(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '🌍';
  return upper.replace(/[A-Z]/g, (ch) =>
    String.fromCodePoint(127397 + ch.charCodeAt(0)),
  );
}

function buildAllCountries(): CountryOption[] {
  let displayNames: Intl.DisplayNames | null = null;
  try {
    displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    displayNames = null;
  }

  const list: CountryOption[] = [];

  if (displayNames) {
    for (let i = 65; i <= 90; i += 1) {
      for (let j = 65; j <= 90; j += 1) {
        const code = String.fromCharCode(i, j);
        if (EXCLUDED_REGION_CODES.has(code)) continue;
        const name = displayNames.of(code);
        if (!name || name === code || name === 'Unknown Region') continue;
        list.push({
          code,
          name,
          flag: isoToFlag(code),
        });
      }
    }
  }

  // Fallback safeguard if an environment lacks Intl.DisplayNames region data
  if (list.length === 0) {
    const fallbackCodes = [
      'US',
      'GB',
      'CA',
      'AU',
      'NZ',
      'DE',
      'FR',
      'NL',
      'ES',
      'IT',
      'SE',
      'NO',
      'SO',
      'KE',
      'NG',
      'IN',
      'BR',
      'AE',
      'SA',
    ];
    for (const code of fallbackCodes) {
      list.push({ code, name: code, flag: isoToFlag(code) });
    }
  }

  return list.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export const ALL_COUNTRIES: CountryOption[] = buildAllCountries();

const COUNTRY_MAP = new Map<string, CountryOption>(
  ALL_COUNTRIES.map((country) => [country.code, country]),
);

export function getCountryOption(code: string): CountryOption | undefined {
  return COUNTRY_MAP.get(code.trim().toUpperCase());
}

export function getCountryFlag(code: string): string {
  const normalized = code.trim();
  if (!normalized || /^(international|global)$/i.test(normalized)) {
    return '🌍';
  }
  return COUNTRY_MAP.get(normalized.toUpperCase())?.flag ?? isoToFlag(normalized);
}

export function getCountryName(code: string): string {
  const normalized = code.trim();
  if (!normalized || /^(international|global)$/i.test(normalized)) {
    return 'International';
  }
  const upper = normalized.toUpperCase();
  return COUNTRY_MAP.get(upper)?.name ?? upper;
}

export function normalizeSelectedCountries(
  raw: string[] | string | null | undefined,
): string[] {
  if (!raw) return ['International'];

  const tokens = Array.isArray(raw)
    ? raw.map((item) => String(item ?? '').trim())
    : String(raw)
        .split(/[,\n]+/)
        .map((item) => item.trim());

  const nonEmpty = tokens.filter(Boolean);
  if (nonEmpty.length === 0) return ['International'];

  if (nonEmpty.some((item) => /^(international|global)$/i.test(item))) {
    return ['International'];
  }

  const seen = new Set<string>();
  const codes: string[] = [];
  for (const token of nonEmpty) {
    const upper = token.toUpperCase();
    if (/^[A-Z]{2}$/.test(upper) && !seen.has(upper)) {
      seen.add(upper);
      codes.push(upper);
    }
  }

  return codes.length > 0 ? codes : ['International'];
}

export function isInternationalSelection(
  raw: string[] | string | null | undefined,
): boolean {
  const normalized = normalizeSelectedCountries(raw);
  return normalized.length === 1 && normalized[0] === 'International';
}

export function formatCountryLabel(code: string): string {
  const normalized = code.trim();
  if (!normalized || /^(international|global)$/i.test(normalized)) {
    return '🌍 International';
  }
  const upper = normalized.toUpperCase();
  const option = COUNTRY_MAP.get(upper);
  if (option) {
    return `${option.flag} ${option.name} (${option.code})`;
  }
  return `${isoToFlag(upper)} ${upper}`;
}
