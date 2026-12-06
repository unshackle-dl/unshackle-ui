import type { Title } from './api/types';
import { wantedCode } from './tracks';

/** Paid does not mean denied; older APIs and unknown access remain selectable. */
export function canSelectTitle(title: Title): boolean {
	return title.availability?.access !== 'denied';
}

/** Newest season first; episodes and their parts in order. */
function seasonsOf(episodes: Episode[]) {
	const seasons = new Map<number, Episode[]>();
	for (const e of episodes) {
		const group = seasons.get(e.title.season!) ?? [];
		group.push(e);
		seasons.set(e.title.season!, group);
	}
	return [...seasons]
		.sort(([a], [b]) => b - a)
		.map(([season, list]) => ({
			season,
			episodes: list.sort(
				(a, b) => a.title.number! - b.title.number! || (a.title.part ?? 0) - (b.title.part ?? 0)
			)
		}));
}

export interface Episode {
	code: string;
	title: Title;
	accessible: boolean;
}

export type EpisodeCatalogue = ReturnType<typeof episodeCatalogue>;

/**
 * Which episodes a listing holds and which of them this account can download. The browser
 * and the tracker both read it, so they cannot disagree about a code.
 *
 * One episode per wanted code, in listing order. When a code is listed twice, the
 * accessible copy wins: a denied duplicate must not hide a downloadable episode.
 * shortcut: downloads select by code, so a code listed twice may pull in its denied copy
 * too; send title ids instead if a service is ever seen listing one.
 */
export function episodeCatalogue(listing: Title[]) {
	const titles = listing ?? [];
	const byCode = new Map<string, Episode>();
	for (const title of titles) {
		const code = wantedCode(title);
		if (code === null) continue;
		const accessible = canSelectTitle(title);
		if (!byCode.get(code)?.accessible) byCode.set(code, { code, title, accessible });
	}
	const episodes = [...byCode.values()];
	const open = episodes.filter((e) => e.accessible);
	/** Selectable in the browser and notifiable by the tracker. */
	const accessible = open.map((e) => e.code);
	const allowed = new Set(accessible);

	/** Intersect with this listing so stale or denied choices cannot reach a batch. */
	const select = (selected: string[]) => [...new Set(selected)].filter((code) => allowed.has(code));

	return {
		episodes,
		/** Every listed code, denied included: presence, not eligibility. */
		codes: [...byCode.keys()],
		accessible,
		/** The listing carries access data, so a stale copy of it can mislead. */
		reportsAccess: titles.some((t) => t.availability !== undefined),
		seasons: seasonsOf(episodes),
		/**
		 * What a new track stores. Denied codes are left out, so the tracker announces them
		 * once access arrives instead of holding them as already known. A listing may omit
		 * name, and sqlite cannot bind undefined.
		 */
		seed: open.map((e) => ({ code: e.code, title: e.title.name ?? null })),
		select,
		/**
		 * The selection to keep after a re-list. [] means "all", so a pick whose every code is
		 * now denied or gone stays as picked: nothing in it is selectable and Start disables.
		 */
		reconcile: (selected: string[]) => {
			const kept = select(selected);
			return kept.length ? kept : selected;
		},
		/** Availability changes require review; never silently submit only part of a batch. */
		confirm(selected: string[]): string[] {
			const current = selected.length ? select(selected) : accessible;
			if (!current.length) throw new Error('Select at least one accessible episode.');
			if (selected.length && current.length !== new Set(selected).size)
				throw new Error(
					'Episode availability changed. Review the updated selection and start again.'
				);
			return current;
		}
	};
}
