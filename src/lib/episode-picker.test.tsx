import assert from 'node:assert/strict';
import { test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Title, TitleAvailability } from './api/types';
import { episodeCatalogue } from './episode-catalogue';
import { toggleEpisodeGroup } from './episode-picker';
import AvailabilityBadges from './components/AvailabilityBadges';
import EpisodePicker from './components/EpisodePicker';

const episode = (season: number, number: number, availability?: TitleAvailability): Title => ({
	type: 'episode',
	id: `fake-${season}-${number}`,
	name: `Episode ${number}`,
	season,
	number,
	language: null,
	description: null,
	date: null,
	cover_url: null,
	year: null,
	availability
});

const render = (titles: Title[], selected: string[], unseen: string[]) =>
	renderToStaticMarkup(
		<EpisodePicker
			catalogue={episodeCatalogue(titles)}
			selected={selected}
			onChange={() => {}}
			unseen={new Set(unseen)}
			renderStatus={(t) => <AvailabilityBadges title={t} />}
		/>
	);

test('season toggles merge without duplicates and deselect only that group', () => {
	assert.deepEqual(toggleEpisodeGroup(['S02E01', 'S01E01'], ['S01E01', 'S01E02']), [
		'S02E01',
		'S01E01',
		'S01E02'
	]);
	assert.deepEqual(toggleEpisodeGroup(['S02E01', 'S01E01', 'S01E02'], ['S01E01', 'S01E02']), [
		'S02E01'
	]);
	assert.deepEqual(toggleEpisodeGroup([], []), []);
});

test('renders All and New quick-select, excludes stale selections, and uses generic search', () => {
	const html = render(
		[episode(1, 1), episode(1, 1), episode(1, 2)],
		['S01E01', 'S99E99', 'S01E01'],
		['S01E02']
	);
	assert.match(html, />All</);
	assert.match(html, /New \(1\)/);
	assert.match(html, /1 selected/);
	assert.match(html, /S01E02…/);
	assert.equal((html.match(/aria-label="S01E01"/g) ?? []).length, 1);
});

test('denied rows are disabled, badged, and left out of counts and New', () => {
	const html = render([episode(1, 1, { paid: true, access: 'denied' })], ['S01E01'], ['S01E01']);
	assert.match(html, /0 selected/);
	assert.match(html, /disabled=""/);
	assert.match(html, /No account access/);
	assert.doesNotMatch(html, /New \(1\)/);
});

test('empty selection explains the all-episodes default and singular season counts', () => {
	const html = render([episode(1, 1)], [], []);
	assert.match(html, /leave the selection empty to download all episodes/);
	assert.match(html, /1 season · 0 selected/);
	assert.match(html, /· 1 episode</);
	assert.doesNotMatch(html, /1 episodes|1 seasons/);
});

test('movie denial displays a badge, while missing metadata displays none', () => {
	assert.match(
		renderToStaticMarkup(
			<AvailabilityBadges
				title={{ ...episode(1, 1, { paid: true, access: 'denied' }), type: 'movie' }}
			/>
		),
		/Paid.*No account access/
	);
	assert.equal(renderToStaticMarkup(<AvailabilityBadges title={episode(1, 1)} />), '');
});
