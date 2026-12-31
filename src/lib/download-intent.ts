// Download intent: what a user picked for one title, and every translation out of it: the
// `POST /api/download` body, the preset stored on a tracked series (and back to form state),
// the listing call the poller makes from that preset, and the chip picks read back out of a
// past job's parameters.
//
// Pure and isomorphic: the poller (src/server) and the browser share this one implementation,
// so it imports only type-and-logic modules.
import { relayFields } from '$lib/api/relay';
import type { DownloadRequest } from '$lib/api/types';
import { ADVANCED_FIELDS, blankAdvanced, buildAdvanced } from '$lib/download';
import { blankValues, coerce, type Field } from '$lib/options';
import type { TitlePayload, TrackPreset } from '$lib/tracking/types';

export type FormValues = Record<string, string | boolean>;

/** The chip picks, as the chips hold them: quality is height strings. Empty omits the filter. */
export interface Selectors {
	wanted: string[]; // episode codes
	quality: string[];
	vcodec: string[];
	range: string[];
	a_lang: string[];
	s_lang: string[];
}

const SELECTOR_KEYS = ['wanted', 'quality', 'vcodec', 'range', 'a_lang', 's_lang'] as const;
const IS_SELECTOR = new Set<string>(SELECTOR_KEYS);
const ADVANCED_BY_KEY = new Map(ADVANCED_FIELDS.map((f) => [f.key, f]));

export interface DownloadIntent {
	selectors: Selectors;
	/** Values for ADVANCED_FIELDS. */
	advanced: FormValues;
	/** Values for the service's own cli options. */
	svcValues: FormValues;
	/**
	 * Keys with no control in either field set: `tvdb_id` / `tvdb_order` arrive through the
	 * title page's search params, and a preset captured for one service can hold another's cli
	 * option. Carried into the preset untouched so editing it cannot silently drop them; never
	 * sent with a download.
	 */
	extra: TrackPreset;
}

/** Chip picks in request shape; an empty pick is omitted so the backend default applies. */
export function selectorParams(sel: Selectors): Partial<DownloadRequest> {
	const out: Record<string, unknown> = {};
	for (const k of SELECTOR_KEYS)
		if (sel[k].length) out[k] = k === 'quality' ? sel[k].map(Number) : sel[k];
	return out;
}

// The one merge order, last wins: selectors, then advanced, then service values.
const params = (intent: DownloadIntent, svcFields: Field[]) => ({
	...selectorParams(intent.selectors),
	...buildAdvanced(intent.advanced),
	...coerce(svcFields, intent.svcValues)
});

/** The `POST /api/download` body. `extra` is not sent: no control on the page holds it. */
export function toRequest(
	target: { service: string; title_id: string },
	intent: DownloadIntent,
	svcFields: Field[]
): DownloadRequest {
	return { ...target, ...params(intent, svcFields) };
}

/**
 * The flat dict stored on a tracked record: `extra`, then the same merge as a download.
 * Nothing replays it into a download; the poller lists with it (toListParams) and the
 * Tracking page edits it (fromPreset).
 */
export function toPreset(intent: DownloadIntent, svcFields: Field[]): TrackPreset {
	const preset: TrackPreset = {
		...intent.extra,
		...params({ ...intent, selectors: { ...intent.selectors, wanted: [] } }, svcFields)
	};
	// Never store the episode pick or `latest_episode(s)`: they pick episodes, which fights a
	// tracker that drives selection through explicit codes.
	delete preset.latest_episode;
	delete preset.latest_episodes;
	return preset;
}

// coerce() produces request-shaped values (numbers, arrays, booleans); the form controls
// want strings, except for checkboxes.
function toFormValue(field: Field, v: unknown): string | boolean {
	if (field.type === 'bool') return v === true;
	if (Array.isArray(v)) return v.join(', ');
	if (v == null) return '';
	return String(v);
}

// Only what toPreset writes for a chip: a non-empty list, quality as numbers. Anything else
// under a chip key (a hand-typed URL param) stays in `extra`, stored as it came.
const isStoredPick = (k: string, v: unknown) =>
	k !== 'wanted' &&
	IS_SELECTOR.has(k) &&
	Array.isArray(v) &&
	v.length > 0 &&
	(k !== 'quality' || v.every((q) => typeof q === 'number'));

/** A stored preset → form state, each field left at its default when the preset omits it. */
export function fromPreset(preset: TrackPreset, svcFields: Field[]): DownloadIntent {
	const advanced = blankAdvanced();
	const svcValues = blankValues(svcFields);
	const picks: TrackPreset = {};
	const extra: TrackPreset = {};
	const svcByKey = new Map(svcFields.map((f) => [f.key, f]));
	for (const [k, v] of Object.entries(preset)) {
		// Service fields win, as they do in the merge: a service may legitimately name an
		// option the catalogue also has, and the service's own control is the one shown for it.
		const svc = svcByKey.get(k);
		const adv = ADVANCED_BY_KEY.get(k);
		if (svc) svcValues[k] = toFormValue(svc, v);
		else if (isStoredPick(k, v)) picks[k] = v;
		else if (adv) advanced[k] = toFormValue(adv, v);
		else extra[k] = v;
	}
	return { selectors: describe(picks), advanced, svcValues, extra };
}

const toArr = (v: unknown): string[] =>
	Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)];

/** The chip picks in a request-shaped dict (a job's parameters, a preset). */
export const describe = (params: Record<string, unknown>): Selectors =>
	Object.fromEntries(SELECTOR_KEYS.map((k) => [k, toArr(params[k])])) as unknown as Selectors;

/**
 * Advanced-catalogue keys that reach `get_titles()`. Verified against
 * `build_parent_ctx` / `instantiate_service`: listing only ever receives the transport
 * options plus the service's own cli params. Everything else in the catalogue is
 * track-level and cannot change which episodes exist.
 *
 * `cdm_type` is not in the catalogue today; it is whitelisted so it works the moment it is.
 */
const LIST_AFFECTING_KEYS: readonly string[] = ['profile', 'proxy', 'no_proxy', 'cdm_type'];

const TRANSPORT_FIELDS = ADVANCED_FIELDS.filter((f) => LIST_AFFECTING_KEYS.includes(f.key));

/** The transport options of form or search values, as a listing call takes them. */
export const listTransport = (values: Partial<FormValues>): Record<string, unknown> =>
	coerce(TRANSPORT_FIELDS, values);

/** The service's own options of a form, without `plugin_drm`: a listing takes that only in `dl_params`. */
export function serviceOptions(svcFields: Field[], svcValues: FormValues): Record<string, unknown> {
	const { plugin_drm: _, ...options } = coerce(svcFields, svcValues);
	return options;
}

// The chip picks a_lang and s_lang stay out: the chips are built from the tracks this call lists.
const TRACK_SELECTION_FIELDS = ADVANCED_FIELDS.filter((f) =>
	['lang', 'v_lang', 'acodec', 'forced_subs', 'exact_lang'].includes(f.key)
);

/**
 * The `POST /api/list-tracks` body. A service can pick its manifests by the dl track selection,
 * which this endpoint reads only from `dl_params`, so the listing sends it there to match a download.
 */
export function toListTracksBody(
	target: { service: string; title_id: string },
	intent: Pick<DownloadIntent, 'advanced' | 'svcValues'>,
	svcFields: Field[]
): Record<string, unknown> & { service: string; title_id: string } {
	const { plugin_drm, ...options } = coerce(svcFields, intent.svcValues);
	const dl_params = {
		...coerce(TRACK_SELECTION_FIELDS, intent.advanced),
		...(plugin_drm === undefined ? {} : { plugin_drm })
	};
	return {
		...options,
		...target,
		...listTransport(intent.advanced),
		...(Object.keys(dl_params).length ? { dl_params } : {})
	};
}

/**
 * Stored with the preset, but INERT during detection: neither `apply_tvdb_order` nor the
 * enrich step runs on the listing path, so detection always sees the service's native
 * episode numbering.
 *
 * `tvdb_order` is the sharp one. A download with it set renumbers, so a detected code
 * downloaded with it can fetch a different episode than the one detected. Nothing here fixes
 * that; it is filtered out of the listing call only so the call carries exactly what shaped
 * the result. `plugin_drm` picks the licence path of a download; a title listing does not read it.
 */
const INERT_KEYS = new Set([
	'tvdb_id',
	'tvdb_order',
	'tmdb_id',
	'anilist_id',
	'enrich',
	'plugin_drm'
]);

/**
 * Build the `POST /api/list-titles` body for a tracked title.
 *
 * Keeps the transport options plus every option that is not part of the advanced download
 * catalogue: those are the service's own cli options (DSNP `extras`, VIKI `is_movie`,
 * NOWTV `region`, …), and ~40 services read one in `get_titles()`. Omitting them makes
 * detection disagree with what a download would resolve. The chip picks are dropped: no
 * service's `get_titles()` reads them, and `build_parent_ctx` only ever populates
 * `{proxy, no_proxy}` during listing.
 */
export function toListParams(
	payload: TitlePayload,
	preset: TrackPreset
): Record<string, unknown> & { service: string; title_id: string } {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(preset)) {
		if (INERT_KEYS.has(k) || IS_SELECTOR.has(k)) continue;
		if (ADVANCED_BY_KEY.has(k) && !LIST_AFFECTING_KEYS.includes(k)) continue;
		out[k] = v;
	}
	// Transport keys last: service/title_id (and remote) identify the title and must not be overridden.
	return {
		...out,
		service: payload.service,
		title_id: payload.title_id,
		...relayFields(payload.remote)
	};
}
