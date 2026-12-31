import assert from 'node:assert/strict';
import { test } from 'vitest';
import { blankAdvanced } from './download.ts';
import {
	describe,
	type DownloadIntent,
	fromPreset,
	listTransport,
	type Selectors,
	serviceOptions,
	toListParams,
	toListTracksBody,
	toPreset,
	toRequest
} from './download-intent.ts';
import type { Field } from './options.ts';

const svcFields: Field[] = [
	{ key: 'is_movie', type: 'bool', label: 'movie' },
	{ key: 'region', type: 'text', label: 'region' },
	{ key: 'extras', type: 'csv', label: 'extras' }
];
const TARGET = { service: 'VIKI', title_id: '41504c' };

const noSel = (): Selectors => ({
	wanted: [],
	quality: [],
	vcodec: [],
	range: [],
	a_lang: [],
	s_lang: []
});
const intent = (over: Partial<DownloadIntent> = {}): DownloadIntent => ({
	selectors: noSel(),
	advanced: blankAdvanced(),
	svcValues: {},
	extra: {},
	...over
});

// --- toRequest -------------------------------------------------------------

test('toRequest omits every empty pick and never sends extra', () => {
	assert.deepEqual(toRequest(TARGET, intent({ extra: { tvdb_order: 'dvd' } }), []), TARGET);
});

test('toRequest sends picks request-shaped: quality as numbers, codes and tags as given', () => {
	const r = toRequest(
		TARGET,
		intent({
			selectors: {
				wanted: ['S01E01.1', 'S01E01.2', 'S01E02'],
				quality: ['1080', '720'],
				vcodec: ['H.265'],
				range: ['DV'],
				// ChipSelect submits option values, never labels, so "(original)" never gets here.
				a_lang: ['en', 'ja'],
				s_lang: ['en']
			}
		}),
		[]
	);
	assert.deepEqual(r, {
		...TARGET,
		wanted: ['S01E01.1', 'S01E01.2', 'S01E02'],
		quality: [1080, 720],
		vcodec: ['H.265'],
		range: ['DV'],
		a_lang: ['en', 'ja'],
		s_lang: ['en']
	});
});

test('toRequest folds in advanced and service values, coerced', () => {
	const advanced = { ...blankAdvanced(), vbitrate: '8000' };
	const r = toRequest(
		TARGET,
		intent({
			selectors: { ...noSel(), quality: ['1080'] },
			advanced,
			svcValues: { region: ' JP ' }
		}),
		svcFields
	);
	assert.deepEqual(r, { ...TARGET, quality: [1080], vbitrate: 8000, region: 'JP' });
});

// --- merge order: one order for both the request and the preset -------------

test('selectors, then advanced, then service values win, in the request and the preset alike', () => {
	const clash: Field[] = [
		{ key: 'quality', type: 'csv', label: 'q' },
		{ key: 'vbitrate', type: 'int', label: 'vb' }
	];
	const i = intent({
		selectors: { ...noSel(), quality: ['1080'], vcodec: ['H.265'] },
		advanced: { ...blankAdvanced(), vbitrate: '8000' },
		svcValues: { quality: '2160', vbitrate: '5000' },
		extra: { vcodec: ['AV1'], tvdb_order: 'dvd' }
	});
	const r = toRequest(TARGET, i, clash);
	assert.deepEqual([r.quality, r.vbitrate, r.vcodec], [['2160'], 5000, ['H.265']]);
	// The preset puts extra first, so every control wins over a stored orphan.
	assert.deepEqual(toPreset(i, clash), {
		vcodec: ['H.265'],
		tvdb_order: 'dvd',
		quality: ['2160'],
		vbitrate: 5000
	});
});

// --- toPreset / fromPreset -------------------------------------------------

test('toPreset never stores the chip episode pick or latest_episode(s)', () => {
	const preset = toPreset(
		intent({
			selectors: { ...noSel(), wanted: ['S01E01'], quality: ['1080'] },
			advanced: { ...blankAdvanced(), profile: 'main', latest_episode: true, latest_episodes: '3' }
		}),
		[]
	);
	assert.deepEqual(preset, { quality: [1080], profile: 'main' });
});

test('fromPreset routes each key to its own control and keeps the orphans', () => {
	const i = fromPreset(
		{
			profile: 'main',
			region: 'JP',
			extras: ['a', 'b'],
			is_movie: true,
			quality: [1080],
			s_lang: ['en'],
			tvdb_order: 'dvd'
		},
		svcFields
	);
	assert.equal(i.advanced.profile, 'main');
	assert.deepEqual(
		[i.svcValues.region, i.svcValues.extras, i.svcValues.is_movie],
		['JP', 'a, b', true]
	);
	assert.deepEqual(i.selectors, { ...noSel(), quality: ['1080'], s_lang: ['en'] });
	assert.deepEqual(i.extra, { tvdb_order: 'dvd' });
	// Untouched fields sit at their defaults, so coercing back omits them.
	assert.deepEqual([i.advanced.no_mux, i.advanced.workers], [false, '']);
});

test('fromPreset gives a service field priority over a catalogue or chip key of the same name', () => {
	const clash: Field[] = [
		{ key: 'profile', type: 'text', label: 'profile' },
		{ key: 'quality', type: 'text', label: 'quality' }
	];
	const i = fromPreset({ profile: 'svc', quality: 'best' }, clash);
	assert.deepEqual(i.svcValues, { profile: 'svc', quality: 'best' });
	assert.equal(i.advanced.profile, '');
	assert.deepEqual(i.selectors.quality, []);
});

// Every shape buildPreset has written since c3e1a50: extra (URL service options, tvdb ids, a
// `wanted` from the URL), chip picks with quality as numbers, coerced advanced and service values.
test('a stored preset survives a round trip through the Tracking page form', () => {
	const stored = {
		profile: 'main',
		proxy: 'jp',
		no_proxy: true,
		quality: [1080],
		vcodec: ['H.265'],
		range: ['DV'],
		a_lang: ['en'],
		s_lang: ['en'],
		workers: 4,
		slow: true,
		is_movie: true,
		region: 'JP',
		extras: ['a', 'b'],
		tvdb_order: 'dvd',
		tvdb_id: 1234,
		other_service_opt: 'x',
		wanted: ['S01E01']
	};
	assert.deepEqual(toPreset(fromPreset(stored, svcFields), svcFields), stored);
	assert.deepEqual(toPreset(fromPreset({}, svcFields), svcFields), {});
});

// A chip key the chips did not write (a hand-typed URL param, another service's own option)
// stays an orphan, kept as it is, rather than being reshaped into a pick.
test('fromPreset leaves chip keys the chips could not have written in extra', () => {
	const stored = {
		quality: 'uhd',
		vcodec: 'H.265',
		range: 'DV,HDR10',
		a_lang: [],
		s_lang: ['1080p']
	};
	const i = fromPreset(stored, []);
	assert.deepEqual(i.selectors, { ...noSel(), s_lang: ['1080p'] });
	assert.deepEqual(toPreset(i, []), stored);
	assert.deepEqual(toPreset(fromPreset({ quality: ['1080p'] }, []), []), { quality: ['1080p'] });
});

test('picks → preset → picks → request reproduces the download, minus the episode pick', () => {
	const picked = intent({
		selectors: { ...noSel(), wanted: ['S01E01'], quality: ['2160', '1080'], a_lang: ['ja'] },
		advanced: { ...blankAdvanced(), vbitrate: '8000', no_mux: true },
		svcValues: { region: 'JP' }
	});
	const { wanted, ...rest } = toRequest(TARGET, picked, svcFields);
	assert.deepEqual(wanted, ['S01E01']);
	const back = fromPreset(toPreset(picked, svcFields), svcFields);
	assert.deepEqual(toRequest(TARGET, back, svcFields), rest);
});

// --- toListParams / listTransport ------------------------------------------

test('toListParams keeps transport options and service cli params', () => {
	const params = toListParams(TARGET, {
		profile: 'main',
		proxy: 'jp',
		no_proxy: true,
		is_movie: true,
		region: 'JP'
	});
	assert.deepEqual(params, {
		profile: 'main',
		proxy: 'jp',
		no_proxy: true,
		is_movie: true,
		region: 'JP',
		...TARGET
	});
});

test('toListParams drops chip picks, track-level and inert keys', () => {
	const params = toListParams(TARGET, {
		wanted: ['S01E01'],
		quality: [1080],
		vcodec: ['H.265'],
		range: ['DV'],
		a_lang: ['en'],
		s_lang: ['en'],
		no_mux: true,
		// Listing never runs apply_tvdb_order or the enrich step, so these would be noise.
		tvdb_order: 'dvd',
		tvdb_id: 1234,
		tmdb_id: 99,
		anilist_id: 21,
		enrich: true
	});
	assert.deepEqual(params, TARGET);
});

test('toListParams cannot be overridden out of its own title or source', () => {
	const params = toListParams(
		{ ...TARGET, remote: 'unshackle-services' },
		{ service: 'AMZN', title_id: 'other', remote: 'other' }
	);
	assert.deepEqual(
		[params.service, params.title_id, params.remote],
		['VIKI', '41504c', 'unshackle-services']
	);
});

test('preset → list params for a picked intent keeps only what shapes the listing', () => {
	const preset = toPreset(
		intent({
			selectors: { ...noSel(), quality: ['1080'] },
			advanced: { ...blankAdvanced(), profile: 'main', no_mux: true },
			svcValues: { is_movie: true },
			extra: { tvdb_order: 'dvd' }
		}),
		svcFields
	);
	assert.deepEqual(toListParams(TARGET, preset), { profile: 'main', is_movie: true, ...TARGET });
});

test('listTransport trims, omits blanks, and sends no_proxy only when set', () => {
	assert.deepEqual(
		listTransport({ ...blankAdvanced(), profile: ' main ', proxy: '', no_mux: true }),
		{
			profile: 'main'
		}
	);
	assert.deepEqual(listTransport({ proxy: 'us', no_proxy: true }), { proxy: 'us', no_proxy: true });
	assert.deepEqual(listTransport({ profile: undefined, no_proxy: false }), {});
});

// --- describe ---------------------------------------------------------------

test('describe reads the picks out of a job, whether the server sent lists or single values', () => {
	assert.deepEqual(
		describe({ wanted: 'S01E01', quality: [1080], vcodec: 'H.265', s_lang: '', no_mux: true }),
		{
			...noSel(),
			wanted: ['S01E01'],
			quality: ['1080'],
			vcodec: ['H.265']
		}
	);
	assert.deepEqual(describe({}), noSel());
});

// --- toListTracksBody: the list-tracks call ---------------------------------

const withPlugin: Field[] = [
	...svcFields,
	{ key: 'plugin_drm', type: 'choice', label: 'DRM plugin', choices: ['fp-plugin'] }
];

test('toListTracksBody sends nothing in dl_params while every value is at its default', () => {
	assert.deepEqual(toListTracksBody(TARGET, intent(), withPlugin), TARGET);
});

test('toListTracksBody nests the track selection and plugin_drm in dl_params, service options flat', () => {
	const advanced = {
		...blankAdvanced(),
		lang: 'orig, en',
		v_lang: 'ja',
		acodec: 'EC3, ddp',
		forced_subs: true,
		exact_lang: true,
		profile: 'kids',
		vbitrate: '8000' // a download-only value: not part of the listing
	};
	const body = toListTracksBody(
		TARGET,
		intent({
			selectors: { ...noSel(), a_lang: ['en'], s_lang: ['en'] },
			advanced,
			svcValues: { region: 'JP', plugin_drm: 'fp-plugin' }
		}),
		withPlugin
	);
	assert.deepEqual(body, {
		...TARGET,
		region: 'JP',
		profile: 'kids',
		dl_params: {
			lang: ['orig', 'en'],
			v_lang: ['ja'],
			acodec: ['EC3', 'ddp'],
			forced_subs: true,
			exact_lang: true,
			plugin_drm: 'fp-plugin'
		}
	});
});

test('plugin_drm goes flat on a download and stays out of a title listing', () => {
	const picked = intent({ svcValues: { plugin_drm: 'fp-plugin' } });
	assert.deepEqual(toRequest(TARGET, picked, withPlugin), { ...TARGET, plugin_drm: 'fp-plugin' });
	assert.deepEqual(serviceOptions(withPlugin, { region: 'JP', plugin_drm: 'fp-plugin' }), {
		region: 'JP'
	});
	assert.deepEqual(toListParams(TARGET, toPreset(picked, withPlugin)), TARGET);
});
