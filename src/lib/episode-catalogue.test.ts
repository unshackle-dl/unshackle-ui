import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Title, TitleAvailability } from './api/types';
import { canSelectTitle, episodeCatalogue } from './episode-catalogue';
import type { ItemState } from '../server/db';
import { diffCodes } from '../server/detect/series';

const episode = (
	number: number,
	availability?: TitleAvailability,
	season = 1,
	part?: number
): Title => ({
	type: 'episode',
	id: `fake-${season}-${number}-${part}`,
	name: `Episode ${number}`,
	season,
	number,
	part,
	language: null,
	description: null,
	date: null,
	cover_url: null,
	year: null,
	availability
});
const denied = { paid: true, access: 'denied' } as const;

/** What the tracker does with a listing: the same diff detectSeries runs. */
const scan = (stored: ItemState[], listing: Title[]) => {
	const c = episodeCatalogue(listing);
	return diffCodes(stored, c.codes, c.accessible);
};
/** What createTrack stores from a seed. */
const store = (listing: Title[]): ItemState[] =>
	episodeCatalogue(listing).seed.map(({ code }) => ({ code, seen_at: null, gone_at: null }));

test('only explicit access denial blocks selection; paid, unknown and older API titles work', () => {
	for (const availability of [
		undefined,
		{ paid: true, access: 'granted' as const },
		{ paid: true, access: 'unknown' as const }
	])
		assert.equal(canSelectTitle(episode(1, availability)), true);
	assert.equal(canSelectTitle(episode(1, { paid: false, access: 'denied' })), false);
	assert.deepEqual(
		episodeCatalogue([
			episode(1, denied),
			episode(2, { paid: true, access: 'granted' }),
			episode(3, { paid: true, access: 'unknown' }),
			episode(4)
		]).accessible,
		['S01E02', 'S01E03', 'S01E04']
	);
});

test('a duplicated code lists once and the accessible copy wins in either order', () => {
	for (const titles of [
		[episode(1), episode(1, denied)],
		[episode(1, denied), episode(1)]
	]) {
		const c = episodeCatalogue(titles);
		assert.equal(c.episodes.length, 1);
		assert.deepEqual(c.codes, ['S01E01']);
		assert.deepEqual(c.accessible, ['S01E01']);
		assert.deepEqual(c.select(['S01E01']), ['S01E01']);
		assert.deepEqual(c.seed, [{ code: 'S01E01', title: 'Episode 1' }]);
	}
	const both = episodeCatalogue([episode(1, denied), episode(1, denied)]);
	assert.deepEqual([both.codes, both.accessible], [['S01E01'], []]);
});

test('a nameless episode seeds a null title, which sqlite can store', () => {
	const nameless = { ...episode(1), name: undefined } as unknown as Title;
	assert.deepEqual(episodeCatalogue([nameless]).seed, [{ code: 'S01E01', title: null }]);
});

test('non-episodes have no code and the catalogue keeps listing order', () => {
	const movie = { ...episode(1), type: 'movie', season: null, number: null };
	assert.deepEqual(episodeCatalogue([episode(2), movie, episode(1)]).codes, ['S01E02', 'S01E01']);
	assert.deepEqual(episodeCatalogue([movie]).codes, []);
});

test('seasons: newest first, specials last, parts in order, one row per code', () => {
	const seasons = episodeCatalogue([
		episode(2, undefined, 1, 2),
		episode(1, undefined, 0),
		episode(2, undefined, 1, 1),
		episode(2, undefined, 1, 1),
		episode(1, undefined, 2)
	]).seasons;
	assert.deepEqual(
		seasons.map((s) => s.season),
		[2, 1, 0]
	);
	assert.deepEqual(
		seasons[1].episodes.map((e) => e.code),
		['S01E02.1', 'S01E02.2']
	);
});

test('fresh availability removes missing and denied codes and deduplicates selections', () => {
	const c = episodeCatalogue([episode(1, denied), episode(2)]);
	assert.deepEqual(c.select(['S01E01', 'S01E02', 'S01E02', 'S01E03']), ['S01E02']);
});

test('reconcile keeps an explicit pick explicit and the empty default empty', () => {
	const c = episodeCatalogue([episode(1), episode(2, denied), episode(3, denied)]);
	assert.deepEqual(c.reconcile([]), []);
	assert.deepEqual(c.reconcile(['S01E01', 'S01E02']), ['S01E01']);
	// [] would mean "all episodes": a fully denied pick stays as picked, so nothing is selectable.
	assert.deepEqual(c.reconcile(['S01E02', 'S01E03']), ['S01E02', 'S01E03']);
	assert.deepEqual(c.reconcile(['S01E09']), ['S01E09']);
});

test('partial denial requires user review instead of silently submitting a subset', () => {
	assert.throws(
		() => episodeCatalogue([episode(1), episode(2, denied)]).confirm(['S01E01', 'S01E02']),
		/Review the updated selection/
	);
	assert.deepEqual(episodeCatalogue([episode(1)]).confirm([]), ['S01E01']);
	assert.deepEqual(episodeCatalogue([episode(1), episode(2)]).confirm(['S01E01', 'S01E02']), [
		'S01E01',
		'S01E02'
	]);
});

test('empty selection resolves all accessible episodes and never falls back to unrestricted download', () => {
	assert.deepEqual(
		episodeCatalogue([
			episode(1),
			episode(2, denied),
			episode(3, { access: 'unknown' }),
			episode(1)
		]).confirm([]),
		['S01E01', 'S01E03']
	);
	assert.throws(() => episodeCatalogue([episode(1, denied)]).confirm([]), /accessible episode/);
	assert.throws(() => episodeCatalogue([]).confirm([]), /accessible episode/);
});

test('a track scanned right after creation reports no new episodes', () => {
	const listing = [episode(1), episode(2, denied), episode(3), episode(3)];
	assert.deepEqual(scan(store(listing), listing), {
		listed: 3,
		added: [],
		returned: [],
		vanished: []
	});
});

test('an episode denied at creation is new exactly once, when access arrives', () => {
	const stored = store([episode(1), episode(2, denied)]);
	assert.deepEqual(scan(stored, [episode(1), episode(2, denied)]).added, []);
	const granted = [episode(1), episode(2)];
	assert.deepEqual(scan(stored, granted).added, ['S01E02']);
	// detectSeries stores what it adds; the next scan has nothing new.
	const after = [...stored, { code: 'S01E02', seen_at: null, gone_at: null }];
	assert.deepEqual(scan(after, granted).added, []);
});
