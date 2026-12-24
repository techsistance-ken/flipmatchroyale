import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetDocFromServer = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('firebase/firestore', () => ({
	doc: vi.fn((_db, col, id) => ({ col, id })),
	getDocFromServer: (/** @type {any[]} */ ...args) => mockGetDocFromServer(...args),
	onSnapshot: (/** @type {any[]} */ ...args) => mockOnSnapshot(...args)
}));

vi.mock('$lib/firebase/client.js', () => ({
	db: {},
	isIOS: true
}));

const { clearDebugLog, getDebugSnapshot } = await import('./debugLog.js');
const { apiFetchGameState, postJson, requestGameRefresh, subscribeToGame } = await import(
	'./gameApi.js'
);

describe('gameApi timeout protection and HTTP fallback', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		clearDebugLog();
		mockGetDocFromServer.mockReset();
		mockOnSnapshot.mockReset();
		mockOnSnapshot.mockImplementation(() => () => {});
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.useRealTimers();
	});

	it('aborts hung postJson fetch after timeout and never leaks auth tokens to debugLog', async () => {
		globalThis.fetch = vi.fn(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => {
						const err = new Error('The operation was aborted.');
						err.name = 'AbortError';
						reject(err);
					});
				})
		);

		await expect(
			postJson(
				'/api/games/ABCD/flip',
				{ tileIndex: 3 },
				{ playerId: 'p_1', playerToken: 'SUPER_SECRET_TOKEN' },
				40
			)
		).rejects.toMatchObject({ isTimeout: true });

		const snap = getDebugSnapshot();
		expect(snap.inFlightPost).toBeNull();
		expect(snap.lastPost?.ok).toBe(false);
		expect(JSON.stringify(snap)).not.toContain('SUPER_SECRET_TOKEN');
	});

	it('aborts hung apiFetchGameState after timeout', async () => {
		globalThis.fetch = vi.fn(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => {
						const err = new Error('The operation was aborted.');
						err.name = 'AbortError';
						reject(err);
					});
				})
		);

		await expect(apiFetchGameState('ABCD', 30)).rejects.toMatchObject({ isTimeout: true });
	});

	it('falls back to same-origin GET /api/games/[code] when getDocFromServer fails and unblocks subsequent refreshes', async () => {
		mockGetDocFromServer.mockRejectedValue(new Error('proxy stalled'));

		let updateCounter = 100;
		globalThis.fetch = vi.fn(async () => {
			updateCounter += 10;
			return new Response(
				JSON.stringify({
					state: { code: 'ABCD', status: 'playing', updatedAt: updateCounter }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);
		});

		/** @type {any[]} */
		const received = [];
		const unsub = subscribeToGame('ABCD', (s) => received.push(s));

		requestGameRefresh('ABCD', 'test_1');
		await vi.waitFor(() => expect(received).toHaveLength(1));
		expect(received[0].updatedAt).toBe(110);

		// Second refresh succeeds (proving inFlightRefresh was released and HTTP cooldown bypassed stalled Firestore)
		requestGameRefresh('ABCD', 'test_2');
		await vi.waitFor(() => expect(received).toHaveLength(2));
		expect(received[1].updatedAt).toBe(120);
		expect(mockGetDocFromServer).toHaveBeenCalledTimes(1);

		unsub();
	});
});
