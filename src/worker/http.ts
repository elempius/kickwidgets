export const json = (value: unknown, status = 200): Response => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

const REQUEST_TIMEOUT_MS = 5000;

export const timed = (): AbortSignal => AbortSignal.timeout(REQUEST_TIMEOUT_MS);
