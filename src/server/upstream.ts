// The server's own unshackle REST client.
//
// A deliberate duplication of src/lib/api/client.ts, NOT a refactor of it: that module
// resolves its base URL through $lib/config → $lib/store, which is React and localStorage,
// and pulling it in here would drag both into the server bundle. The response *types* are
// shared, because those are the same wire format.
//
// Only what the poller needs lives here: list-titles for detection, history for the
// download→seen correlation.
import type { HistoryResponse, Title } from '$lib/api/types';
import { apiHost, config, settingSources } from './config';

/**
 * The deadline on every upstream call, headers and body together. Long, because a
 * list-titles call on a remote service can sit on an interactive login for minutes before
 * it answers (see the signal note on listTitles in src/lib/api/client.ts). Just under five
 * minutes, because Node's fetch already gives up after 300 s without response headers
 * (undici's default headersTimeout), so nothing longer could ever succeed, and this one
 * firing first is what lets the message say the API was slow rather than unreachable.
 * The abort is client-side only: the serve may finish a listing nobody waits for.
 */
export const UPSTREAM_TIMEOUT_MS = 270_000;

export class UpstreamError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
		this.name = 'UpstreamError';
	}
}

/**
 * Turn a thrown value into a string fit for a record's `last_error`. The message alone,
 * without the "Error: " prefix String() adds, because this text is shown to the user as-is.
 */
export function upstreamMessage(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		...((init?.headers as Record<string, string>) ?? {})
	};
	if (config.apiKey) headers['X-Secret-Key'] = config.apiKey;

	const signal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
	// Host only: this text becomes last_error and the webhook payload, and the URL can
	// carry credentials.
	const tooSlow = () =>
		new UpstreamError(
			0,
			`The API at ${apiHost()} did not answer within ${UPSTREAM_TIMEOUT_MS / 1000} seconds.`
		);

	let res: Response;
	try {
		res = await fetch(`${config.apiUrl}${path}`, { ...init, headers, signal });
	} catch {
		if (signal.aborted) throw tooSlow();
		// Names the server-side setting, never the browser's Settings page, which the
		// server does not read.
		const setting =
			settingSources().apiUrl === 'web' ? 'the API URL on the Tracking page' : 'UNSHACKLE_API_URL';
		throw new UpstreamError(0, `Cannot reach the API at ${apiHost()}. Check ${setting}.`);
	}

	if (!res.ok) {
		let message = `${res.status} ${res.statusText}`;
		try {
			const body = await res.json();
			message = body?.error || body?.message || message;
		} catch {
			/* non-JSON error body */
		}
		throw new UpstreamError(res.status, message);
	}

	if (res.status === 204) return undefined as T;
	try {
		return (await res.json()) as T;
	} catch (e) {
		throw signal.aborted ? tooSlow() : e;
	}
}

/**
 * Live episode listing. `/api/list-titles` calls `get_titles()` straight through with no
 * cache layer, so every call is fresh; `no_cache` is a no-op on this path and is not sent.
 *
 * Any field beyond service/title_id is forwarded to the service when it names one of that
 * service's cli options; see toListParams in src/lib/download-intent.ts for which preset keys get here.
 */
export function listTitles(body: {
	service: string;
	title_id: string;
	[key: string]: unknown;
}): Promise<Title[]> {
	return request<{ titles: Title[] }>('/api/list-titles', {
		method: 'POST',
		body: JSON.stringify(body)
	}).then((r) => r.titles);
}

/** Completed downloads, used to auto-clear "new" once an episode has landed. */
export function history(query?: { limit?: number; service?: string }): Promise<HistoryResponse> {
	const params = new URLSearchParams();
	if (query?.limit != null) params.set('limit', String(query.limit));
	if (query?.service) params.set('service', query.service);
	const qs = params.toString();
	return request<HistoryResponse>(`/api/history${qs ? `?${qs}` : ''}`);
}
