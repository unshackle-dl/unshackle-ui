import { queryOptions } from '@tanstack/react-query';
import { browser } from './store';
import { getSettings } from './config';
import { api } from './api/client';
import { browse } from './browse/client';
import { tracking } from './tracking/client';

// The service and profile lists are read from more than one page, and neither changes while the
// app is open, so the long staleTime keeps a page switch from refetching them.

// The services the serve lists through `remote` ('' is its own). Keyed by the remote, because
// a tracked title keeps the remote it was added through, whatever Settings says now.
export const servicesQueryFor = (remote: string) =>
	queryOptions({
		queryKey: ['services', remote] as const,
		queryFn: async ({ queryKey: [, remote] }) =>
			(await api.services(remote)).sort((a, b) => a.tag.localeCompare(b.tag)),
		staleTime: 5 * 60_000
	});

// The Settings remote's list, for the pages that list through Settings. The key is a getter, so
// a page picks up a Settings switch on its next render, and shares the tracking page's entry.
// shortcut: the getter is read only on a render, and getSettings() is not reactive; switch the
// callers to servicesQueryFor(useSettings().remote) when the title page can change.
export const servicesQuery = {
	...servicesQueryFor(''),
	get queryKey() {
		return servicesQueryFor(getSettings().remote).queryKey;
	}
};

export const profilesQuery = queryOptions({
	queryKey: ['profiles'],
	queryFn: () => api.profiles(),
	staleTime: 5 * 60_000
});

// The tracked list. Read by the sidebar badge on every page, so it is cached briefly, but
// not for minutes: a background poll can add unseen episodes at any moment.
export const tracksQuery = queryOptions({
	queryKey: ['tracking'],
	queryFn: () => tracking.list(),
	staleTime: 30_000
});

// Mounted app-wide (sidebar badge and stale banner), so it is the one tracking request a
// page load always makes. `enabled: browser` because __root renders on the server, and a
// fetch of a relative path there has no origin to resolve against.
export const statusQuery = queryOptions({
	queryKey: ['tracking', 'status'],
	queryFn: () => tracking.status(),
	enabled: browser,
	staleTime: 15_000
});

export const trackingSettingsQuery = queryOptions({
	queryKey: ['tracking', 'settings'],
	queryFn: () => tracking.settings()
});

// JustWatch data, proxied by this app's server, which holds the real TTL cache; these
// staleTimes only keep page switches from refetching.
export const popularQuery = (country: string) =>
	queryOptions({
		queryKey: ['browse', 'popular', country],
		queryFn: () => browse.popular(country),
		enabled: browser,
		staleTime: 30 * 60_000
	});

export const popularListQuery = (type: 'movies' | 'tv', country: string) =>
	queryOptions({
		queryKey: ['browse', 'popular', type, country],
		queryFn: () => browse.popularList(type, country),
		enabled: browser,
		staleTime: 30 * 60_000
	});

export const browseSearchQuery = (q: string, country: string) =>
	queryOptions({
		queryKey: ['browse', 'search', country, q],
		queryFn: () => browse.search(q, country),
		staleTime: 10 * 60_000
	});

export const browseTitleQuery = (id: string, country: string) =>
	queryOptions({
		queryKey: ['browse', 'title', country, id],
		queryFn: () => browse.title(id, country),
		staleTime: 30 * 60_000
	});

// Prefixed with the list's key on purpose: invalidating ['tracking'] refreshes both.
export const trackQuery = (id: string) =>
	queryOptions({
		queryKey: ['tracking', id],
		queryFn: () => tracking.get(id)
	});
