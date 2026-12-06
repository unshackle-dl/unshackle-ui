import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Handler = (ctx: { request: Request }) => Response | Promise<Response>;
let GET: Handler;
let PUT: Handler;
const dir = mkdtempSync(join(tmpdir(), 'settings-route-'));

const URL_ = 'http://localhost:3000/api/tracking/settings';
const key = (k?: string): Record<string, string> => (k ? { 'X-Secret-Key': k } : {});
const get = (k?: string) => GET({ request: new Request(URL_, { headers: key(k) }) });
const put = (body: unknown, k?: string) =>
	PUT({
		request: new Request(URL_, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json', ...key(k) },
			body: JSON.stringify(body)
		})
	});

beforeAll(async () => {
	// config.ts reads env once on import, so it is set before the route is loaded. No API URL
	// keeps the poller inert when a PUT restarts it.
	process.env.TRACKING_DB_PATH = join(dir, 't.db');
	process.env.UNSHACKLE_API_URL = '';
	process.env.UNSHACKLE_API_KEY = 'envkey';
	const { Route } = await import('./api.tracking.settings');
	({ GET, PUT } = Route.options.server!.handlers as unknown as Record<string, Handler>);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('/api/tracking/settings with a server key', () => {
	it('refuses a read or a write without the key, and stores nothing', async () => {
		expect((await get()).status).toBe(401);
		expect((await get('wrong')).status).toBe(401);
		const res = await put({ webhookUrl: 'http://127.0.0.1:9/x' });
		expect(res.status).toBe(401);
		expect((await res.json()).error).toMatch(/Settings page/);
		expect((await (await get('envkey')).json()).webhook_url.source).toBe('default');
	});

	it('checks the old key on a key change, then takes the new one and the env key', async () => {
		expect((await put({ apiKey: 'webkey' }, 'webkey')).status).toBe(401);
		expect((await put({ apiKey: 'webkey' }, 'envkey')).status).toBe(200);
		expect((await get('webkey')).status).toBe(200);
		expect((await get('envkey')).status).toBe(200);
		expect((await get('wrong')).status).toBe(401);
		expect((await put({ apiKey: null }, 'webkey')).status).toBe(200);
		expect((await get('webkey')).status).toBe(401);
	});
});
