import assert from 'node:assert/strict';
import { test } from 'vitest';
import { TrackingError } from '../tracking/client.ts';
import { ApiError, errorMessage } from './client.ts';

test('errorMessage reads the message of any Error, without the class name', () => {
	assert.equal(errorMessage(new TrackingError(500, 'boom')), 'boom');
	assert.equal(errorMessage(new Error('Select an episode.')), 'Select an episode.');
	assert.equal(errorMessage(new TypeError('Failed to fetch')), 'Failed to fetch');
	assert.equal(errorMessage(new ApiError(404, 'title not found')), 'title not found');
});

test('errorMessage stringifies a thrown non-Error', () => {
	assert.equal(errorMessage('x'), 'x');
});
