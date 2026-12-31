import { blankValues, coerce, type Field } from './options';
import type { DownloadRequest } from './api/types';

// Advanced /api/download options beyond the primary chip selectors, grouped for authoring.

const GROUPS: { group: string; fields: Omit<Field, 'group'>[] }[] = [
	{
		group: 'Track scope',
		fields: [
			{ key: 'video_only', type: 'bool', label: 'Video only' },
			{ key: 'audio_only', type: 'bool', label: 'Audio only' },
			{ key: 'subs_only', type: 'bool', label: 'Subtitles only' },
			{ key: 'chapters_only', type: 'bool', label: 'Chapters only' },
			{ key: 'no_video', type: 'bool', label: 'No video' },
			{ key: 'no_audio', type: 'bool', label: 'No audio' },
			{ key: 'no_subs', type: 'bool', label: 'No subtitles' },
			{ key: 'no_chapters', type: 'bool', label: 'No chapters' }
		]
	},
	{
		group: 'Quality selection',
		fields: [
			{
				key: 'best_available',
				type: 'bool',
				label: 'Best available',
				help: 'Continue with best available if requested quality is unavailable'
			},
			{
				key: 'worst',
				type: 'bool',
				label: 'Worst',
				help: 'Lowest bitrate within the quality (needs quality)'
			},
			{ key: 'repack', type: 'bool', label: 'REPACK tag' },
			{ key: 'latest_episode', type: 'bool', label: 'Latest episode only' },
			{
				key: 'latest_episodes',
				type: 'int',
				label: 'Latest N episodes',
				help: 'Only the N newest episodes; overrides Latest episode only'
			},
			{
				key: 'max_downloads',
				type: 'int',
				label: 'Max titles',
				help: 'Stop the job after N titles have downloaded'
			},
			{
				key: 'skip_missing',
				type: 'bool',
				label: 'Skip incomplete titles',
				help: 'Skip a title that misses a required language or track and continue with the next'
			},
			{
				key: 'skip_existing',
				type: 'bool',
				label: 'Skip existing',
				help: 'Skip what the completion archive of this API key records as complete'
			},
			{
				key: 'force',
				type: 'bool',
				label: 'Ignore archive',
				help: 'Download even if the completion archive records the title'
			}
		]
	},
	{
		group: 'Video',
		fields: [
			{ key: 'vbitrate', type: 'int', label: 'Video bitrate (kbps)' },
			{
				key: 'vbitrate_range',
				type: 'text',
				label: 'Video bitrate range (kbps)',
				placeholder: '6000-7000',
				help: 'Highest bitrate in the window; not with Video bitrate'
			},
			{
				key: 'generate_dv',
				type: 'bool',
				label: 'Generate Dolby Vision',
				help: 'Make Dolby Vision from HDR10+ or HDR10; needs HYBRID, HDR10 or HDR10P in range'
			}
		]
	},
	{
		group: 'Audio',
		fields: [
			{ key: 'acodec', type: 'csv', label: 'Audio codec', placeholder: 'AAC, EC3, AC3…' },
			{ key: 'abitrate', type: 'int', label: 'Audio bitrate (kbps)' },
			{
				key: 'abitrate_range',
				type: 'text',
				label: 'Audio bitrate range (kbps)',
				placeholder: '128-256',
				help: 'Highest bitrate in the window; not with Audio bitrate'
			},
			{ key: 'channels', type: 'num', label: 'Channels', placeholder: '2.0, 5.1, 7.1' },
			{ key: 'no_atmos', type: 'bool', label: 'Exclude Atmos' },
			{ key: 'audio_description', type: 'bool', label: 'Audio description' },
			{
				key: 'audio_description_only',
				type: 'bool',
				label: 'Audio description only',
				help: 'Only the audio-description tracks; not with no audio or video/subs/chapters only'
			},
			{ key: 'split_audio', type: 'bool', label: 'Split audio per codec' }
		]
	},
	{
		group: 'Subtitles & languages',
		fields: [
			{ key: 'forced_subs', type: 'bool', label: 'Forced subtitles' },
			{
				key: 'forced_subs_only',
				type: 'bool',
				label: 'Forced subtitles only',
				help: 'Only forced subtitles; not with no subs or video/audio/chapters only'
			},
			{
				key: 'exact_lang',
				type: 'bool',
				label: 'Exact language match',
				help: 'A bare tag (es) takes only the variant it means (es-ES), never another region'
			},
			{ key: 'require_subs', type: 'csv', label: 'Require subtitle langs', placeholder: 'en, es…' },
			{ key: 'sub_format', type: 'text', label: 'Subtitle format', placeholder: 'SRT, VTT…' },
			{
				key: 'sub_font',
				type: 'text',
				label: 'Subtitle font',
				help: 'For subtitles converted to ASS; implies subtitle format ASS'
			},
			{
				key: 'skip_subtitle_errors',
				type: 'bool',
				label: 'Skip failed subtitles',
				help: 'Skip a subtitle that fails to download and keep the other tracks'
			},
			{ key: 'lang', type: 'csv', label: 'Video+audio lang', placeholder: 'orig, en…' },
			{ key: 'v_lang', type: 'csv', label: 'Video lang' },
			{
				key: 'forced_s_lang',
				type: 'csv',
				label: 'Forced subtitle langs',
				help: 'Implies forced subtitles; a - prefix excludes'
			},
			{
				key: 'require_audio',
				type: 'csv',
				label: 'Require audio langs',
				help: 'Fail the job if any is missing'
			},
			{
				key: 'require_video',
				type: 'csv',
				label: 'Require video langs',
				help: 'Fail the job if any is missing'
			}
		]
	},
	{
		group: 'Output',
		fields: [
			{ key: 'profile', type: 'text', label: 'Profile' },
			{ key: 'tag', type: 'text', label: 'Group tag' },
			{
				key: 'output_dir',
				type: 'text',
				label: 'Output directory',
				help: "Relative to the server's downloads directory"
			},
			{ key: 'no_folder', type: 'bool', label: 'No TV folder' },
			{ key: 'no_source', type: 'bool', label: 'No source tag' },
			{ key: 'no_mux', type: 'bool', label: 'No mux' },
			{
				key: 'no_attachments',
				type: 'bool',
				label: 'No attachments',
				help: 'Skip cover art and subtitle fonts'
			}
		]
	},
	{
		group: 'Pipeline',
		fields: [
			{ key: 'workers', type: 'int', label: 'Workers per track' },
			{ key: 'downloads', type: 'int', label: 'Concurrent tracks' },
			{
				key: 'adaptive_workers',
				type: 'bool',
				label: 'Adaptive workers',
				help: 'Scale connections per track by the measured speed; off keeps the worker count fixed',
				default: true
			},
			{
				key: 'max_adaptive_workers',
				type: 'int',
				label: 'Max connections per track',
				help: 'Ceiling for adaptive workers; default is workers, else 64'
			},
			{
				key: 'continue_downloads',
				type: 'bool',
				label: 'Resume downloads',
				help: 'Keep finished segments and resume a failed download'
			},
			{ key: 'slow', type: 'text', label: 'Slow delay', placeholder: 'true or 20-40' },
			{ key: 'skip_dl', type: 'bool', label: 'Keys only (skip download)' },
			{ key: 'export', type: 'bool', label: 'Export manifest JSON' },
			{ key: 'cdm_only', type: 'bool', label: 'CDM only for keys' },
			{
				key: 'license_first',
				type: 'bool',
				label: 'License first',
				help: 'Get the keys of every track of a title before any track downloads'
			},
			{
				key: 'all_drm',
				type: 'bool',
				label: 'All DRM systems',
				help: 'License Widevine and PlayReady per track; not with CDM device'
			},
			{
				key: 'sample',
				type: 'text',
				label: 'Sample only',
				placeholder: 'true or 0-60',
				help: 'Download a clip instead of the full title (seconds)'
			},
			{
				key: 'include_sample',
				type: 'bool',
				label: 'Include sample',
				help: 'Also save a sample clip beside the full download; not with Sample only'
			},
			{
				key: 'cdm',
				type: 'text',
				label: 'CDM device',
				help: 'Server CDM to license with; needs serve.cdm_overrides'
			},
			{ key: 'enrich', type: 'bool', label: 'Enrich title/year' }
		]
	},
	{
		group: 'Tagging IDs',
		fields: [
			{ key: 'tmdb_id', type: 'int', label: 'TMDB ID' },
			{ key: 'imdb_id', type: 'text', label: 'IMDB ID', placeholder: 'tt1375666' },
			{ key: 'anilist_id', type: 'text', label: 'AniList ID', placeholder: '21 or mal:21' },
			{
				key: 'daily',
				type: 'bool',
				label: 'Daily episodes',
				help: 'Fill missing air dates from TVDB (needs enrich)'
			}
		]
	},
	{
		group: 'Proxy',
		fields: [
			{ key: 'proxy', type: 'text', label: 'Proxy', placeholder: 'URI or country code' },
			{ key: 'no_proxy', type: 'bool', label: 'Disable proxy' },
			{ key: 'no_proxy_download', type: 'bool', label: 'Bypass proxy for segments' },
			{
				key: 'proxy_download',
				type: 'text',
				label: 'Download proxy',
				help: 'Segments only; manifest, license and auth use Proxy'
			}
		]
	},
	{
		group: 'Cache',
		fields: [
			{ key: 'no_cache', type: 'bool', label: 'Bypass title cache' },
			{ key: 'reset_cache', type: 'bool', label: 'Reset title cache' }
		]
	}
];

export const ADVANCED_FIELDS: Field[] = GROUPS.flatMap((g) =>
	g.fields.map((f) => ({ ...f, group: g.group }))
);

export const blankAdvanced = (): Record<string, string | boolean> => blankValues(ADVANCED_FIELDS);

export const buildAdvanced = (values: Record<string, string | boolean>): Partial<DownloadRequest> =>
	coerce(ADVANCED_FIELDS, values);

const PART_CODE = /^(.+)\.(\d+)$/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A part selects as "S01E01.2" but lands on disk as "S01E01.Part.2", in whichever
// separator the series template uses. Substring matching cannot work here: plain
// "S01E01.2" also matches "S01E01.2160p".
function outputMatcher(code: string): (upperFile: string) => boolean {
	const up = code.toUpperCase();
	const m = PART_CODE.exec(up);
	if (!m) return (f) => f.includes(up);
	const re = new RegExp(`${escapeRe(m[1])}[^0-9A-Z]*PART[^0-9A-Z]*${m[2]}(?![0-9])`);
	return (f) => re.test(f);
}

// An already_present title names its episode in the -w form ("Show S01E01.2 Name"), not the filename form.
function titleMatcher(code: string): (upperTitle: string) => boolean {
	const re = new RegExp(`(?<![0-9A-Z])${escapeRe(code.toUpperCase())}(?![0-9A-Z.])`);
	return (t) => re.test(t);
}

/**
 * An episode is done once its SxxEyy code appears in an output filename, or in the title of an
 * `already_present` entry (the completion archive already has it).
 */
export function episodeProgress(
	wanted: string[] | string | undefined,
	outputFiles: string[] | undefined,
	presentTitles: string[] = []
): { wanted: string[]; done: Set<string>; current: string | null } | null {
	// The server may hand back `wanted` as a single string rather than a list.
	const codes = Array.isArray(wanted) ? wanted : wanted ? [wanted] : [];
	if (!codes.length) return null;
	const files = (outputFiles ?? []).map((f) => f.toUpperCase());
	const present = presentTitles.map((t) => t.toUpperCase());
	const done = new Set(
		codes.filter((c) => files.some(outputMatcher(c)) || present.some(titleMatcher(c)))
	);
	return { wanted: codes, done, current: codes.find((c) => !done.has(c)) ?? null };
}
