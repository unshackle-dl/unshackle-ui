import assert from 'node:assert/strict';
import {
	environmentManager,
	focusManager,
	onlineManager,
	QueryClient,
	QueryObserver
} from '@tanstack/react-query';
import { test, vi } from 'vitest';
import type { Job } from './api/types.ts';
import { isActive, isFinished, isRetryable, jobView, pollDelay, tone } from './job.ts';

const job = (over: Partial<Job>): Job => ({ job_id: 'j1', status: 'queued', ...over });

test('status predicates classify active vs terminal', () => {
	assert.ok(isActive('downloading'));
	assert.ok(isActive('MUXING')); // case-insensitive
	assert.ok(isFinished('completed'));
	assert.ok(isRetryable('failed'));
	assert.ok(isRetryable('cancelled'));
	assert.equal(isRetryable('completed'), false);
});

test('tone maps status to a colour bucket', () => {
	assert.equal(tone('completed'), 'green');
	assert.equal(tone('failed'), 'red');
	assert.equal(tone('cancelled'), 'neutral');
	assert.equal(tone('downloading'), 'accent');
	assert.equal(tone('weird-unknown'), 'amber');
});

test('jobView labels a running keys-only job "obtaining keys"', () => {
	const v = jobView(job({ status: 'downloading', parameters: { skip_dl: true }, title: 'Show' }));
	assert.equal(v.label, 'Show');
	assert.ok(v.active);
	assert.ok(v.keysOnly);
	assert.equal(v.statusLabel, 'obtaining keys');
	assert.equal(v.doneLabel, 'Keys obtained');
});

test('jobView label falls back title → title_id → job_id', () => {
	assert.equal(jobView(job({ title_id: 'abc' })).label, 'abc');
	assert.equal(jobView(job({})).label, 'j1');
});

test('jobView progress is null when finished, determinate when a percent exists', () => {
	assert.equal(jobView(job({ status: 'completed' })).progress, null);
	const running = jobView(job({ status: 'downloading', progress: 42 }));
	assert.deepEqual(running.progress, { muxing: false, determinate: true, percent: 42 });
	// muxing phase overrides determinate even with a number present
	const mux = jobView(job({ status: 'muxing', phase: 'muxing', progress: 99 }));
	assert.equal(mux.progress?.muxing, true);
	assert.equal(mux.progress?.determinate, false);
});

test('jobView clamps percent into 0..100', () => {
	assert.equal(jobView(job({ status: 'downloading', progress: 250 })).progress?.percent, 100);
	assert.equal(jobView(job({ status: 'downloading', progress: -5 })).progress?.percent, 0);
});

test('jobView surfaces current episode from output files while active', () => {
	const v = jobView(
		job({
			status: 'downloading',
			parameters: { wanted: ['S01E01', 'S01E02'] },
			output_files: ['Show.S01E01.mkv']
		})
	);
	assert.equal(v.episodes?.done.size, 1);
	assert.equal(v.current, 'S01E02');
});

// dl.py builds current_title as SxxEyy[.part], the same shape wantedCode() produces,
// so it matches a chip in the wanted list.
test('jobView surfaces the running part from current_title', () => {
	const v = jobView(
		job({
			status: 'downloading',
			current_title: 'S01E01.2',
			parameters: { wanted: ['S01E01.1', 'S01E01.2', 'S01E01.3'] },
			output_files: ['Show.S01E01.Part.1.mkv']
		})
	);
	assert.equal(v.episodes?.done.size, 1);
	assert.equal(v.current, 'S01E01.2');
	assert.ok(v.episodes?.wanted.includes('S01E01.2'));
});

test('jobView counts the episodes of already_present as done, and none without the field', () => {
	const finished = {
		status: 'completed',
		parameters: { wanted: ['S01E01', 'S01E02'] },
		output_files: []
	};
	const v = jobView(
		job({ ...finished, already_present: [{ title: 'Example 2024 S01E02 Pilot' }] })
	);
	assert.deepEqual([...(v.episodes?.done ?? [])], ['S01E02']);
	assert.deepEqual([...(jobView(job(finished)).episodes?.done ?? [])], []);
});

test('pollDelay counts the period from the last fetch', () => {
	assert.equal(pollDelay(false, 0, 0), 2000);
	assert.equal(pollDelay(true, 0, 0), 10_000);
	assert.equal(pollDelay(true, 0, 7000), 3000);
	assert.equal(pollDelay(false, 0, 60_000), 1);
	// A clock stepped back an hour still polls within one period.
	assert.equal(pollDelay(false, 3_600_000, 0), 2000);
});

// Wired as src/routes/downloads.tsx wires it, against the real QueryObserver.
test('the jobs poll lets slow responses land, survives streamed writes and idles when hidden or offline', async () => {
	vi.useFakeTimers();
	// Node has no window, so Query would treat it as a server and never start the interval.
	environmentManager.setIsServer(() => false);
	const client = new QueryClient();
	// Subscribes to the focus and online managers, as QueryClientProvider does in the app.
	client.mount();
	let streaming = false;
	let lastFetch = 0;
	let calls = 0;
	const observer = new QueryObserver<{ n: number; patched?: boolean }>(client, {
		queryKey: ['jobs'],
		// Each response takes 3 s, longer than the 2 s period.
		queryFn: () =>
			new Promise<{ n: number }>((r) => setTimeout(r, 3000, { n: ++calls })).finally(
				() => (lastFetch = Date.now())
			),
		refetchInterval: (q) =>
			q.state.fetchStatus === 'idle' && focusManager.isFocused() && pollDelay(streaming, lastFetch),
		refetchOnWindowFocus: true
	});
	const unsubscribe = observer.subscribe(() => {});
	try {
		await vi.advanceTimersByTimeAsync(3000);
		assert.deepEqual(observer.getCurrentResult().data, { n: 1 });
		// The next fetch starts 2 s after the last one ended and is not cancelled by later ticks.
		await vi.advanceTimersByTimeAsync(5000);
		assert.deepEqual(observer.getCurrentResult().data, { n: 2 });

		// A streamed event every 500 ms writes the cache; the 10 s poll still runs.
		streaming = true;
		const sse = setInterval(
			() => client.setQueryData<{ n: number }>(['jobs'], (d) => d && { ...d, patched: true }),
			500
		);
		await vi.advanceTimersByTimeAsync(13_500);
		clearInterval(sse);
		assert.equal(calls, 3);

		focusManager.setFocused(false);
		await vi.advanceTimersByTimeAsync(60_000);
		assert.equal(calls, 3);
		// Showing the tab again fetches at once.
		focusManager.setFocused(undefined);
		await vi.advanceTimersByTimeAsync(0);
		assert.equal(calls, 4);
		await vi.advanceTimersByTimeAsync(3000);

		// Offline, the next poll parks as a paused fetch; no interval spins while it waits.
		onlineManager.setOnline(false);
		await vi.advanceTimersByTimeAsync(10_000);
		assert.equal(observer.getCurrentResult().fetchStatus, 'paused');
		const fetchSpy = vi.spyOn(client.getQueryCache().find({ queryKey: ['jobs'] })!, 'fetch');
		await vi.advanceTimersByTimeAsync(1000);
		assert.equal(fetchSpy.mock.calls.length, 0);
	} finally {
		onlineManager.setOnline(true);
		focusManager.setFocused(undefined);
		environmentManager.setIsServer(() => typeof window === 'undefined');
		unsubscribe();
		client.unmount();
		vi.useRealTimers();
	}
});
