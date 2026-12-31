import type { Job } from '$lib/api/types';
import { useMask } from '$lib/stores/incognito';

/** The titles a finished job left out: skipped for a missing track, and already in the completion archive. */
export default function SkippedTitles({
	skipped_titles,
	already_present
}: Pick<Job, 'skipped_titles' | 'already_present'>) {
	const mask = useMask();
	return (
		[
			['skipped', skipped_titles],
			['already downloaded', already_present]
		] as const
	).map(([what, list]) => {
		if (!list?.length) return null;
		const names = list.map((t) => mask.title(t.title));
		return (
			<p
				key={what}
				// The line is cut to one row; the tooltip has every title, with the reason of a skip.
				title={list
					.map((t, i) => names[i] + ('reason' in t ? `: ${mask.text(t.reason)}` : ''))
					.join('\n')}
				className="mt-2 truncate text-xs text-amber-600 dark:text-amber-400"
			>
				{list.length} {list.length === 1 ? 'title' : 'titles'} {what} · {names.join(', ')}
			</p>
		);
	});
}
