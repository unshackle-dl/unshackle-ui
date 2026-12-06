// Request/response helpers shared by the tracking and browse routes.

/** Error bodies use `error`, the same key the unshackle API uses, so errorMessage() reads them. */
export function fail(status: number, error: string): Response {
	return Response.json({ error }, { status });
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * A 403 or 415 for a write another site's page made the browser send, else null. Any page can
 * send a CORS-simple text/plain POST here, and the tracking routes act on it with the server's
 * API key. Requests with neither Sec-Fetch-Site nor Origin (curl, scripts) pass. Hand-rolled
 * rather than TanStack's createCsrfMiddleware, whose defaults refuse curl, compare Origin by
 * scheme too and have no Content-Type check. Run on every request by src/start.ts.
 */
export function refuseCrossSiteWrite(request: Request): Response | null {
	// Every path, not just /api/*: the router matches /API/tracking and /%61pi/tracking too,
	// and nothing outside /api/* accepts a write (no server functions, SSR pages are GET).
	if (!UNSAFE.has(request.method)) return null;

	const site = request.headers.get('Sec-Fetch-Site');
	const origin = request.headers.get('Origin');
	// Origin is compared by host only, so https://host behind a TLS-terminating proxy that
	// forwards plain http still matches. `null` (sandboxed frames, file://) never does.
	const crossSite =
		site != null
			? site !== 'same-origin' && site !== 'none'
			: origin != null && URL.parse(origin)?.host !== new URL(request.url).host;
	if (crossSite) return fail(403, 'Cross-site writes to this API are refused.');

	// A cross-site form or no-cors fetch cannot send application/json without a preflight, so
	// requiring it shuts the CORS-simple route even in a browser that sends neither header.
	const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
	if (request.method !== 'DELETE' && type !== 'application/json')
		return fail(415, 'Content-Type must be application/json.');
	return null;
}

/** Parsed JSON object body, or null when the body is absent or not a JSON object. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
	try {
		const body = await request.json();
		if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
		return body as Record<string, unknown>;
	} catch {
		return null;
	}
}

/** A non-empty trimmed string, or null. */
export function str(v: unknown): string | null {
	return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** Uppercased 2-letter `country` query param (default US), or null when malformed. */
export function countryParam(request: Request): string | null {
	const c = (new URL(request.url).searchParams.get('country') || 'US').toUpperCase();
	return /^[A-Z]{2}$/.test(c) ? c : null;
}
