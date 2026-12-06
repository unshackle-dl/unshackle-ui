import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOverrides, config } from './config';
import { history } from './upstream';

const URL_WITH_CREDS = 'http://user:hunter2@api.test:8786';

/** The message history() rejects with. */
const failure = () =>
	history().then(
		() => '',
		(e: Error) => e.message
	);

afterEach(() => {
	applyOverrides({});
	vi.unstubAllGlobals();
});

describe('upstream request', () => {
	it('names the host, never the full URL, when the API is unreachable', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
		config.apiUrl = URL_WITH_CREDS;

		const message = await failure();
		expect(message).toContain('api.test:8786');
		expect(message).not.toContain('hunter2');
	});

	it('points at the setting where the URL came from', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

		applyOverrides({ apiUrl: URL_WITH_CREDS });
		expect(await failure()).toContain('the API URL on the Tracking page');

		applyOverrides({});
		expect(await failure()).toContain('UNSHACKLE_API_URL');
	});

	describe('when the API stops answering', () => {
		// The real deadline is minutes long; shorten it rather than wait.
		const timeout = AbortSignal.timeout.bind(AbortSignal);
		beforeEach(() => {
			vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(5));
		});
		afterEach(() => vi.restoreAllMocks());

		/** A stream that never ends, and fails the way fetch's would once `signal` aborts. */
		const hang = (signal: AbortSignal) =>
			new ReadableStream({
				start: (c) => signal.addEventListener('abort', () => c.error(signal.reason))
			});

		it('gives up waiting for the response and says the API was slow', async () => {
			vi.stubGlobal(
				'fetch',
				vi.fn(
					(_: string, init: RequestInit) =>
						new Promise((_, reject) =>
							init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
						)
				)
			);
			expect(await failure()).toMatch(/^The API at .+ did not answer within/);
		});

		it('gives up reading a body that never ends, with the same message', async () => {
			vi.stubGlobal(
				'fetch',
				vi.fn(async (_: string, init: RequestInit) => new Response(hang(init.signal!)))
			);
			expect(await failure()).toMatch(/^The API at .+ did not answer within/);
		});
	});
});
