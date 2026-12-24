import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * In-memory Firestore double supporting `collection(name).doc(id)` and `runTransaction`.
 */
const collections = new Map();

/** @param {string} name */
function getCol(name) {
	if (!collections.has(name)) collections.set(name, new Map());
	return collections.get(name);
}

const mockAdminDb = {
	/** @param {string} name */
	collection(name) {
		return {
			/** @param {string} id */
			doc(id) {
				const ref = {
					_col: name,
					_id: id,
					async get() {
						const data = getCol(name).get(id);
						return {
							exists: data !== undefined,
							data: () => (data !== undefined ? structuredClone(data) : undefined)
						};
					}
				};
				return ref;
			}
		};
	},
	/** @param {(tx: any) => Promise<any>} fn */
	async runTransaction(fn) {
		/** @type {Array<{ col: string, id: string, data: any }>} */
		const writes = [];
		const tx = {
			/** @param {{ _col: string, _id: string }} ref */
			async get(ref) {
				const data = getCol(ref._col).get(ref._id);
				return {
					exists: data !== undefined,
					data: () => (data !== undefined ? structuredClone(data) : undefined)
				};
			},
			/**
			 * @param {{ _col: string, _id: string }} ref
			 * @param {any} data
			 */
			set(ref, data) {
				writes.push({ col: ref._col, id: ref._id, data: structuredClone(data) });
			}
		};
		const result = await fn(tx);
		for (const w of writes) {
			getCol(w.col).set(w.id, w.data);
		}
		return result;
	}
};

vi.mock('$lib/server/firebaseAdmin.js', () => ({
	adminDb: mockAdminDb
}));

const {
	clearRoomMismatch,
	createRoom,
	flipRoomTile,
	getPublicRoomState,
	joinRoom,
	resolveRoomBlockWindow,
	resolveRoomChallenge,
	runHostAction,
	startRoomGame,
	useRoomPowerUp
} = await import('./gameStore.js');

/**
 * Verifies a returned GameState never leaks any gameSecrets properties or hidden tile identities.
 * @param {any} state
 */
function assertNoSecretLeak(state) {
	expect(state).toBeTruthy();
	expect(state).not.toHaveProperty('hostTokenHash');
	expect(state).not.toHaveProperty('playerTokenHashes');
	expect(state).not.toHaveProperty('board');
	for (const tile of state.tiles) {
		if (tile.state === 'hidden') {
			expect(tile.kind).toBeNull();
			expect(tile.payload).toBeNull();
		}
	}
}

describe('gameStore instant POST state sync & secret isolation', () => {
	beforeEach(() => {
		collections.clear();
	});

	it('returns sanitized monotonic state from start, flip, mismatch clear, challenge, powerup, block-window, host actions, and GET read', async () => {
		const created = await createRoom('holiday-2026');
		assertNoSecretLeak(created.state);

		const p1 = await joinRoom(created.code, 'Alice');
		const p2 = await joinRoom(created.code, 'Bob');
		expect(p2.state.updatedAt).toBeGreaterThan(p1.state.updatedAt);

		const started = await startRoomGame(created.code, created.hostToken);
		expect(started.ok).toBe(true);
		expect(started.state.status).toBe('playing');
		expect(started.state.updatedAt).toBeGreaterThan(p2.state.updatedAt);
		assertNoSecretLeak(started.state);

		// Same-origin public GET read returns the exact public doc and never secrets
		const fetched = await getPublicRoomState(created.code);
		expect(fetched?.updatedAt).toBe(started.state.updatedAt);
		assertNoSecretLeak(fetched);

		// Inspect secret board in mock store to drive deterministic test paths
		const secretDoc = getCol('gameSecrets').get(created.code);
		const prize1 = secretDoc.board.find((/** @type {any} */ t) => t.kind === 'prize' && t.pairId === 'prize-01');
		const prize2 = secretDoc.board.find((/** @type {any} */ t) => t.kind === 'prize' && t.pairId === 'prize-02');
		const challenge = secretDoc.board.find((/** @type {any} */ t) => t.kind === 'challenge');

		const activeId = started.state.activePlayerId;
		const activeAuth =
			activeId === p1.playerId
				? { hostToken: null, playerId: p1.playerId, playerToken: p1.playerToken }
				: { hostToken: null, playerId: p2.playerId, playerToken: p2.playerToken };

		// Flip 1 + Flip 2 mismatch -> both return fresh monotonic state
		const flip1 = await flipRoomTile(created.code, prize1.index, activeAuth);
		expect(flip1.state.tiles[prize1.index].state).toBe('flipped');
		expect(flip1.state.updatedAt).toBeGreaterThan(started.state.updatedAt);
		assertNoSecretLeak(flip1.state);

		const flip2 = await flipRoomTile(created.code, prize2.index, activeAuth);
		expect(flip2.state.turnPhase).toBe('mismatch_reveal');
		expect(flip2.state.updatedAt).toBeGreaterThan(flip1.state.updatedAt);
		assertNoSecretLeak(flip2.state);

		// Clear mismatch + idempotent second clear both return state
		const cleared = await clearRoomMismatch(created.code, {
			hostToken: created.hostToken,
			playerId: null,
			playerToken: null
		});
		expect(cleared.state.turnPhase).toBe('flip_1');
		expect(cleared.state.updatedAt).toBeGreaterThan(flip2.state.updatedAt);
		assertNoSecretLeak(cleared.state);

		const clearedAgain = await clearRoomMismatch(created.code, activeAuth);
		expect(clearedAgain.ok).toBe(true);
		expect(clearedAgain.state.updatedAt).toBe(cleared.state.updatedAt);
		assertNoSecretLeak(clearedAgain.state);

		// Challenge flip + host resolution return state
		const flipChallenge = await flipRoomTile(created.code, challenge.index, {
			hostToken: created.hostToken,
			playerId: null,
			playerToken: null
		});
		expect(flipChallenge.state.status).toBe('challenge_pending');
		assertNoSecretLeak(flipChallenge.state);

		const resolvedChallenge = await resolveRoomChallenge(created.code, 'success', created.hostToken);
		expect(resolvedChallenge.state.status).toBe('playing');
		expect(resolvedChallenge.state.updatedAt).toBeGreaterThan(flipChallenge.state.updatedAt);
		assertNoSecretLeak(resolvedChallenge.state);

		// Give active player an extra_turn card and verify useRoomPowerUp returns state
		const gameDoc = getCol('games').get(created.code);
		const curActive = gameDoc.activePlayerId;
		gameDoc.players[curActive].stocking.push('extra_turn');
		const curAuth =
			curActive === p1.playerId
				? { playerId: p1.playerId, playerToken: p1.playerToken }
				: { playerId: p2.playerId, playerToken: p2.playerToken };
		const used = await useRoomPowerUp(created.code, 'extra_turn', null, curAuth);
		expect(used.state.players[curActive].extraTurnsQueued).toBe(1);
		assertNoSecretLeak(used.state);

		// Idempotent block window resolve returns current state
		const bw = await resolveRoomBlockWindow(created.code, {
			hostToken: created.hostToken,
			playerId: null,
			playerToken: null
		});
		expect(bw.resolved).toBe(false);
		expect(bw.state.updatedAt).toBe(used.state.updatedAt);

		// Host skip_turn & rematch return state
		const skipped = await runHostAction(created.code, 'skip_turn', created.hostToken);
		expect(skipped.state.updatedAt).toBeGreaterThan(used.state.updatedAt);
		assertNoSecretLeak(skipped.state);

		const rematched = await runHostAction(created.code, 'rematch', created.hostToken);
		expect(rematched.state.roundNumber).toBe(2);
		assertNoSecretLeak(rematched.state);
	});
});
