/**
 * Lightweight in-memory diagnostics ring buffer for troubleshooting iOS / work-network
 * issues without Web Inspector. Zero Svelte reactivity overhead until the Debug HUD is opened.
 * Never stores auth tokens or secret headers.
 */

const MAX_DEBUG_EVENTS = 40;

/**
 * @typedef {Object} DebugEvent
 * @property {number} at
 * @property {string} kind
 * @property {string} detail
 */

/**
 * @typedef {Object} DebugState
 * @property {number | null} lastSnapshotAt
 * @property {boolean | null} lastSnapshotFromCache
 * @property {number | null} lastSnapshotUpdatedAt
 * @property {number | null} lastPostStateUpdatedAt
 * @property {string | null} lastSyncSource
 * @property {{ path: string, startedAt: number } | null} inFlightPost
 * @property {{ path: string, status: number | null, ms: number, ok: boolean, error?: string, at: number } | null} lastPost
 * @property {{ reason: string, startedAt: number, source: string } | null} inFlightRefresh
 * @property {number} httpFallbackUntil
 * @property {{ message: string, at: number } | null} lastError
 * @property {DebugEvent[]} events
 */

/** @type {DebugState} */
const state = {
	lastSnapshotAt: null,
	lastSnapshotFromCache: null,
	lastSnapshotUpdatedAt: null,
	lastPostStateUpdatedAt: null,
	lastSyncSource: null,
	inFlightPost: null,
	lastPost: null,
	inFlightRefresh: null,
	httpFallbackUntil: 0,
	lastError: null,
	events: []
};

/**
 * @param {string} kind
 * @param {string} detail
 */
export function recordDebugEvent(kind, detail) {
	const entry = { at: Date.now(), kind, detail };
	state.events.push(entry);
	if (state.events.length > MAX_DEBUG_EVENTS) {
		state.events.splice(0, state.events.length - MAX_DEBUG_EVENTS);
	}
}

/**
 * @param {string} message
 */
export function recordDebugError(message) {
	state.lastError = { message, at: Date.now() };
	recordDebugEvent('error', message);
}

/**
 * @param {string} url
 */
function safePath(url) {
	try {
		if (url.startsWith('http://') || url.startsWith('https://')) {
			return new URL(url).pathname;
		}
	} catch {
		// fall through
	}
	return url.split('?')[0];
}

/**
 * @param {string} url
 */
export function debugPostStart(url) {
	const path = safePath(url);
	state.inFlightPost = { path, startedAt: Date.now() };
	recordDebugEvent('post_start', path);
}

/**
 * @param {string} url
 * @param {{ status: number | null, ms: number, ok: boolean, error?: string, stateUpdatedAt?: number | null }} info
 */
export function debugPostEnd(url, info) {
	const path = safePath(url);
	const now = Date.now();
	state.inFlightPost = null;
	state.lastPost = {
		path,
		status: info.status,
		ms: info.ms,
		ok: info.ok,
		error: info.error,
		at: now
	};
	if (typeof info.stateUpdatedAt === 'number') {
		state.lastPostStateUpdatedAt = info.stateUpdatedAt;
		state.lastSyncSource = 'post';
	}
	if (info.ok) {
		recordDebugEvent('post_ok', `${path} ${info.status ?? ''} (${info.ms}ms)`);
	} else {
		const msg = `${path} failed (${info.ms}ms): ${info.error ?? info.status ?? 'unknown'}`;
		state.lastError = { message: msg, at: now };
		recordDebugEvent('post_err', msg);
	}
}

/**
 * @param {{ fromCache: boolean, updatedAt: number | null, source: string }} info
 */
export function debugSyncDelivered(info) {
	const now = Date.now();
	if (info.source === 'snapshot') {
		state.lastSnapshotAt = now;
		state.lastSnapshotFromCache = info.fromCache;
		state.lastSnapshotUpdatedAt = info.updatedAt;
	}
	state.lastSyncSource = info.source;
	recordDebugEvent(
		info.source,
		`ts=${info.updatedAt ?? 'null'} cache=${info.fromCache}`
	);
}

/**
 * @param {string} reason
 * @param {string} source
 */
export function debugRefreshStart(reason, source) {
	state.inFlightRefresh = { reason, startedAt: Date.now(), source };
	recordDebugEvent('refresh_start', `${reason} via ${source}`);
}

/**
 * @param {string} detail
 * @param {number} [httpFallbackUntil]
 */
export function debugRefreshEnd(detail, httpFallbackUntil) {
	state.inFlightRefresh = null;
	if (typeof httpFallbackUntil === 'number') {
		state.httpFallbackUntil = httpFallbackUntil;
	}
	recordDebugEvent('refresh_end', detail);
}

/**
 * Returns a plain JSON-safe snapshot of current diagnostics.
 */
export function getDebugSnapshot() {
	return {
		...state,
		online: typeof navigator !== 'undefined' ? navigator.onLine : null,
		visibility: typeof document !== 'undefined' ? document.visibilityState : null,
		events: [...state.events]
	};
}

export function clearDebugLog() {
	state.events = [];
	state.lastError = null;
}
