// Browser client for the UI's OWN tracking routes.
//
// Same-origin on purpose: /api/tracking* is served by this app's Node process, not by
// unshackle-live, so there is no base URL. Only the settings calls send X-Secret-Key: the
// server scopes tracks by that header, and every existing track is owned by "anonymous", so
// sending it on the other calls would hide them. Deliberately NOT routed
// through $lib/api/client, which prefixes getSettings().apiUrl and would send these
// requests to the external API instead.
import { getSettings } from '$lib/config';
import type {
	SeedCode,
	TrackingSettings,
	TrackingStatus,
	TrackItem,
	TrackPreset,
	TrackRecord,
	TitlePayload,
	TrackSummary
} from './types';

export class TrackingError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
		this.name = 'TrackingError';
	}
}

// One rule for turning a thrown value into a user-facing string. A pure function: no request
// goes through api/client from here.
export { errorMessage as trackingErrorMessage } from '$lib/api/client';

// Exported for $lib/browse/client, which talks to this app's server the same way.
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
	let res: Response;
	try {
		res = await fetch(path, {
			...init,
			headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }
		});
	} catch {
		throw new TrackingError(0, "Cannot reach this app's server. Is it still running?");
	}

	if (!res.ok) {
		let message = `${res.status} ${res.statusText}`;
		try {
			const body = await res.json();
			message = body?.error || body?.message || message;
		} catch {
			/* non-JSON error body */
		}
		throw new TrackingError(res.status, message);
	}

	if (res.status === 204) return undefined as T;
	return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown): Promise<T> =>
	request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

const id = (v: string) => encodeURIComponent(v);

// The server gates its settings on its own upstream key (src/routes/api.tracking.settings.ts).
const withKey = (): Record<string, string> => {
	const key = getSettings().apiKey;
	return key ? { 'X-Secret-Key': key } : {};
};

export interface TrackDetail {
	track: TrackRecord;
	items: TrackItem[];
}

export interface AddTrackInput {
	label: string;
	payload: TitlePayload;
	preset: TrackPreset;
	codes: SeedCode[];
	/** true stamps the seeded codes as already seen, so only later arrivals are "new". */
	baseline: boolean;
}

export const tracking = {
	list: () => request<{ tracks: TrackSummary[] }>('/api/tracking').then((r) => r.tracks),

	get: (trackId: string) => request<TrackDetail>(`/api/tracking/${id(trackId)}`),

	/** Whole-server state: counts, poll freshness and the host the server itself polls. */
	status: () => request<TrackingStatus>('/api/tracking/status'),

	settings: () => request<TrackingSettings>('/api/tracking/settings', { headers: withKey() }),

	/** Values set as given; null or '' reverts that setting to its env value. */
	saveSettings: (patch: Record<string, string | number | null>) =>
		request<TrackingSettings>('/api/tracking/settings', {
			method: 'PUT',
			headers: withKey(),
			body: JSON.stringify(patch)
		}),

	// Only series exist today; the route rejects the other kinds.
	add: (input: AddTrackInput) =>
		post<{ track: TrackSummary }>('/api/tracking', { kind: 'series', ...input }).then(
			(r) => r.track
		),

	patch: (
		trackId: string,
		patch: { label?: string; preset?: TrackPreset; state?: string; interval_ms?: number | null }
	) =>
		request<{ track: TrackRecord }>(`/api/tracking/${id(trackId)}`, {
			method: 'PATCH',
			body: JSON.stringify(patch)
		}).then((r) => r.track),

	remove: (trackId: string) => request<void>(`/api/tracking/${id(trackId)}`, { method: 'DELETE' }),

	/** `codes` omitted clears every unseen item on the track. */
	seen: (trackId: string, codes?: string[]) =>
		post<{ marked: number }>(`/api/tracking/${id(trackId)}/seen`, codes ? { codes } : {}).then(
			(r) => r.marked
		),

	seenAll: () => post<{ marked: number }>('/api/tracking/seen', {}).then((r) => r.marked),

	/**
	 * `trackId` omitted sweeps everything active. Returns as soon as the sweep is under way.
	 * `trigger` only labels the scan row, so the log can tell a button press apart from the
	 * stale banner firing on its own.
	 */
	check: (trackId?: string, trigger?: 'manual' | 'stale-kick') =>
		post<{ scan_id?: number; started?: boolean; running_since?: string }>('/api/tracking/check', {
			...(trackId ? { id: trackId } : {}),
			...(trigger ? { trigger } : {})
		})
};
