import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { test, vi } from 'vitest';
import { api } from './api/client.ts';
import { settings } from './config.ts';
import { servicesQuery, servicesQueryFor } from './queries.ts';

test('the services query is keyed by the remote it lists through', () => {
	assert.notDeepEqual(servicesQueryFor('x').queryKey, servicesQueryFor('').queryKey);
});

test('servicesQueryFor fetches through its own remote, not the Settings one', async () => {
	const services = vi.spyOn(api, 'services').mockResolvedValue([]);
	try {
		await new QueryClient().fetchQuery(servicesQueryFor('x'));
		assert.deepEqual(services.mock.calls, [['x']]);
	} finally {
		services.mockRestore();
	}
});

test('servicesQuery is the entry of the Settings remote, and follows a switch', () => {
	const before = settings.get();
	try {
		settings.set({ ...before, remote: 'x' });
		assert.deepEqual(servicesQuery.queryKey, servicesQueryFor('x').queryKey);
		settings.set({ ...before, remote: '' });
		assert.deepEqual(servicesQuery.queryKey, servicesQueryFor('').queryKey);
	} finally {
		settings.set(before);
	}
});
