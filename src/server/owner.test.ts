import { describe, expect, it } from 'vitest';
import { holdsServerKey } from './owner';

const req = (key?: string) =>
	new Request('http://localhost:3000/api/tracking/settings', {
		headers: key === undefined ? {} : { 'X-Secret-Key': key }
	});

describe('holdsServerKey', () => {
	it('lets every caller through when the server has no key, since there is none to steal', () => {
		expect(holdsServerKey(req(), '', '')).toBe(true);
		expect(holdsServerKey(req('anything'), '', '')).toBe(true);
	});

	it('accepts the exact key in force', () => {
		expect(holdsServerKey(req('s3cret'), 's3cret', '')).toBe(true);
		expect(holdsServerKey(req('s3cret'), 's3cret', 's3cret')).toBe(true);
	});

	it('refuses a missing, empty, wrong or wrong-length key', () => {
		expect(holdsServerKey(req(), 's3cret', '')).toBe(false);
		expect(holdsServerKey(req(''), 's3cret', '')).toBe(false);
		expect(holdsServerKey(req('s3creT'), 's3cret', '')).toBe(false);
		expect(holdsServerKey(req('s3cret2'), 's3cret', '')).toBe(false);
	});

	it('also accepts the env key once the dialog has replaced it, so env vars can undo that', () => {
		expect(holdsServerKey(req('envkey'), 'webkey', 'envkey')).toBe(true);
		expect(holdsServerKey(req('webkey'), 'webkey', 'envkey')).toBe(true);
		expect(holdsServerKey(req('other'), 'webkey', 'envkey')).toBe(false);
	});

	it('never lets an empty or missing header through, with or without an env key', () => {
		expect(holdsServerKey(req(''), 'webkey', 'envkey')).toBe(false);
		expect(holdsServerKey(req(), 'webkey', 'envkey')).toBe(false);
		expect(holdsServerKey(req(''), 'webkey', '')).toBe(false);
	});
});
