// The scan core against a real in-memory sqlite. Only the network edges are mocked
// (upstream listing and history, the webhook), so these tests prove the SQL too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	// Before config.ts is evaluated: it reads the path once, at import.
	process.env.TRACKING_DB_PATH = ':memory:';
});

vi.mock('./upstream', async (importOriginal) => ({
	...(await importOriginal<typeof import('./upstream')>()),
	listTitles: vi.fn(),
	history: vi.fn()
}));
vi.mock('./webhook', () => ({ notifyScan: vi.fn() }));

import { Route as StatusRoute } from '../routes/api.tracking.status';
import { config } from './config';
import { createTrack, getDb, getItems, getTrack, lastScan, openScan, reapStaleScans } from './db';
import { correlateHistory } from './history';
import { runScan } from './scan';
import { history, listTitles } from './upstream';
import { notifyScan } from './webhook';

const OWNER = 'anonymous';

function addTrack(label = 'Show') {
	return createTrack({
		kind: 'series',
		label,
		payload: { service: 'NF', title_id: label },
		preset: {},
		codes: [],
		baseline: true,
		owner: OWNER
	});
}

/** A listing that stays pending until the test releases it, so a sweep can be caught mid-run. */
function holdListing() {
	let release!: () => void;
	vi.mocked(listTitles).mockImplementation(
		() => new Promise((resolve) => (release = () => resolve([])))
	);
	return () => release();
}

/** Makes every write to `table` fail the way a full disk or a locked file would. */
function failWrites(table: 'track' | 'scan') {
	getDb().exec(
		`CREATE TRIGGER fail_${table} BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END`
	);
}

async function statusGet() {
	// The route's handler map is not part of its public type, so reach it through options.
	const get = (StatusRoute.options as any).server.handlers.GET;
	const res: Response = await get({ request: new Request('http://ui.test/api/tracking/status') });
	return res.json();
}

beforeEach(() => {
	config.staggerMs = 1;
	vi.mocked(history).mockResolvedValue({ history: [] } as never);
	vi.mocked(listTitles).mockResolvedValue([]);
});

afterEach(() => {
	globalThis.__unshackleTrackingDb?.close();
	globalThis.__unshackleTrackingDb = undefined;
	globalThis.__unshackleScan = undefined;
	vi.clearAllMocks();
});

describe('runScan', () => {
	it('hands a second caller the sweep already running instead of starting another', async () => {
		addTrack();
		const release = holdListing();

		const first = await runScan({ trigger: 'manual' });
		const second = await runScan({ trigger: 'manual' });
		expect(first.started).toBe(true);
		expect(second).toMatchObject({ started: false, scan_id: first.scan_id });

		release();
		await expect(first.done).resolves.toMatchObject({ checked: 1, error_count: 0 });
		expect(globalThis.__unshackleScan).toBeUndefined();
		expect(openScan()).toBeNull();
	});

	it('records a failed check on the record and still advances last_checked', async () => {
		const track = addTrack();
		vi.mocked(listTitles).mockRejectedValue(new Error('403 Forbidden'));

		const scan = await runScan({ trigger: 'manual' });
		await expect(scan.done).resolves.toMatchObject({ checked: 1, error_count: 1 });

		const after = getTrack(track.id, OWNER)!;
		expect(after.last_error).toBe('403 Forbidden');
		expect(after.last_checked).not.toBeNull();
		expect(lastScan()).toMatchObject({ error_count: 1, checked: 1 });
		expect(lastScan()!.finished_at).not.toBeNull();
	});

	it('resolves done and closes the scan when recording a failure itself fails', async () => {
		addTrack();
		vi.mocked(listTitles).mockRejectedValue(new Error('403 Forbidden'));
		failWrites('track');
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});

		const scan = await runScan({ trigger: 'manual' });
		await expect(scan.done).resolves.toMatchObject({ checked: 1, error_count: 1 });
		expect(lastScan()!.finished_at).not.toBeNull();
		expect(log).toHaveBeenCalled();
	});

	it('resolves done and still sends the summary when closing the scan row fails', async () => {
		addTrack();
		failWrites('scan');
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});

		const scan = await runScan({ trigger: 'manual' });
		await expect(scan.done).resolves.toMatchObject({ checked: 1 });
		expect(notifyScan).toHaveBeenCalledOnce();
		expect(globalThis.__unshackleScan).toBeUndefined();
		expect(log).toHaveBeenCalled();
	});

	it('leaves no open scan row when reading the targets throws', async () => {
		// A hand-edited row with a payload that is not JSON: toRecord throws on it.
		getDb().exec(
			`INSERT INTO track (id, kind, label, payload, preset, added_at)
			 VALUES ('bad', 'series', 'Bad', '{not json', '{}', '2026-01-01T00:00:00.000Z')`
		);

		await expect(runScan({ trigger: 'manual' })).rejects.toThrow();
		expect(openScan()).toBeNull();
	});
});

describe('correlateHistory', () => {
	const entry = (over: object) => ({
		status: 'completed',
		service: 'NF',
		title_id: 'Show',
		created_time: '2026-12-31T00:00:00+00:00',
		completed_time: '2026-12-31T00:01:00+00:00',
		output_files: [],
		parameters: {},
		...over
	});

	it('marks the codes in already_present seen, and reads an entry without the field', async () => {
		const track = createTrack({
			kind: 'series',
			label: 'Show',
			payload: { service: 'NF', title_id: 'Show' },
			preset: {},
			codes: [{ code: 'S01E01' }, { code: 'S01E02' }, { code: 'S01E03.2' }],
			baseline: false,
			owner: OWNER
		});
		vi.mocked(history).mockResolvedValue({
			history: [
				entry({
					already_present: [{ title: 'Show 2024 S01E01 Pilot' }, { title: 'Show S01E03.2 Name' }]
				}),
				entry({}) // an older server: no already_present, no files
			]
		} as never);

		expect(await correlateHistory()).toBe(2);
		expect(getItems(track.id).map((i) => [i.code, i.seen_via])).toEqual([
			['S01E01', 'download'],
			['S01E02', null],
			['S01E03.2', 'download']
		]);
	});
});

describe('reaping', () => {
	it('closes a scan row left open past the bound, and only that one', () => {
		const db = getDb();
		db.exec(`INSERT INTO scan (started_at, trigger) VALUES ('2000-01-01T00:00:00.000Z', 'poll')`);
		expect(reapStaleScans(60_000)).toBe(1);
		expect(openScan()).toBeNull();

		db.prepare(`INSERT INTO scan (started_at, trigger) VALUES (?, 'poll')`).run(
			new Date().toISOString()
		);
		expect(reapStaleScans(60_000)).toBe(0);
		expect(openScan()).not.toBeNull();
	});

	it('keeps an old scan row while its sweep is still stamping tracks', () => {
		// Another process's sweep: older than the bound, but it checked a track just now.
		const track = addTrack();
		getDb().exec(
			`INSERT INTO scan (started_at, trigger) VALUES ('2000-01-01T00:00:00.000Z', 'poll')`
		);
		getDb()
			.prepare('UPDATE track SET last_checked = ? WHERE id = ?')
			.run(new Date().toISOString(), track.id);
		expect(reapStaleScans(60_000)).toBe(0);

		getDb().exec(`UPDATE track SET last_checked = '2000-01-01T00:00:00.000Z'`);
		expect(reapStaleScans(60_000)).toBe(1);
	});

	it('never reaps the sweep this process is still running, however old its row', async () => {
		addTrack();
		const release = holdListing();
		const scan = await runScan({ trigger: 'manual' });
		getDb().exec(`UPDATE scan SET started_at = '2000-01-01T00:00:00.000Z'`);

		// A dead process's row beside it is still reaped.
		getDb().exec(
			`INSERT INTO scan (started_at, trigger) VALUES ('2000-01-01T00:00:00.000Z', 'poll')`
		);

		const status = await statusGet();
		expect(status.running).toBe(true);
		expect(openScan()?.id).toBe(scan.scan_id);
		expect(
			getDb().prepare('SELECT COUNT(*) AS n FROM scan WHERE finished_at IS NULL').get()
		).toEqual({ n: 1 });

		release();
		await scan.done;
	});
});
