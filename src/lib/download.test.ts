import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ADVANCED_FIELDS, blankAdvanced, buildAdvanced, episodeProgress } from './download.ts';

// Keys the backend honors (DL_OPTIONS in unshackle/core/dl_options.py, plus `cdm`),
// minus the chip selectors (quality/range/wanted/a_lang/s_lang) the page handles.
const BACKEND_HONORED = new Set([
	'profile',
	'vcodec',
	'acodec',
	'vbitrate',
	'abitrate',
	'channels',
	'no_atmos',
	'latest_episode',
	'latest_episodes',
	'lang',
	'v_lang',
	'require_subs',
	'forced_subs',
	'exact_lang',
	'sub_format',
	'video_only',
	'audio_only',
	'subs_only',
	'chapters_only',
	'no_subs',
	'no_audio',
	'no_chapters',
	'no_video',
	'audio_description',
	'slow',
	'split_audio',
	'skip_dl',
	'export',
	'cdm_only',
	'proxy',
	'no_proxy',
	'no_proxy_download',
	'no_folder',
	'no_source',
	'no_mux',
	'workers',
	'downloads',
	'worst',
	'best_available',
	'repack',
	'tag',
	'tmdb_id',
	'imdb_id',
	'anilist_id',
	'daily',
	'forced_s_lang',
	'require_audio',
	'require_video',
	'no_attachments',
	'adaptive_workers',
	'max_adaptive_workers',
	'max_downloads',
	'skip_missing',
	'skip_existing',
	'force',
	'vbitrate_range',
	'abitrate_range',
	'generate_dv',
	'sub_font',
	'skip_subtitle_errors',
	'license_first',
	'continue_downloads',
	'cdm',
	'proxy_download',
	'enrich',
	'output_dir',
	'no_cache',
	'reset_cache',
	'audio_description_only',
	'forced_subs_only',
	'all_drm',
	'sample',
	'include_sample'
]);

test('every advanced field maps to a backend-honored download param', () => {
	const keys = ADVANCED_FIELDS.map((f) => f.key);
	assert.deepEqual(
		keys.filter((k) => !BACKEND_HONORED.has(k)),
		[]
	);
	assert.equal(new Set(keys).size, keys.length); // no duplicate keys
});

test('blankAdvanced omits everything by default', () => {
	assert.deepEqual(buildAdvanced(blankAdvanced()), {});
});

test('adaptive workers start on, as on the server, so turning them off sends false', () => {
	assert.deepEqual(buildAdvanced({ ...blankAdvanced(), adaptive_workers: false }), {
		adaptive_workers: false
	});
});

test('buildAdvanced coerces types and drops empties', () => {
	const v = blankAdvanced();
	v.video_only = true;
	v.no_atmos = false; // stays off → omitted
	v.vbitrate = '8000';
	v.channels = '5.1';
	v.lang = 'orig, en';
	v.require_subs = ' en , es ';
	v.tag = 'GROUP';
	v.output_dir = '   '; // whitespace → omitted
	v.slow = 'true';

	assert.deepEqual(buildAdvanced(v), {
		video_only: true,
		vbitrate: 8000,
		channels: 5.1,
		lang: ['orig', 'en'],
		require_subs: ['en', 'es'],
		tag: 'GROUP',
		slow: true
	});
});

test('buildAdvanced keeps slow range strings', () => {
	const v = blankAdvanced();
	v.slow = '20-40';
	assert.deepEqual(buildAdvanced(v), { slow: '20-40' });
});

test('buildAdvanced sends sample as a boolean or a window string', () => {
	const v = blankAdvanced();
	for (const [input, sent] of [
		['true', true],
		['True', true],
		['false', false],
		['0-60', '0-60']
	] as const) {
		v.sample = input;
		assert.deepEqual(buildAdvanced(v), { sample: sent });
	}
});

test('buildAdvanced ignores non-numeric numbers', () => {
	const v = blankAdvanced();
	v.workers = 'abc';
	assert.deepEqual(buildAdvanced(v), {});
});

test('episodeProgress marks done episodes from output files', () => {
	const p = episodeProgress(
		['S01E01', 'S01E02', 'S01E03'],
		['/dl/Show.S01E01.1080p.mkv', '/dl/Show.s01e02.1080p.mkv']
	);
	assert.ok(p);
	assert.deepEqual([...p.done], ['S01E01', 'S01E02']);
	assert.equal(p.current, 'S01E03');
});

test('episodeProgress matches part codes against Part filenames', () => {
	const p = episodeProgress(
		['S01E01.1', 'S01E01.2', 'S01E01.3'],
		['/dl/Show.S01E01.Part.1.1080p.mkv', '/dl/Show S01E01 Part 2 1080p.mkv']
	);
	assert.ok(p);
	assert.deepEqual([...p.done], ['S01E01.1', 'S01E01.2']);
	assert.equal(p.current, 'S01E01.3');
});

test('episodeProgress does not read a resolution as a part', () => {
	const p = episodeProgress(['S01E01.2'], ['/dl/Show.S01E01.2160p.mkv']);
	assert.deepEqual([...(p?.done ?? [])], []);
});

test('episodeProgress does not confuse part 2 with part 21', () => {
	const p = episodeProgress(['S01E01.2'], ['/dl/Show.S01E01.Part.21.1080p.mkv']);
	assert.deepEqual([...(p?.done ?? [])], []);
});

test('episodeProgress mixes part-ful and part-less codes in one job', () => {
	const p = episodeProgress(
		['S01E01.1', 'S01E01.2', 'S01E02'],
		['/dl/Show.S01E01.Part.1.mkv', '/dl/Show.S01E02.mkv']
	);
	assert.deepEqual([...(p?.done ?? [])], ['S01E01.1', 'S01E02']);
	assert.equal(p?.current, 'S01E01.2');
});

test('episodeProgress handles no wanted list and full completion', () => {
	assert.equal(episodeProgress(undefined, ['a.mkv']), null);
	assert.equal(episodeProgress([], []), null);
	const p = episodeProgress(['S01E01'], ['Show.S01E01.mkv']);
	assert.equal(p?.current, null);
});

// already_present titles come in the form of str(Episode): "{title}{ year} S01E01{.part} {name}".
const presentDone = (wanted: string[], titles?: string[]) => [
	...(episodeProgress(wanted, [], titles)?.done ?? [])
];

test('episodeProgress counts an episode the completion archive already has', () => {
	const p = episodeProgress(
		['S01E01', 'S01E02', 'S01E03.2', 'S01E04'],
		['/dl/Show.S01E01.1080p.mkv'],
		['Show 2024 S01E02 Pilot', 'Show S01E03.2 Name', 'Show S01E40 Name']
	);
	assert.deepEqual([...(p?.done ?? [])], ['S01E01', 'S01E02', 'S01E03.2']);
	assert.equal(p?.current, 'S01E04');
});

test('episodeProgress reads an already_present title in the server form, with and without year', () => {
	assert.deepEqual(presentDone(['S01E01'], ['Example 2024 S01E01 Pilot']), ['S01E01']);
	assert.deepEqual(presentDone(['S01E01'], ['Example S01E01 Pilot']), ['S01E01']);
	assert.deepEqual(presentDone(['S01E01'], ['Example S01E01']), ['S01E01']); // no name
});

test('episodeProgress matches a part code only to that part in already_present', () => {
	assert.deepEqual(presentDone(['S01E01.2'], ['Example S01E01.2 Pilot']), ['S01E01.2']);
	assert.deepEqual(presentDone(['S01E01.2'], ['Example S01E01 Pilot']), []);
	assert.deepEqual(presentDone(['S01E01.2'], ['Example S01E01.20 X']), []);
	assert.deepEqual(presentDone(['S01E01.2'], ['Example S01E01.1 Pilot']), []);
});

test('episodeProgress makes no false already_present match', () => {
	assert.deepEqual(presentDone(['S01E01'], ['Example S01E010 X']), []);
	assert.deepEqual(presentDone(['S01E01'], ['Example S01E01.2 X']), []);
	assert.deepEqual(presentDone(['S01E01'], ['Example S02E01 X', 'Example XS01E01 X']), []);
	// A dated episode has no SxxEyy code in its title.
	assert.deepEqual(presentDone(['S01E01'], ['Example 2024 2024-01-05 Pilot']), []);
});

test('episodeProgress does not count a whole episode done from its parts in already_present', () => {
	// The archive names each part, and a title list cannot tell whether every part is in it.
	assert.deepEqual(
		presentDone(['S01E01'], ['Example S01E01.1 Pilot', 'Example S01E01.2 Pilot']),
		[]
	);
});

test('episodeProgress matches already_present case-insensitively, and takes an empty or absent list', () => {
	assert.deepEqual(presentDone(['S01E01'], ['example s01e01 pilot']), ['S01E01']);
	assert.deepEqual(presentDone(['s01e01.2'], ['EXAMPLE S01E01.2 PILOT']), ['s01e01.2']);
	assert.deepEqual(presentDone(['S01E01'], []), []);
	assert.deepEqual(presentDone(['S01E01']), []);
	assert.equal(episodeProgress([], [], ['Example S01E01 Pilot']), null);
});
