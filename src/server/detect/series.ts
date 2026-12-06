// Series detection: re-list the title with its stored preset, turn the listing into the
// same episode codes the browser shows, and diff that set against what is stored.
//
// The diff is a *set* diff, never a count delta: a service that reorders, backfills or
// renumbers within a season would make counts lie. Codes come from episodeCatalogue(), the
// same catalogue the title page selects with and a new track is seeded from, so that the
// poller and the browser cannot disagree about what "S01E02" means or whether it is
// downloadable.
import { episodeCatalogue } from '$lib/episode-catalogue';
import { buildListParams } from '$lib/tracking/preset';
import type { TitlePayload, TrackRecord } from '$lib/tracking/types';
import type { ItemState } from '../db';
import { applyDetection, itemStates } from '../db';
import { listTitles } from '../upstream';

export interface DetectResult {
	/** How many episode codes the listing produced. */
	listed: number;
	/** Codes never seen on this track before. These are the "new episode" notifications. */
	added: string[];
	/** Codes that had been marked gone and are back. Not new; see the diff rules below. */
	returned: string[];
	/** Codes that stopped being listed. Stamped `gone_at`, never deleted. */
	vanished: string[];
}

/**
 * Kept pure so it is testable without a database.
 *
 * 1. A code not stored at all is new.
 * 2. A stored code missing from the listing is not deleted but stamped `gone_at`.
 *    Services drop episodes temporarily (regional windows, re-encodes, catalogue churn),
 *    and deleting the row would make the episode arrive as brand new when it returns.
 * 3. A gone code that is listed again is returned: clear `gone_at`, leave `seen_at`
 *    alone. If it had already been watched it stays seen; if it was still unseen it stays
 *    unseen. Either way it never becomes "new" a second time.
 * 4. Only notifiable codes may be added. A denied code remains in the catalogue for
 *    presence checks, but is not stored as new until access is no longer denied.
 */
export function diffCodes(
	stored: readonly ItemState[],
	listed: readonly string[],
	notifiable: readonly string[] = listed
): DetectResult {
	const seenNow = new Set(listed);
	const mayNotify = new Set(notifiable);
	const known = new Map(stored.map((s) => [s.code, s]));
	const added: string[] = [];
	const returned: string[] = [];
	for (const code of seenNow) {
		const prev = known.get(code);
		if (!prev) {
			if (mayNotify.has(code)) added.push(code);
		} else if (prev.gone_at !== null) returned.push(code);
	}
	const vanished = stored
		.filter((s) => s.gone_at === null && !seenNow.has(s.code))
		.map((s) => s.code);
	return { listed: seenNow.size, added, returned, vanished };
}

export async function detectSeries(track: TrackRecord): Promise<DetectResult> {
	const payload = track.payload as TitlePayload;
	// buildListParams decides which stored keys may reach a listing call: the download-only
	// ones are filtered out there, not here.
	const titles = await listTitles(
		buildListParams(payload, track.preset) as { service: string; title_id: string }
	);
	const catalogue = episodeCatalogue(titles);

	// A listing that produces no episode codes at all, for a track that has some, is far
	// more likely to be a service returning junk than a series being pulled entirely.
	// Refusing to act on it costs one skipped cycle; acting on it would stamp every
	// episode gone.
	const stored = itemStates(track.id);
	if (catalogue.codes.length === 0 && stored.length > 0)
		throw new Error(
			`Listing returned no episodes for ${payload.service} ${payload.title_id}; leaving ${stored.length} stored code(s) untouched.`
		);

	// Presence and notification eligibility are separate: denied is not gone.
	const diff = diffCodes(stored, catalogue.codes, catalogue.accessible);
	const added = new Set(diff.added);
	if (diff.added.length || diff.returned.length || diff.vanished.length)
		applyDetection(
			track.id,
			{
				added: catalogue.seed.filter((s) => added.has(s.code)),
				returned: diff.returned,
				vanished: diff.vanished
			},
			new Date().toISOString()
		);
	return diff;
}
