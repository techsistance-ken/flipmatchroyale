import { doc, getDocFromServer, onSnapshot } from 'firebase/firestore';
import { db, isIOS } from '$lib/firebase/client.js';
import {
	debugPostEnd,
	debugPostStart,
	debugRefreshEnd,
	debugRefreshStart,
	debugSyncDelivered,
	recordDebugError,
	recordDebugEvent
} from '$lib/client/debugLog.js';

/**
 * @typedef {import('$lib/game/types.js').GameState} GameState
 * @typedef {import('$lib/game/types.js').PowerUpType} PowerUpType
 */

const HOST_STORAGE_PREFIX = 'fmr_host_';
const PLAYER_STORAGE_PREFIX = 'fmr_player_';

export const POST_TIMEOUT_MS = 12_000;
export const REFRESH_TIMEOUT_MS = 6_000;
const INITIAL_FALLBACK_MS = 2_500;
const BASE_SAFETY_POLL_MS = 3_000;
const MAX_SAFETY_POLL_MS = 12_000;
const HTTP_PREFER_COOLDOWN_MS = 30_000;

/**
 * Active room subscription controllers so UI error handlers or the Debug HUD
 * can trigger an immediate guarded sync or mark a fresh POST state as applied.
 * @type {Map<string, { refresh: (reason?: string) => Promise<void>, notifyApplied: (updatedAt: number) => void }>}
 */
const activeRoomControllers = new Map();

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
 * Races any promise against a timeout (used for Firestore SDK calls that do not accept AbortSignal).
 * @template T
 * @param {Promise<T>} promise
 * @param {number} timeoutMs
 * @param {string} label
 * @returns {Promise<T>}
 */
function withTimeout(promise, timeoutMs, label) {
	/** @type {ReturnType<typeof setTimeout> | null} */
	let timer = null;
	const timeoutPromise = new Promise((_, reject) => {
		timer = setTimeout(() => {
			const err = new Error(`${label} timed out after ${timeoutMs}ms`);
			/** @type {any} */ (err).isTimeout = true;
			reject(err);
		}, timeoutMs);
	});
	return Promise.race([promise, timeoutPromise]).finally(() => {
		if (timer) clearTimeout(timer);
	});
}

/**
 * Same-origin HTTPS read of public `games/{code}` state with real AbortController cancellation.
 * Used as a fallback whenever direct browser -> `firestore.googleapis.com` stalls or is blocked.
 * @param {string} code
 * @param {number} [timeoutMs]
 * @returns {Promise<{ exists: boolean, state: GameState | null }>}
 */
export async function apiFetchGameState(code, timeoutMs = REFRESH_TIMEOUT_MS) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(`/api/games/${encodeURIComponent(code.toUpperCase())}`, {
			method: 'GET',
			cache: 'no-store',
			signal: controller.signal
		});
		if (res.status === 404) {
			return { exists: false, state: null };
		}
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			throw new Error(data?.error || `Sync failed (${res.status})`);
		}
		return { exists: Boolean(data?.state), state: data?.state ?? null };
	} catch (err) {
		if (err instanceof Error && err.name === 'AbortError') {
			const timeoutErr = new Error('Sync request timed out');
			/** @type {any} */ (timeoutErr).isTimeout = true;
			throw timeoutErr;
		}
		throw err;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Triggers an immediate guarded server refresh for an active room subscription.
 * @param {string} code
 * @param {string} [reason]
 */
export function requestGameRefresh(code, reason = 'manual') {
	const ctrl = activeRoomControllers.get(code.toUpperCase());
	if (ctrl) {
		ctrl.refresh(reason).catch(() => {});
	}
}

/**
 * Tells the room subscription that a fresher state was already applied directly
 * from a POST response so redundant staleness polls are deferred.
 * @param {string} code
 * @param {number} updatedAt
 */
export function notifyStateApplied(code, updatedAt) {
	const ctrl = activeRoomControllers.get(code.toUpperCase());
	if (ctrl) {
		ctrl.notifyApplied(updatedAt);
	}
}

/**
 * Subscribes read-only to `games/{code}` via Firestore onSnapshot.
 * Includes:
 * - wake/visibility/online recovery (so phones waking from sleep snap to live state immediately)
 * - bounded timeout + same-origin HTTP fallback (`GET /api/games/[code]`) if Firestore stalls or is
 *   blocked by a corporate proxy / iCloud Private Relay
 * - lightweight staleness safety net on iOS (or on any device while in HTTP fallback mode)
 * @param {string} code
 * @param {(state: GameState | null) => void} onData
 * @param {(err: Error) => void} [onError]
 * @returns {() => void}
 */
export function subscribeToGame(code, onData, onError) {
	const normalizedCode = code.toUpperCase();
	const ref = doc(db, 'games', normalizedCode);
	let disposed = false;
	let inFlightRefresh = false;
	let lastServerSyncAt = 0;
	let lastDeliveredUpdatedAt = -1;
	/** @type {boolean | null} */
	let lastDeliveredExists = null;
	/** @type {GameState['status'] | null} */
	let lastKnownStatus = null;
	let preferHttpUntil = 0;
	let consecutiveRefreshFailures = 0;
	let nextAllowedRefreshAt = 0;

	/**
	 * @param {GameState | null} next
	 * @param {boolean} fromServer
	 * @param {'snapshot' | 'firestore_get' | 'http_get'} source
	 */
	function deliver(next, fromServer, source) {
		if (disposed) return;
		if (fromServer) {
			lastServerSyncAt = Date.now();
			consecutiveRefreshFailures = 0;
			nextAllowedRefreshAt = 0;
			if (source === 'snapshot') {
				// Direct Firestore stream is healthy again
				preferHttpUntil = 0;
			}
		}
		debugSyncDelivered({
			fromCache: !fromServer,
			updatedAt: next && typeof next.updatedAt === 'number' ? next.updatedAt : null,
			source
		});
		if (!next) {
			if (lastDeliveredExists === false) return;
			lastDeliveredExists = false;
			lastDeliveredUpdatedAt = -1;
			lastKnownStatus = null;
			onData(null);
			return;
		}
		const ts = typeof next.updatedAt === 'number' ? next.updatedAt : 0;
		if (lastDeliveredExists === true && ts <= lastDeliveredUpdatedAt) {
			return;
		}
		lastDeliveredExists = true;
		lastDeliveredUpdatedAt = ts;
		lastKnownStatus = next.status;
		onData(next);
	}

	/**
	 * Guarded server catch-up that can never wedge `inFlightRefresh` permanently.
	 * Falls back to same-origin `GET /api/games/[code]` if `getDocFromServer` fails or times out.
	 * @param {string} [reason]
	 */
	async function refreshFromServer(reason = 'safety') {
		if (disposed || inFlightRefresh) return;
		const now = Date.now();
		if (reason === 'safety' && now < nextAllowedRefreshAt) return;

		inFlightRefresh = true;
		const useHttpDirect = now < preferHttpUntil || reason === 'initial_fallback';

		try {
			if (!useHttpDirect) {
				debugRefreshStart(reason, 'firestore_get');
				try {
					const snap = await withTimeout(
						getDocFromServer(ref),
						REFRESH_TIMEOUT_MS,
						'Firestore refresh'
					);
					if (disposed) return;
					if (!snap.exists()) {
						if (!snap.metadata.fromCache) {
							deliver(null, true, 'firestore_get');
						}
					} else {
						deliver(
							/** @type {GameState} */ (snap.data()),
							!snap.metadata.fromCache,
							'firestore_get'
						);
					}
					debugRefreshEnd(`ok via firestore_get (${reason})`, preferHttpUntil);
					return;
				} catch (fsErr) {
					// Firestore direct read stalled/failed — switch to same-origin HTTP for a cooldown window
					preferHttpUntil = Date.now() + HTTP_PREFER_COOLDOWN_MS;
					const msg = fsErr instanceof Error ? fsErr.message : 'Firestore refresh failed';
					recordDebugEvent('refresh_fallback', `${msg} -> http_get`);
				}
			}

			if (disposed) return;
			debugRefreshStart(reason, 'http_get');
			const fetched = await apiFetchGameState(normalizedCode, REFRESH_TIMEOUT_MS);
			if (disposed) return;
			if (!fetched.exists || !fetched.state) {
				deliver(null, true, 'http_get');
			} else {
				deliver(fetched.state, true, 'http_get');
			}
			debugRefreshEnd(`ok via http_get (${reason})`, preferHttpUntil);
		} catch (err) {
			consecutiveRefreshFailures += 1;
			const backoffMs = Math.min(
				MAX_SAFETY_POLL_MS,
				BASE_SAFETY_POLL_MS * Math.pow(2, Math.min(2, consecutiveRefreshFailures - 1))
			);
			nextAllowedRefreshAt = Date.now() + backoffMs;
			const msg = err instanceof Error ? err.message : 'Refresh failed';
			debugRefreshEnd(`err (${reason}): ${msg} [backoff ${backoffMs}ms]`, preferHttpUntil);
			if (lastServerSyncAt === 0 && reason === 'initial_fallback' && onError) {
				onError(err instanceof Error ? err : new Error(msg));
			}
		} finally {
			inFlightRefresh = false;
		}
	}

	const controller = {
		refresh: refreshFromServer,
		/** @param {number} updatedAt */
		notifyApplied(updatedAt) {
			lastServerSyncAt = Date.now();
			if (updatedAt > lastDeliveredUpdatedAt) {
				lastDeliveredUpdatedAt = updatedAt;
				lastDeliveredExists = true;
			}
		}
	};
	activeRoomControllers.set(normalizedCode, controller);

	const unsub = onSnapshot(
		ref,
		(snap) => {
			if (!snap.exists()) {
				// Ignore initial offline/unreached cache misses so a slow or unreachable
				// Firestore connection doesn't falsely flash "Room Not Found".
				if (snap.metadata.fromCache) {
					debugSyncDelivered({ fromCache: true, updatedAt: null, source: 'snapshot' });
					return;
				}
				deliver(null, true, 'snapshot');
			} else {
				deliver(/** @type {GameState} */ (snap.data()), !snap.metadata.fromCache, 'snapshot');
			}
		},
		(err) => {
			recordDebugError(`onSnapshot error: ${err.message}`);
			// Try same-origin HTTP before surfacing a hard connection error
			preferHttpUntil = Date.now() + HTTP_PREFER_COOLDOWN_MS;
			refreshFromServer('snapshot_error');
			if (lastServerSyncAt === 0 && onError) onError(err);
		}
	);

	// Initial load safety net: if Firestore hasn't delivered a server snapshot within 2.5s
	// (e.g. corporate firewall blocking firestore.googleapis.com), fetch via same-origin HTTP.
	const initialFallbackTimer = setTimeout(() => {
		if (!disposed && lastServerSyncAt === 0) {
			preferHttpUntil = Date.now() + HTTP_PREFER_COOLDOWN_MS;
			refreshFromServer('initial_fallback');
		}
	}, INITIAL_FALLBACK_MS);

	// Snap immediately when a phone wakes from sleep, returns from camera/another app, or regains Wi-Fi
	const handleVisibility = () => {
		const vis = typeof document !== 'undefined' ? document.visibilityState : 'unknown';
		recordDebugEvent('visibility', vis);
		if (vis === 'visible') {
			refreshFromServer('visibility');
		}
	};
	const handlePageshow = () => {
		recordDebugEvent('pageshow', 'resumed');
		refreshFromServer('pageshow');
	};
	const handleOnline = () => {
		recordDebugEvent('network', 'online');
		refreshFromServer('online');
	};
	const handleOffline = () => {
		recordDebugEvent('network', 'offline');
	};

	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', handleVisibility);
	}
	if (typeof window !== 'undefined') {
		window.addEventListener('pageshow', handlePageshow);
		window.addEventListener('online', handleOnline);
		window.addEventListener('offline', handleOffline);
	}

	// Staleness safety net: runs on iOS (where WebKit/Private Relay can stall streams) AND on any
	// device currently in HTTP fallback mode (e.g. corporate network blocking firestore.googleapis.com).
	/** @type {ReturnType<typeof setInterval> | null} */
	let safetyInterval = null;
	if (typeof window !== 'undefined') {
		safetyInterval = setInterval(() => {
			if (disposed) return;
			if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
			if (lastKnownStatus === 'finished') return;
			const now = Date.now();
			const inHttpFallback = now < preferHttpUntil;
			if (!isIOS && !inHttpFallback) return;
			if (now - lastServerSyncAt >= BASE_SAFETY_POLL_MS) {
				refreshFromServer('safety');
			}
		}, BASE_SAFETY_POLL_MS);
	}

	return () => {
		disposed = true;
		clearTimeout(initialFallbackTimer);
		unsub();
		if (activeRoomControllers.get(normalizedCode) === controller) {
			activeRoomControllers.delete(normalizedCode);
		}
		if (safetyInterval) clearInterval(safetyInterval);
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', handleVisibility);
		}
		if (typeof window !== 'undefined') {
			window.removeEventListener('pageshow', handlePageshow);
			window.removeEventListener('online', handleOnline);
			window.removeEventListener('offline', handleOffline);
		}
	};
}

/**
 * Sends a JSON POST with a strict AbortController timeout covering both network fetch
 * and response body parsing so a suspended tab or stalling proxy can never lock `busy = true`.
 * @param {string} url
 * @param {Record<string, any>} [body]
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} [auth]
 * @param {number} [timeoutMs]
 */
export async function postJson(url, body = {}, auth = {}, timeoutMs = POST_TIMEOUT_MS) {
	/** @type {Record<string, string>} */
	const headers = { 'content-type': 'application/json' };
	if (auth.hostToken) headers['x-host-token'] = auth.hostToken;
	if (auth.playerToken) headers['x-player-token'] = auth.playerToken;
	if (auth.playerId) headers['x-player-id'] = auth.playerId;

	const controller = new AbortController();
	const startedAt = Date.now();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	let loggedError = false;
	debugPostStart(url);

	try {
		const res = await fetch(url, {
			method: 'POST',
			headers,
			body: JSON.stringify(body),
			signal: controller.signal
		});
		const data = await res.json().catch(() => ({}));
		const ms = Date.now() - startedAt;
		if (!res.ok) {
			const message = data?.error || `Request failed (${res.status})`;
			loggedError = true;
			debugPostEnd(url, { status: res.status, ms, ok: false, error: message });
			throw new Error(message);
		}
		const stateUpdatedAt =
			data && typeof data === 'object' && data.state && typeof data.state.updatedAt === 'number'
				? data.state.updatedAt
				: null;
		debugPostEnd(url, { status: res.status, ms, ok: true, stateUpdatedAt });
		return data;
	} catch (err) {
		const ms = Date.now() - startedAt;
		if (err instanceof Error && err.name === 'AbortError') {
			const timeoutErr = new Error('Network timed out — syncing board…');
			/** @type {any} */ (timeoutErr).isTimeout = true;
			debugPostEnd(url, { status: null, ms, ok: false, error: `timeout (${timeoutMs}ms)` });
			throw timeoutErr;
		}
		if (!loggedError) {
			const msg = err instanceof Error ? err.message : 'Network error';
			debugPostEnd(url, { status: null, ms, ok: false, error: msg });
		}
		throw err;
	} finally {
		clearTimeout(timer);
	}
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
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export function apiStartGame(code, hostToken) {
	return postJson(`/api/games/${encodeURIComponent(code)}/start`, {}, { hostToken });
}

/**
 * @param {string} code
 * @param {number} tileIndex
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export function apiFlipTile(code, tileIndex, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/flip`, { tileIndex }, auth);
}

/**
 * @param {string} code
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export function apiClearMismatch(code, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/mismatch/clear`, {}, auth);
}

/**
 * @param {string} code
 * @param {'success' | 'fail'} outcome
 * @param {string} hostToken
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export function apiResolveChallenge(code, outcome, hostToken) {
	return postJson(`/api/games/${encodeURIComponent(code)}/challenge`, { outcome }, { hostToken });
}

/**
 * @param {string} code
 * @param {'use' | 'accept'} decision
 * @param {{ hostToken?: string | null, playerToken?: string | null, playerId?: string | null }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export function apiResolveMulligan(code, decision, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/mulligan`, { decision }, auth);
}

/**
 * @param {string} code
 * @param {PowerUpType} powerUpType
 * @param {string | null} targetPlayerId
 * @param {{ playerToken: string, playerId: string }} auth
 * @returns {Promise<{ ok: true, state: GameState }>}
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
 * @returns {Promise<{ ok: true, resolved: boolean, state: GameState }>}
 */
export function apiResolveBlockWindow(code, auth) {
	return postJson(`/api/games/${encodeURIComponent(code)}/block-window/resolve`, {}, auth);
}

/**
 * @param {string} code
 * @param {'skip_turn' | 'rematch'} action
 * @param {string} hostToken
 * @returns {Promise<{ ok: true, state: GameState }>}
 */
export function apiHostAction(code, action, hostToken) {
	return postJson(`/api/games/${encodeURIComponent(code)}/host`, { action }, { hostToken });
}
