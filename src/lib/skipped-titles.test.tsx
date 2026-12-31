import assert from 'node:assert/strict';
import { test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HistoryEntry } from './api/types';
import SkippedTitles from './components/SkippedTitles';

const entry: HistoryEntry = {
	job_id: 'j1',
	service: 'EXAMPLE',
	title_id: 't1',
	title: 'Example',
	status: 'completed',
	created_time: '2026-12-31T00:00:00+00:00',
	completed_time: null,
	output_files: [],
	skipped_titles: [
		{ title: 'Example S01E02', reason: 'no en audio' },
		{ title: 'Example S01E03', reason: 'no en audio' }
	],
	already_present: [{ title: 'Example S01E01' }],
	error_message: null
};

test('a history entry shows its skipped and already downloaded titles', () => {
	const html = renderToStaticMarkup(<SkippedTitles {...entry} />);
	assert.match(html, /2 titles skipped · Example S01E02, Example S01E03/);
	assert.match(html, /1 title already downloaded · Example S01E01/);
	assert.match(html, /title="Example S01E02: no en audio\nExample S01E03: no en audio"/);
});

test('an entry from an older server, with neither field, shows nothing', () => {
	assert.equal(renderToStaticMarkup(<SkippedTitles />), '');
});
