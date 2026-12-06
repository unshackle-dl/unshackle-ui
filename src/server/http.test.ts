import { describe, expect, it } from 'vitest';
import { refuseCrossSiteWrite } from './http';

const URL_ = 'http://localhost:3000/api/tracking';

function req(method: string, headers: Record<string, string> = {}, url = URL_): Request {
	return new Request(url, { method, headers });
}

async function status(r: Request): Promise<number | null> {
	const res = refuseCrossSiteWrite(r);
	if (!res) return null;
	// Every refusal carries the same JSON error shape as the rest of the API.
	expect(typeof (await res.json()).error).toBe('string');
	return res.status;
}

const JSON_ = { 'Content-Type': 'application/json' };

describe('refuseCrossSiteWrite', () => {
	it('refuses the CORS-simple text/plain POST another site can send', async () => {
		expect(
			await status(req('POST', { 'Content-Type': 'text/plain', Origin: 'https://evil.example' }))
		).toBe(403);
	});

	it('refuses a cross-site Origin even with a JSON body', async () => {
		expect(await status(req('POST', { ...JSON_, Origin: 'https://evil.example' }))).toBe(403);
		expect(await status(req('PUT', { ...JSON_, Origin: 'http://localhost:3001' }))).toBe(403);
		expect(await status(req('PATCH', { ...JSON_, Origin: 'null' }))).toBe(403);
	});

	it('refuses cross-site and same-site fetch metadata', async () => {
		expect(await status(req('POST', { ...JSON_, 'Sec-Fetch-Site': 'cross-site' }))).toBe(403);
		expect(await status(req('POST', { ...JSON_, 'Sec-Fetch-Site': 'same-site' }))).toBe(403);
		expect(await status(req('DELETE', { 'Sec-Fetch-Site': 'cross-site' }))).toBe(403);
	});

	it("lets the app's own browser client through, including a DELETE with no body", async () => {
		const own = { ...JSON_, 'Sec-Fetch-Site': 'same-origin', Origin: 'http://localhost:3000' };
		expect(await status(req('POST', own))).toBeNull();
		expect(await status(req('PUT', own))).toBeNull();
		expect(await status(req('PATCH', own))).toBeNull();
		expect(await status(req('DELETE', own))).toBeNull();
		expect(await status(req('DELETE', { 'Sec-Fetch-Site': 'same-origin' }))).toBeNull();
		expect(await status(req('POST', { ...JSON_, 'Sec-Fetch-Site': 'none' }))).toBeNull();
	});

	it('compares Origin by host, so a TLS-terminating proxy still matches', async () => {
		expect(
			await status(
				req('POST', {
					'Content-Type': 'application/json; charset=utf-8',
					Origin: 'https://localhost:3000'
				})
			)
		).toBeNull();
	});

	it('lets requests with neither header through: curl, scripts', async () => {
		expect(await status(req('POST', JSON_))).toBeNull();
		expect(await status(req('DELETE'))).toBeNull();
	});

	it('refuses a write body that is not declared as JSON', async () => {
		expect(await status(req('POST', { 'Content-Type': 'text/plain' }))).toBe(415);
		expect(await status(req('POST'))).toBe(415);
		expect(await status(req('PUT', { 'Content-Type': 'application/x-www-form-urlencoded' }))).toBe(
			415
		);
	});

	it('leaves reads alone', async () => {
		expect(await status(req('GET', { 'Sec-Fetch-Site': 'cross-site' }))).toBeNull();
		expect(await status(req('HEAD', { Origin: 'https://evil.example' }))).toBeNull();
	});

	it('guards every spelling of the path the router still matches', async () => {
		for (const path of ['/API/tracking', '/%61pi/tracking', '/tracking'])
			expect(
				await status(
					req('POST', { ...JSON_, Origin: 'https://evil.example' }, `http://localhost:3000${path}`)
				)
			).toBe(403);
	});
});
