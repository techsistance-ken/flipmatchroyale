import crypto from 'node:crypto';
import { json } from '@sveltejs/kit';
import { adminDb } from '$lib/server/firebaseAdmin.js';
import { DEFAULT_THEME_PACK_ID, getThemePack } from '$lib/themes/index.js';
import {
	addPlayerToLobby,
	clearMismatch,
	createInitialGameState,
	flipTile,
	hostSkipTurn,
	resolveBlockWindow,
	resolveChallenge,
	resolveMulligan,
	startGame,
	usePowerUp
} from '$lib/game/engine.js';

/**
 * @typedef {import('$lib/game/types.js').GameState} GameState
 * @typedef {import('$lib/game/types.js').SecretTile} SecretTile
 * @typedef {import('$lib/game/types.js').PowerUpType} PowerUpType
 */

/**
 * @typedef {Object} GameSecretDoc
 * @property {string} hostTokenHash
 * @property {Record<string, string>} playerTokenHashes
 * @property {SecretTile[]} board
 */

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class HttpError extends Error {
	/**
	 * @param {number} status
	 * @param {string} message
	 */
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

/**
 * @param {string} token
 * @returns {string}
 */
function hashToken(token) {
	return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * @param {string | null | undefined} provided
 * @param {string | null | undefined} expectedHash
 * @returns {boolean}
 */
function verifyToken(provided, expectedHash) {
	if (!provided || !expectedHash) return false;
	const a = Buffer.from(hashToken(provided), 'utf8');
	const b = Buffer.from(expectedHash, 'utf8');
	if (a.length !== b.length) return false;
	return crypto.timingSafeEqual(a, b);
}

/**
 * @returns {string}
 */
function randomToken() {
	return crypto.randomBytes(24).toString('hex');
}

/**
 * @returns {string}
 */
function randomRoomCode() {
	let out = '';
	const bytes = crypto.randomBytes(4);
	for (let i = 0; i < 4; i++) {
		out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
	}
	return out;
}

/**
 * @param {string} raw
 * @returns {string}
 */
export function normalizeCode(raw) {
	return String(raw ?? '')
		.trim()
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '');
}

/**
 * Helper to read auth headers from a SvelteKit Request.
 * @param {Request} request
 * @returns {{ hostToken: string | null, playerToken: string | null, playerId: string | null }}
 */
export function readAuthHeaders(request) {
	return {
		hostToken: request.headers.get('x-host-token'),
		playerToken: request.headers.get('x-player-token'),
		playerId: request.headers.get('x-player-id')
	};
}

/**
 * Standard JSON error responder for API endpoints.
 * @param {unknown} err
 * @returns {Response}
 */
export function errorResponse(err) {
	if (err instanceof HttpError) {
		return json({ error: err.message }, { status: err.status });
	}
	const message = err instanceof Error ? err.message : 'Unexpected server error';
	return json({ error: message }, { status: 400 });
}

/**
 * Produces a strictly monotonic timestamp greater than `state.updatedAt` so
 * clients can safely deduplicate POST responses vs. Firestore snapshots with `>`.
 * @param {GameState} state
 * @returns {number}
 */
function monotonicNow(state) {
	return Math.max(Date.now(), (state.updatedAt ?? 0) + 1);
}

/**
 * Reads only the public `games/{code}` document (never touches `gameSecrets/{code}`).
 * Used as a same-origin HTTPS fallback when a client's direct Firestore connection
 * is stalled or blocked by a corporate proxy / iOS WebKit sleep.
 * @param {string} rawCode
 * @returns {Promise<GameState | null>}
 */
export async function getPublicRoomState(rawCode) {
	const code = normalizeCode(rawCode);
	if (!code) throw new HttpError(400, 'Invalid room code');
	const snap = await adminDb.collection('games').doc(code).get();
	if (!snap.exists) return null;
	return /** @type {GameState} */ (snap.data());
}

/**
 * Runs an atomic Firestore transaction over both `games/{code}` and `gameSecrets/{code}`.
 * @template T
 * @param {string} rawCode
 * @param {(ctx: { state: GameState, secret: GameSecretDoc }) => { state?: GameState, secret?: GameSecretDoc, result: T }} handler
 * @returns {Promise<T>}
 */
async function mutateGame(rawCode, handler) {
	const code = normalizeCode(rawCode);
	if (!code) throw new HttpError(400, 'Invalid room code');

	const gameRef = adminDb.collection('games').doc(code);
	const secretRef = adminDb.collection('gameSecrets').doc(code);

	return adminDb.runTransaction(async (tx) => {
		const [gameSnap, secretSnap] = await Promise.all([tx.get(gameRef), tx.get(secretRef)]);
		if (!gameSnap.exists || !secretSnap.exists) {
			throw new HttpError(404, `Room "${code}" not found`);
		}
		const state = /** @type {GameState} */ (gameSnap.data());
		const secret = /** @type {GameSecretDoc} */ (secretSnap.data());

		const out = handler({ state, secret });
		if (out.state) {
			tx.set(gameRef, out.state);
		}
		if (out.secret) {
			tx.set(secretRef, out.secret);
		}
		return out.result;
	});
}

/**
 * Creates a new game room in Firestore and returns `{ code, hostToken, state }`.
 * @param {string} [themePackId]
 * @returns {Promise<{ code: string, hostToken: string, state: GameState }>}
 */
export async function createRoom(themePackId = DEFAULT_THEME_PACK_ID) {
	getThemePack(themePackId); // validates pack exists
	const hostToken = randomToken();

	for (let attempt = 0; attempt < 10; attempt++) {
		const code = randomRoomCode();
		const gameRef = adminDb.collection('games').doc(code);
		const secretRef = adminDb.collection('gameSecrets').doc(code);

		const created = await adminDb.runTransaction(async (tx) => {
			const existing = await tx.get(gameRef);
			if (existing.exists) return null;

			const state = createInitialGameState(code, themePackId, Date.now());
			/** @type {GameSecretDoc} */
			const secret = {
				hostTokenHash: hashToken(hostToken),
				playerTokenHashes: {},
				board: []
			};
			tx.set(gameRef, state);
			tx.set(secretRef, secret);
			return state;
		});

		if (created) {
			return { code, hostToken, state: created };
		}
	}

	throw new HttpError(500, 'Could not allocate a unique room code; please retry');
}

/**
 * Joins an existing room in lobby as a new player.
 * @param {string} code
 * @param {string} name
 * @returns {Promise<{ playerId: string, playerToken: string, state: GameState }>}
 */
export async function joinRoom(code, name) {
	const playerId = `p_${crypto.randomBytes(6).toString('hex')}`;
	const playerToken = randomToken();

	return mutateGame(code, ({ state, secret }) => {
		const nextState = addPlayerToLobby(state, playerId, name, monotonicNow(state));
		const nextSecret = {
			...secret,
			playerTokenHashes: {
				...secret.playerTokenHashes,
				[playerId]: hashToken(playerToken)
			}
		};
		return {
			state: nextState,
			secret: nextSecret,
			result: { playerId, playerToken, state: nextState }
		};
	});
}

/**
 * Host starts the game (or starts a fresh rematch).
 * @param {string} code
 * @param {string | null} hostToken
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function startRoomGame(code, hostToken) {
	return mutateGame(code, ({ state, secret }) => {
		if (!verifyToken(hostToken, secret.hostTokenHash)) {
			throw new HttpError(403, 'Host authorization required');
		}
		const { state: nextState, secretBoard } = startGame(state, monotonicNow(state));
		return {
			state: nextState,
			secret: { ...secret, board: secretBoard },
			result: { ok: true, state: nextState }
		};
	});
}

/**
 * Flips a tile as the active player (or Host proxy).
 * @param {string} code
 * @param {number} tileIndex
 * @param {{ hostToken: string | null, playerToken: string | null, playerId: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function flipRoomTile(code, tileIndex, auth) {
	return mutateGame(code, ({ state, secret }) => {
		const isHost = verifyToken(auth.hostToken, secret.hostTokenHash);
		let actorId = null;

		if (isHost) {
			actorId = state.activePlayerId;
		} else if (
			auth.playerId &&
			verifyToken(auth.playerToken, secret.playerTokenHashes[auth.playerId])
		) {
			actorId = auth.playerId;
		} else {
			throw new HttpError(403, 'Valid player or host session required');
		}

		if (!actorId) throw new HttpError(400, 'No active player');

		const { state: nextState, secretBoard } = flipTile(
			state,
			secret.board,
			actorId,
			tileIndex,
			monotonicNow(state)
		);
		return {
			state: nextState,
			secret: { ...secret, board: secretBoard },
			result: { ok: true, state: nextState }
		};
	});
}

/**
 * Clears revealed mismatched tiles after viewing pause.
 * @param {string} code
 * @param {{ hostToken: string | null, playerToken: string | null, playerId: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function clearRoomMismatch(code, auth) {
	return mutateGame(code, ({ state, secret }) => {
		const isHost = verifyToken(auth.hostToken, secret.hostTokenHash);
		const isPlayer =
			auth.playerId && verifyToken(auth.playerToken, secret.playerTokenHashes[auth.playerId]);
		if (!isHost && !isPlayer) {
			throw new HttpError(403, 'Authorization required');
		}
		if (state.status !== 'playing' || state.turnPhase !== 'mismatch_reveal') {
			// Idempotent no-op if already cleared by another client; still return latest public state
			return { result: { ok: true, state } };
		}
		const nextState = clearMismatch(state, monotonicNow(state));
		return { state: nextState, result: { ok: true, state: nextState } };
	});
}

/**
 * Host resolves pending Action / Challenge tile with Success or Fail.
 * @param {string} code
 * @param {'success' | 'fail'} outcome
 * @param {string | null} hostToken
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function resolveRoomChallenge(code, outcome, hostToken) {
	return mutateGame(code, ({ state, secret }) => {
		if (!verifyToken(hostToken, secret.hostTokenHash)) {
			throw new HttpError(403, 'Only the Host can resolve challenges');
		}
		const nextState = resolveChallenge(state, outcome, monotonicNow(state));
		return { state: nextState, result: { ok: true, state: nextState } };
	});
}

/**
 * Active player (or Host proxy) responds to a Mulligan prompt.
 * @param {string} code
 * @param {'use' | 'accept'} decision
 * @param {{ hostToken: string | null, playerToken: string | null, playerId: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function resolveRoomMulligan(code, decision, auth) {
	return mutateGame(code, ({ state, secret }) => {
		const isHost = verifyToken(auth.hostToken, secret.hostTokenHash);
		let actorId = null;

		if (isHost) {
			actorId = state.pendingMulligan?.playerId ?? null;
		} else if (
			auth.playerId &&
			verifyToken(auth.playerToken, secret.playerTokenHashes[auth.playerId])
		) {
			actorId = auth.playerId;
		} else {
			throw new HttpError(403, 'Authorization required');
		}
		if (!actorId) throw new HttpError(400, 'No pending Mulligan prompt');

		const { state: nextState, secretBoard } = resolveMulligan(
			state,
			secret.board,
			actorId,
			decision,
			monotonicNow(state)
		);
		return {
			state: nextState,
			secret: { ...secret, board: secretBoard },
			result: { ok: true, state: nextState }
		};
	});
}

/**
 * Player uses a Power-Up (`extra_turn`, `steal_prize`, or `block_start_over`).
 * @param {string} code
 * @param {PowerUpType} powerUpType
 * @param {string | null} targetPlayerId
 * @param {{ playerToken: string | null, playerId: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function useRoomPowerUp(code, powerUpType, targetPlayerId, auth) {
	return mutateGame(code, ({ state, secret }) => {
		if (!auth.playerId || !verifyToken(auth.playerToken, secret.playerTokenHashes[auth.playerId])) {
			throw new HttpError(403, 'Valid player session required');
		}
		const nextState = usePowerUp(state, auth.playerId, powerUpType, {
			targetPlayerId,
			now: monotonicNow(state)
		});
		return { state: nextState, result: { ok: true, state: nextState } };
	});
}

/**
 * Finalizes an expired 10-second Start Over block window (idempotent).
 * @param {string} code
 * @param {{ hostToken: string | null, playerToken: string | null, playerId: string | null }} auth
 * @returns {Promise<{ ok: true, resolved: boolean, state: GameState }>}
 */
export async function resolveRoomBlockWindow(code, auth) {
	return mutateGame(code, ({ state, secret }) => {
		const isHost = verifyToken(auth.hostToken, secret.hostTokenHash);
		const isPlayer =
			auth.playerId && verifyToken(auth.playerToken, secret.playerTokenHashes[auth.playerId]);
		if (!isHost && !isPlayer) {
			throw new HttpError(403, 'Authorization required');
		}
		if (state.status !== 'block_window' || state.blockWindow?.status !== 'open') {
			return { result: { ok: true, resolved: false, state } };
		}
		const { state: nextState, secretBoard } = resolveBlockWindow(
			state,
			secret.board,
			monotonicNow(state)
		);
		return {
			state: nextState,
			secret: { ...secret, board: secretBoard },
			result: { ok: true, resolved: true, state: nextState }
		};
	});
}

/**
 * Host utility controls: skip stuck player or trigger rematch.
 * @param {string} code
 * @param {'skip_turn' | 'rematch'} action
 * @param {string | null} hostToken
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export async function runHostAction(code, action, hostToken) {
	return mutateGame(code, ({ state, secret }) => {
		if (!verifyToken(hostToken, secret.hostTokenHash)) {
			throw new HttpError(403, 'Host authorization required');
		}
		if (action === 'skip_turn') {
			const nextState = hostSkipTurn(state, monotonicNow(state));
			return { state: nextState, result: { ok: true, state: nextState } };
		}
		if (action === 'rematch') {
			const { state: nextState, secretBoard } = startGame(state, monotonicNow(state));
			return {
				state: nextState,
				secret: { ...secret, board: secretBoard },
				result: { ok: true, state: nextState }
			};
		}
		throw new HttpError(400, `Unknown host action: ${action}`);
	});
}
