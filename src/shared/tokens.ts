export const COUNT_TOKENS = ['<subs_total>', '<subs_today>', '<subs_stream>'] as const;
export const LAST_TOKENS = ['<last_event>', '<last_name>', '<last_amount>', '<last_months>'] as const;
const LIVE_TOKENS = [...COUNT_TOKENS, ...LAST_TOKENS] as const;

export type CountToken = (typeof COUNT_TOKENS)[number];
export type LastToken = (typeof LAST_TOKENS)[number];
export type LiveToken = (typeof LIVE_TOKENS)[number];

export type LiveValues = Record<LiveToken, string | number>;

const TOKEN_PATTERN = /<(?:subs_(?:total|today|stream)|last_(?:event|name|amount|months))>/g;

export const emptyValues = (): LiveValues => Object.fromEntries(LIVE_TOKENS.map(token => [token, '—'])) as LiveValues;

const formatValue = (value: string | number): string => (typeof value === 'number' ? value.toLocaleString('en-US') : value);

export const replaceTokens = (text: string, values: LiveValues): string =>
  text.replace(TOKEN_PATTERN, token => formatValue(values[token as LiveToken]));

export const usesCounts = (text: string): boolean => COUNT_TOKENS.some(token => text.includes(token));
export const usesLatest = (text: string): boolean => LAST_TOKENS.some(token => text.includes(token));
export const usesLive = (text: string): boolean => usesCounts(text) || usesLatest(text);
