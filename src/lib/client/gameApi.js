import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '$lib/firebase/client.js';

/**
 * @typedef {import('$lib/game/types.js').GameState} GameState
 * @typedef {import('$lib/game/types.js').PowerUpType} PowerUpType
 */

const HOST_STORAGE_PREFIX = 'fmr_host_';
const PLAYER_STORAGE_PREFIX = 'fmr_player_';

/**
 * @param {string} code
 * @param {string} hostToken
 */
export function saveHostSession(code, hostToken) {
	if (typeof localStorage === 'undefined') return;
	localStorage.setItem(`${HOST_STORAGE_PREFIX}${code.toUpperCase()}`, hostToken);
}

/**
 * @param {string} code
 * @returns {string | null}
 */
export function loadHostSession(code) {
	if (typeof localStorage === 'undefined') return null;
	return localStorage.getItem(`${HOST_STORAGE_PREFIX}${code.toUpperCase()}`);
}

/**
 * @param {string} code
 * @param {{ playerId: string, playerToken: string, name: string }} session
 */
export function savePlayerSession(code, session) {
	if (typeof localStorage === 'undefined') return;
	localStorage.setItem(`${PLAYER_STORAGE_PREFIX}${code.toUpperCase()}`, JSON.stringify(session));
}

/**
 * @param {string} code
 * @returns {{ playerId: string, playerToken: string, name: string } | null}
 */
export function loadPlayerSession(code) {
	if (typeof localStorage === 'undefined') return null;
	const raw = localStorage.getItem(`${PLAYER_STORAGE_PREFIX}${code.toUpperCase()}`);
	if (!raw) return null;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

/**
 * Subscribes read-only to `games/{code}` via Firestore onSnapshot.
 * @param {string} code
 * @param {(state: GameState | null) => void} onData
 * @param {(err: Error) => void} [onError]
 * @returns {() => void}
 */
export function subscribeToGame(code, onData, onError) {
	const ref = doc(db, 'games', code.toUpperCase());
	return onSnapshot(
		ref,
		(snap) => {
			if (!snap.exists()) {
				// Ignore initial offline/unreached cache misses so a slow or unreachable
				// Firestore connection doesn't falsely flash "Room Not Found".
				if (snap.metadata.fromCache) return;
				onData(null);
			} else {
				onData(/** @type {GameState} */ (snap.data()));
			}
		},
		(err) => {
			if (onError) onError(err);
		}
	);
}

/**
 * @param {string} url
 * @param {Record<string, any>} body
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} [auth]
 */
async function postJson(url, body = {}, auth = {}) {
	/** @type {Record<string, string>} */
	const headers = { 'content-type': 'application/json' };
	if (auth.hostToken) headers['x-host-token'] = auth.hostToken;
	if (auth.playerToken) headers['x-player-token'] = auth.playerToken;
	if (auth.playerId) headers['x-player-id'] = auth.playerId;

	const res = await fetch(url, {
		method: 'POST',
		headers,
		body: JSON.stringify(body)
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) {
		throw new Error(data?.error || `Request failed (${res.status})`);
	}
	return data;
}

/**
 * @param {string} themePackId
 * @returns {Promise<{ code: string, hostToken: string, state: GameState }>}
 */
export function apiCreateGame(themePackId) {
	return postJson('/api/games', { themePackId });
}

/**
 * @param {string} code
 * @param {string} name
 * @returns {Promise<{ playerId: string, playerToken: string, state: GameState }>}
 */
export function apiJoinGame(code, name) {
	return postJson(`/api/games/${encodeURIComponent(code)}/join`, { name });
}

/**
 * @param {string} code
 * @param {string} hostToken
 */
export function apiStartGame(code, hostToken) {
	return postJson(`/api/games/${encodeURIComponent(code)}/start`, {}, { hostToken });
}

/**
 * @param {string} code
 * @param {number} tileIndex
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 */
export function apiFlipTile(code, tileIndex, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/flip`, { tileIndex }, auth);
}

/**
 * @param {string} code
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 */
export function apiClearMismatch(code, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/mismatch/clear`, {}, auth);
}

/**
 * @param {string} code
 * @param {'success' | 'fail'} outcome
 * @param {string} hostToken
 */
export function apiResolveChallenge(code, outcome, hostToken) {
	return postJson(`/api/games/${encodeURIComponent(code)}/challenge`, { outcome }, { hostToken });
}

/**
 * @param {string} code
 * @param {'use' | 'accept'} decision
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 */
export function apiResolveMulligan(code, decision, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/mulligan`, { decision }, auth);
}

/**
 * @param {string} code
 * @param {PowerUpType} powerUpType
 * @param {string | null} targetPlayerId
 * @param {{ playerToken: string, playerId: string }} auth
 */
export function apiUsePowerUp(code, powerUpType, targetPlayerId, auth) {
	return postJson(
		`/api/games/${encodeURIComponent(code)}/powerup`,
		{ powerUpType, targetPlayerId },
		auth
	);
}

/**
 * @param {string} code
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 */
export function apiResolveBlockWindow(code, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/block-window/resolve`, {}, auth);
}

/**
 * @param {string} code
 * @param {'skip_turn' | 'rematch'} action
 * @param {string} hostToken
 */
export function apiHostAction(code, action, hostToken) {
	return postJson(`/api/games/${encodeURIComponent(code)}/host`, { action }, { hostToken });
}
