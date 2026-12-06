import { createFileRoute } from '@tanstack/react-router';
import type { TrackingSettings } from '$lib/tracking/types';
import { config, envApiKey } from '../server/config';
import { fail } from '../server/http';
import { holdsServerKey } from '../server/owner';
import { pollerMode } from '../server/poller';
import { settingsView, updateSettings } from '../server/settings';

const current = (): TrackingSettings => ({ ...settingsView(), poller: pollerMode() });

// The key in force when the request arrives: replacing the key takes the old one.
const allowed = (request: Request) => holdsServerKey(request, config.apiKey, envApiKey());

const NO_KEY =
	"This server has an API key. Enter the same key on the Settings page to view or change the server's settings. If you don't know it, set UNSHACKLE_API_KEY on the server, restart it and enter that key.";

export const Route = createFileRoute('/api/tracking/settings')({
	server: {
		handlers: {
			GET: ({ request }) => (allowed(request) ? Response.json(current()) : fail(401, NO_KEY)),

			PUT: async ({ request }) => {
				if (!allowed(request)) return fail(401, NO_KEY);
				let body: unknown;
				try {
					body = await request.json();
				} catch {
					return Response.json({ error: 'Body must be JSON' }, { status: 400 });
				}
				if (typeof body !== 'object' || body === null || Array.isArray(body))
					return Response.json({ error: 'Body must be an object' }, { status: 400 });
				const result = updateSettings(body as Record<string, unknown>);
				if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
				return Response.json(current());
			}
		}
	}
});
