import { describe, expect, it } from 'vitest';
import { startInstance } from './start';

// The guard's rules are tested in src/server/http.test.ts; this only proves the global
// middleware runs it, so deleting the wiring turns the suite red.
describe('startInstance request middleware', () => {
	it('refuses a cross-site write before the route handler runs', async () => {
		const options = await startInstance.getOptions();
		const server = options.requestMiddleware?.[0]?.options.server as unknown as (ctx: {
			request: Request;
			next: () => string;
		}) => Response | string;
		const run = (headers: Record<string, string>) =>
			server({
				request: new Request('http://localhost:3000/api/tracking', { method: 'POST', headers }),
				next: () => 'handler'
			});
		expect(
			(run({ 'Content-Type': 'text/plain', Origin: 'https://evil.example' }) as Response).status
		).toBe(403);
		expect(run({ 'Content-Type': 'application/json' })).toBe('handler');
	});
});
