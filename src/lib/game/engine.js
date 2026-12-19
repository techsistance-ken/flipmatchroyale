import { getThemePack } from '$lib/themes/index.js';

export const TOTAL_TILES = 38;
export const PRIZE_PAIR_COUNT = 12;
export const CHALLENGE_COUNT = 6;
export const LANDMINE_COUNT = 6;
export const START_OVER_THRESHOLD_PRIZE_PAIRS = 3;
export const BLOCK_WINDOW_MS = 10_000;
export const MAX_EVENT_LOG = 18;
export const MAX_PLAYERS = 12;

/**
 * @typedef {import('./types.js').GameState} GameState
 * @typedef {import('./types.js').SecretTile} SecretTile
 * @typedef {import('./types.js').PublicTile} PublicTile
 * @typedef {import('./types.js').PlayerState} PlayerState
 * @typedef {import('./types.js').PowerUpType} PowerUpType
 * @typedef {import('./types.js').ThemePack} ThemePack
 */

/**
 * Pure Fisher-Yates shuffle returning a new array.
 * @template T
 * @param {readonly T[]} items
 * @param {() => number} [rng]
 * @returns {T[]}
 */
export function shuffle(items, rng = Math.random) {
	const arr = [...items];
	for (let i = arr.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[arr[i], arr[j]] = [arr[j], arr[i]];
	}
	return arr;
}

/**
 * Builds and shuffles a fresh 38-tile secret board from a theme pack.
 * 12 Prize Pairs (24) + 6 Challenges (6) + 6 Landmines (6) + 1 Start Over Pair (2) = 38.
 * @param {ThemePack} pack
 * @param {() => number} [rng]
 * @returns {SecretTile[]}
 */
export function createSecretBoard(pack, rng = Math.random) {
	/** @type {Omit<SecretTile, 'index'>[]} */
	const raw = [];

	// 12 Prize Pairs (24 tiles)
	const prizes = pack.prizePairs.slice(0, PRIZE_PAIR_COUNT);
	for (const p of prizes) {
		for (let copy = 0; copy < 2; copy++) {
			raw.push({
				kind: 'prize',
				id: `${p.id}-${copy + 1}`,
				pairId: p.id,
				label: p.label,
				icon: p.icon,
				accent: p.accent ?? null
			});
		}
	}

	// 6 Action / Challenge Tiles
	const challenges = pack.challenges.slice(0, CHALLENGE_COUNT);
	for (const c of challenges) {
		raw.push({
			kind: 'challenge',
			id: c.id,
			pairId: null,
			label: c.title,
			icon: c.icon,
			prompt: c.prompt
		});
	}

	// 6 Landmines
	const landmines = pack.landmines.slice(0, LANDMINE_COUNT);
	for (const m of landmines) {
		raw.push({
			kind: 'landmine',
			id: m.id,
			pairId: null,
			label: m.title,
			icon: m.icon,
			description: m.description,
			effect: m.effect
		});
	}

	// 1 Start Over Pair (2 tiles)
	for (let copy = 0; copy < 2; copy++) {
		raw.push({
			kind: 'start_over',
			id: `start-over-${copy + 1}`,
			pairId: 'start_over',
			label: pack.startOver.title,
			icon: pack.startOver.icon,
			description: pack.startOver.resetDescription
		});
	}

	const shuffled = shuffle(raw, rng);
	return shuffled.map((tile, index) => ({ ...tile, index }));
}

/**
 * Creates 38 face-down sanitized public tiles (no leaked identities).
 * @param {number} [count]
 * @returns {PublicTile[]}
 */
export function createHiddenPublicTiles(count = TOTAL_TILES) {
	return Array.from({ length: count }, (_, index) => ({
		index,
		state: 'hidden',
		kind: null,
		payload: null
	}));
}

/**
 * Converts a SecretTile into a revealed PublicTile payload.
 * @param {SecretTile} secret
 * @param {boolean} [mysteryPrize]
 * @param {ThemePack} [pack]
 * @returns {NonNullable<PublicTile['payload']>}
 */
function toPublicPayload(secret, mysteryPrize = false, pack = undefined) {
	if (mysteryPrize && pack) {
		return {
			id: secret.id,
			pairId: secret.pairId ?? null,
			label: pack.startOver.mysteryPrizeTitle,
			title: pack.startOver.mysteryPrizeTitle,
			icon: pack.startOver.mysteryPrizeIcon,
			description: pack.startOver.mysteryPrizeDescription,
			mysteryPrize: true
		};
	}
	return {
		id: secret.id,
		pairId: secret.pairId ?? null,
		label: secret.label,
		title: secret.label,
		icon: secret.icon,
		accent: secret.accent ?? null,
		prompt: secret.prompt ?? null,
		description: secret.description ?? null,
		effect: secret.effect ?? null
	};
}

/**
 * Returns a fresh lobby GameState.
 * @param {string} code
 * @param {string} themePackId
 * @param {number} [now]
 * @returns {GameState}
 */
export function createInitialGameState(code, themePackId, now = Date.now()) {
	// Validate theme pack exists
	getThemePack(themePackId);
	return {
		code,
		themePackId,
		status: 'lobby',
		createdAt: now,
		updatedAt: now,
		roundNumber: 0,
		resetCount: 0,
		startOverActive: true,
		remainingPrizePairs: PRIZE_PAIR_COUNT,
		turnOrder: [],
		activePlayerId: null,
		turnPhase: 'flip_1',
		selectedTileIndices: [],
		tiles: createHiddenPublicTiles(TOTAL_TILES),
		players: {},
		pendingChallenge: null,
		pendingMulligan: null,
		blockWindow: null,
		eventLog: []
	};
}

/**
 * Deep clones GameState and SecretTile[] so engine operations remain pure.
 * @param {GameState} state
 * @param {SecretTile[]} secretBoard
 * @returns {{ state: GameState, secretBoard: SecretTile[] }}
 */
function clonePair(state, secretBoard) {
	return {
		state: structuredClone(state),
		secretBoard: structuredClone(secretBoard)
	};
}

/**
 * Appends an event to the bounded event log.
 * @param {GameState} state
 * @param {string} type
 * @param {string} message
 * @param {number} now
 * @param {string} [icon]
 * @param {number[]} [affectedTiles]
 * @param {{ actorPlayerId?: string, targetPlayerId?: string, boardWide?: boolean, cardTitle?: string, cardRule?: string }} [meta]
 */
function pushEvent(state, type, message, now, icon = '✨', affectedTiles = undefined, meta = undefined) {
	const id = `${now}-${state.eventLog.length + 1}-${Math.floor(Math.random() * 1000)}`;
	/** @type {import('./types.js').GameEvent} */
	const entry = { id, type, message, icon, at: now };
	if (affectedTiles && affectedTiles.length > 0) {
		entry.affectedTiles = affectedTiles;
	}
	if (meta?.cardTitle) entry.cardTitle = meta.cardTitle;
	if (meta?.cardRule) entry.cardRule = meta.cardRule;
	if (meta?.actorPlayerId) entry.actorPlayerId = meta.actorPlayerId;
	if (meta?.targetPlayerId) entry.targetPlayerId = meta.targetPlayerId;
	if (meta?.boardWide) entry.boardWide = true;
	state.eventLog = [entry, ...state.eventLog].slice(0, MAX_EVENT_LOG);
}

/**
 * Adds a player to a game in lobby.
 * @param {GameState} state
 * @param {string} playerId
 * @param {string} name
 * @param {number} [now]
 * @returns {GameState}
 */
export function addPlayerToLobby(state, playerId, name, now = Date.now()) {
	if (state.status !== 'lobby') {
		throw new Error('Cannot join after the game has started');
	}
	const trimmed = name.trim().slice(0, 24);
	if (!trimmed) {
		throw new Error('Display name is required');
	}
	if (state.turnOrder.length >= MAX_PLAYERS) {
		throw new Error(`Room is full (max ${MAX_PLAYERS} players)`);
	}
	const duplicate = Object.values(state.players).some(
		(p) => p.name.toLowerCase() === trimmed.toLowerCase()
	);
	if (duplicate) {
		throw new Error('That name is already taken in this room');
	}

	const next = structuredClone(state);
	const seatIndex = next.turnOrder.length;
	next.players[playerId] = {
		id: playerId,
		name: trimmed,
		seatIndex,
		prizeBadges: 0,
		prizes: [],
		stocking: [],
		skipNextTurn: false,
		extraTurnsQueued: 0,
		joinedAt: now
	};
	next.turnOrder.push(playerId);
	next.updatedAt = now;
	pushEvent(next, 'player_joined', `${trimmed} joined the party!`, now, '🎉');
	return next;
}

/**
 * Starts a game (or restarts a rematch), shuffling turn order and all 38 tiles.
 * @param {GameState} state
 * @param {number} [now]
 * @param {() => number} [rng]
 * @returns {{ state: GameState, secretBoard: SecretTile[] }}
 */
export function startGame(state, now = Date.now(), rng = Math.random) {
	if (state.turnOrder.length < 2) {
		throw new Error('At least 2 players are needed to start');
	}
	const pack = getThemePack(state.themePackId);
	const next = structuredClone(state);
	const secretBoard = createSecretBoard(pack, rng);
	const shuffledOrder = shuffle(next.turnOrder, rng);

	next.status = 'playing';
	next.roundNumber = (next.roundNumber || 0) + 1;
	next.resetCount = 0;
	next.startOverActive = true;
	next.remainingPrizePairs = PRIZE_PAIR_COUNT;
	next.turnOrder = shuffledOrder;
	next.activePlayerId = shuffledOrder[0];
	next.turnPhase = 'flip_1';
	next.selectedTileIndices = [];
	next.tiles = createHiddenPublicTiles(TOTAL_TILES);
	next.pendingChallenge = null;
	next.pendingMulligan = null;
	next.blockWindow = null;
	next.updatedAt = now;

	shuffledOrder.forEach((pid, idx) => {
		const p = next.players[pid];
		if (p) {
			p.seatIndex = idx;
			p.prizeBadges = 0;
			p.prizes = [];
			p.stocking = [];
			p.skipNextTurn = false;
			p.extraTurnsQueued = 0;
		}
	});

	const firstPlayer = next.players[shuffledOrder[0]];
	pushEvent(
		next,
		'game_started',
		`${pack.name} begins! ${firstPlayer.name} goes first.`,
		now,
		pack.ui.prizeBadgeIcon
	);
	return { state: next, secretBoard };
}

/**
 * Returns the eligible Power-Up drop pool.
 * Block Start Over ONLY drops while the Start Over pair is still active on the board.
 * @param {GameState} state
 * @returns {PowerUpType[]}
 */
export function getEligiblePowerUpPool(state) {
	/** @type {PowerUpType[]} */
	const pool = ['extra_turn', 'steal_prize', 'mulligan'];
	if (state.startOverActive) {
		pool.push('block_start_over');
	}
	return pool;
}

/**
 * Checks whether a player can currently activate Block Start Over.
 * Must hold `block_start_over` AND have at least 1 Prize Badge.
 * @param {PlayerState} player
 * @returns {boolean}
 */
export function isEligibleToBlockStartOver(player) {
	return player.prizeBadges >= 1 && player.stocking.includes('block_start_over');
}

/**
 * Advances to the next turn, honoring Extra Turn queue and Lose Next Turn skips.
 * @param {GameState} state
 * @param {number} now
 */
function advanceTurn(state, now) {
	state.selectedTileIndices = [];
	state.turnPhase = 'flip_1';

	if (state.remainingPrizePairs <= 0) {
		state.status = 'finished';
		state.activePlayerId = null;
		pushEvent(state, 'game_finished', 'All 12 Prize Pairs claimed! Time to distribute prizes!', now, '🏆');
		return;
	}

	const currentId = state.activePlayerId;
	if (currentId && state.players[currentId]?.extraTurnsQueued > 0) {
		state.players[currentId].extraTurnsQueued -= 1;
		pushEvent(
			state,
			'extra_turn_used',
			`${state.players[currentId].name} takes their Extra Turn!`,
			now,
			'⚡',
			undefined,
			{ actorPlayerId: currentId }
		);
		return;
	}

	const order = state.turnOrder;
	if (order.length === 0) return;

	let idx = currentId ? order.indexOf(currentId) : -1;
	// Try up to order.length * 2 steps to skip frozen players cleanly
	for (let step = 0; step < order.length * 2; step++) {
		idx = (idx + 1) % order.length;
		const candidateId = order[idx];
		const candidate = state.players[candidateId];
		if (!candidate) continue;
		if (candidate.skipNextTurn) {
			candidate.skipNextTurn = false;
			pushEvent(
				state,
				'turn_skipped',
				`${candidate.name} was frozen and loses this turn!`,
				now,
				'🧊',
				undefined,
				{ actorPlayerId: candidateId }
			);
			continue;
		}
		state.activePlayerId = candidateId;
		return;
	}

	// Fallback if somehow everyone was flagged
	state.activePlayerId = order[0];
}

/**
 * Hides a single tile back to face-down with sanitized null payload.
 * @param {GameState} state
 * @param {number} tileIndex
 */
function hideTile(state, tileIndex) {
	const tile = state.tiles[tileIndex];
	if (tile) {
		tile.state = 'hidden';
		tile.kind = null;
		tile.payload = null;
	}
}

/**
 * Permanently removes a tile from active play (e.g., resolved challenge, landmine, or Start Over).
 * Retains the already-revealed `kind` and `payload` so the UI can show it faded/stamped as used.
 * @param {GameState} state
 * @param {number} tileIndex
 */
function removeTile(state, tileIndex) {
	const tile = state.tiles[tileIndex];
	if (tile) {
		tile.state = 'removed';
	}
}

/**
 * Ensures a player's `prizes` array is initialized (defensive for older/seeded test states).
 * @param {PlayerState} player
 * @returns {import('./types.js').WonPrize[]}
 */
function ensurePrizes(player) {
	if (!Array.isArray(player.prizes)) {
		player.prizes = [];
	}
	return player.prizes;
}

/**
 * Transfers 1 prize card from `fromPlayer` to `toPlayer` (takes the most recently won card,
 * or falls back cleanly if a unit test directly mutated `prizeBadges` without pushing into `prizes`).
 * @param {PlayerState} fromPlayer
 * @param {PlayerState} toPlayer
 * @returns {import('./types.js').WonPrize | null}
 */
function transferOnePrize(fromPlayer, toPlayer) {
	const fromList = ensurePrizes(fromPlayer);
	const toList = ensurePrizes(toPlayer);
	fromPlayer.prizeBadges = Math.max(0, fromPlayer.prizeBadges - 1);
	toPlayer.prizeBadges += 1;
	const moved = fromList.pop() ?? null;
	if (moved) {
		toList.push(moved);
	}
	return moved;
}

/**
 * When a prize-moving Landmine isn't actionable right now (e.g. 0 badges to pass or no leader to swap),
 * swaps it with a random hidden Prize tile so the Landmine stays armed for later and this spot becomes
 * guaranteed safe with a Prize card underneath.
 * @param {GameState} state
 * @param {SecretTile[]} secretBoard
 * @param {SecretTile} mineTile
 * @param {string} playerId
 * @param {number | null} excludeIndex
 * @param {number} now
 * @param {() => number} rng
 * @param {{ cardTitle: string, cardRule: string }} cardMeta
 */
function swapNonActionableLandmineWithPrize(
	state,
	secretBoard,
	mineTile,
	playerId,
	excludeIndex,
	now,
	rng,
	cardMeta
) {
	const tileIdx = mineTile.index;
	const hiddenPrizes = state.tiles
		.filter((t) => t.state === 'hidden' && t.index !== tileIdx && secretBoard[t.index]?.kind === 'prize')
		.map((t) => t.index);
	const preferred =
		excludeIndex !== null ? hiddenPrizes.filter((i) => i !== excludeIndex) : hiddenPrizes;
	const pool = preferred.length > 0 ? preferred : hiddenPrizes;

	if (pool.length === 0) {
		// Late-game fallback: no hidden prizes left to swap with
		removeTile(state, tileIdx);
		pushEvent(
			state,
			'landmine',
			`Not actionable right now — dodged it!`,
			now,
			mineTile.icon,
			undefined,
			{ ...cardMeta, actorPlayerId: playerId }
		);
		return;
	}

	const swapIdx = pool[Math.floor(rng() * pool.length)];
	const prizeSecret = secretBoard[swapIdx];

	secretBoard[tileIdx] = { ...prizeSecret, index: tileIdx };
	secretBoard[swapIdx] = { ...mineTile, index: swapIdx };
	hideTile(state, tileIdx);

	pushEvent(
		state,
		'landmine',
		`Not actionable right now — swapped with an undiscovered Prize card! Tile #${tileIdx + 1} is now guaranteed to be a Prize!`,
		now,
		mineTile.icon,
		[tileIdx],
		{ ...cardMeta, actorPlayerId: playerId, boardWide: true }
	);
}

/**
 * Executes a Landmine effect immediately against the active player/board.
 * Removes the tile once resolved, OR swaps it back into the board with an undiscovered Prize
 * if a prize-moving landmine isn't actionable yet.
 * @param {GameState} state
 * @param {SecretTile[]} secretBoard
 * @param {SecretTile} mineTile
 * @param {string} playerId
 * @param {number | null} priorFlipIndex
 * @param {number} now
 * @param {() => number} rng
 */
function executeLandmine(state, secretBoard, mineTile, playerId, priorFlipIndex, now, rng) {
	const player = state.players[playerId];
	const effect = mineTile.effect;
	const cardMeta = {
		cardTitle: mineTile.label,
		cardRule: mineTile.description ?? ''
	};

	if (effect === 'PASS_PRIZE_RIGHT') {
		const idx = state.turnOrder.indexOf(playerId);
		const rightId = state.turnOrder[(idx + 1) % state.turnOrder.length];
		const rightPlayer = state.players[rightId];
		if (player.prizeBadges > 0 && rightPlayer && rightId !== playerId) {
			removeTile(state, mineTile.index);
			const moved = transferOnePrize(player, rightPlayer);
			const movedLabel = moved ? `${moved.icon} ${moved.label}` : '1 Prize Badge';
			pushEvent(
				state,
				'landmine',
				`${player.name} passes ${movedLabel} to ${rightPlayer.name}! (${player.name}: ${player.prizeBadges}, ${rightPlayer.name}: ${rightPlayer.prizeBadges})`,
				now,
				mineTile.icon,
				undefined,
				{ ...cardMeta, actorPlayerId: playerId, targetPlayerId: rightId }
			);
		} else {
			swapNonActionableLandmineWithPrize(
				state,
				secretBoard,
				mineTile,
				playerId,
				priorFlipIndex,
				now,
				rng,
				cardMeta
			);
		}
		return;
	}

	if (effect === 'TRADE_WITH_LEADER') {
		const allPlayers = state.turnOrder.map((id) => state.players[id]).filter(Boolean);
		const maxBadges = Math.max(...allPlayers.map((p) => p.prizeBadges));
		const leaders = allPlayers.filter((p) => p.prizeBadges === maxBadges && p.id !== playerId);
		if (maxBadges === 0 || leaders.length === 0) {
			swapNonActionableLandmineWithPrize(
				state,
				secretBoard,
				mineTile,
				playerId,
				priorFlipIndex,
				now,
				rng,
				cardMeta
			);
		} else {
			removeTile(state, mineTile.index);
			const chosenLeader = leaders[Math.floor(rng() * leaders.length)];
			const tmpBadges = player.prizeBadges;
			player.prizeBadges = chosenLeader.prizeBadges;
			chosenLeader.prizeBadges = tmpBadges;
			const tmpPrizes = [...ensurePrizes(player)];
			player.prizes = [...ensurePrizes(chosenLeader)];
			chosenLeader.prizes = tmpPrizes;
			pushEvent(
				state,
				'landmine',
				`${player.name} swaps Prizes with ${chosenLeader.name}! (${player.name}: ${player.prizeBadges}, ${chosenLeader.name}: ${chosenLeader.prizeBadges})`,
				now,
				mineTile.icon,
				undefined,
				{ ...cardMeta, actorPlayerId: playerId, targetPlayerId: chosenLeader.id }
			);
		}
		return;
	}

	if (effect === 'SHUFFLE_4_UNFLIPPED') {
		removeTile(state, mineTile.index);
		const hiddenIndices = state.tiles
			.filter((t) => t.state === 'hidden')
			.map((t) => t.index);
		const picked = shuffle(hiddenIndices, rng).slice(0, Math.min(4, hiddenIndices.length));
		if (picked.length >= 2) {
			const originalSecrets = picked.map((i) => secretBoard[i]);
			let permuted = shuffle(originalSecrets, rng);
			// Guarantee at least one tile actually moves
			if (permuted.every((tile, k) => tile.id === originalSecrets[k].id)) {
				permuted = [...originalSecrets.slice(1), originalSecrets[0]];
			}
			picked.forEach((boardIdx, k) => {
				secretBoard[boardIdx] = { ...permuted[k], index: boardIdx };
			});
			const tileNums = [...picked].sort((a, b) => a - b).map((i) => `#${i + 1}`).join(', ');
			pushEvent(
				state,
				'landmine',
				`Tiles ${tileNums} were just scrambled!`,
				now,
				mineTile.icon,
				picked,
				{ ...cardMeta, actorPlayerId: playerId, boardWide: true }
			);
		} else {
			pushEvent(
				state,
				'landmine',
				`Not enough face-down tiles left to scramble!`,
				now,
				mineTile.icon,
				undefined,
				{ ...cardMeta, actorPlayerId: playerId }
			);
		}
		return;
	}

	if (effect === 'LOSE_NEXT_TURN') {
		removeTile(state, mineTile.index);
		player.skipNextTurn = true;
		pushEvent(
			state,
			'landmine',
			`${player.name} is snowed in and will skip their next turn!`,
			now,
			mineTile.icon,
			undefined,
			{ ...cardMeta, actorPlayerId: playerId }
		);
	}
}

/**
 * Active player flips a face-down tile on the board.
 * @param {GameState} currentState
 * @param {SecretTile[]} currentSecretBoard
 * @param {string} playerId
 * @param {number} tileIndex
 * @param {number} [now]
 * @param {() => number} [rng]
 * @returns {{ state: GameState, secretBoard: SecretTile[] }}
 */
export function flipTile(
	currentState,
	currentSecretBoard,
	playerId,
	tileIndex,
	now = Date.now(),
	rng = Math.random
) {
	if (currentState.status !== 'playing') {
		throw new Error(`Cannot flip while game status is "${currentState.status}"`);
	}
	if (currentState.turnPhase === 'mismatch_reveal') {
		throw new Error('Wait for the mismatched tiles to flip back');
	}
	if (currentState.activePlayerId !== playerId) {
		throw new Error('It is not your turn');
	}
	if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= currentState.tiles.length) {
		throw new Error('Invalid tile index');
	}
	const targetPublic = currentState.tiles[tileIndex];
	if (targetPublic.state !== 'hidden') {
		throw new Error('Tile is already revealed or removed');
	}

	const { state, secretBoard } = clonePair(currentState, currentSecretBoard);
	const pack = getThemePack(state.themePackId);
	const player = state.players[playerId];
	const secret = secretBoard[tileIndex];

	// Reveal the tile publicly
	state.tiles[tileIndex] = {
		index: tileIndex,
		state: 'flipped',
		kind: secret.kind,
		payload: toPublicPayload(secret)
	};
	state.updatedAt = now;

	const priorFlipIndex = state.selectedTileIndices.length === 1 ? state.selectedTileIndices[0] : null;

	// 1) Action / Challenge tile (immediate singleton trigger)
	if (secret.kind === 'challenge') {
		state.status = 'challenge_pending';
		state.pendingChallenge = {
			tileIndex,
			priorFlipIndex,
			playerId,
			challengeId: secret.id,
			icon: secret.icon,
			title: secret.label,
			prompt: secret.prompt ?? ''
		};
		pushEvent(
			state,
			'challenge_triggered',
			`${player.name} triggered Challenge: "${secret.label}"!`,
			now,
			secret.icon,
			[tileIndex]
		);
		return { state, secretBoard };
	}

	// 2) Landmine tile (immediate chaos, unless player has a Mulligan!)
	if (secret.kind === 'landmine') {
		if (player.stocking.includes('mulligan')) {
			state.status = 'mulligan_pending';
			state.pendingMulligan = {
				playerId,
				reason: 'landmine',
				tileIndices: priorFlipIndex !== null ? [priorFlipIndex, tileIndex] : [tileIndex],
				landmineIndex: tileIndex,
				priorFlipIndex,
				title: secret.label,
				description: secret.description ?? '',
				icon: secret.icon
			};
			pushEvent(
				state,
				'mulligan_prompt',
				`${player.name} hit ${secret.label}! Use a Mulligan to negate it?`,
				now,
				pack.powerUps.mulligan.icon,
				[tileIndex]
			);
			return { state, secretBoard };
		}

		// No Mulligan: execute immediately (executeLandmine removes OR swaps back if not actionable)
		if (priorFlipIndex !== null) {
			hideTile(state, priorFlipIndex);
		}
		executeLandmine(state, secretBoard, secret, playerId, priorFlipIndex, now, rng);
		advanceTurn(state, now);
		return { state, secretBoard };
	}

	// 3) Matchable tiles (Prize or Start Over)
	if (state.turnPhase === 'flip_1') {
		state.selectedTileIndices = [tileIndex];
		state.turnPhase = 'flip_2';
		return { state, secretBoard };
	}

	// Flip 2: compare against Flip 1
	const firstIndex = state.selectedTileIndices[0];
	const firstSecret = secretBoard[firstIndex];
	state.selectedTileIndices = [firstIndex, tileIndex];

	// 3a) Matched Prize Pair!
	if (firstSecret.kind === 'prize' && secret.kind === 'prize' && firstSecret.pairId === secret.pairId) {
		state.tiles[firstIndex].state = 'matched';
		state.tiles[tileIndex].state = 'matched';
		player.prizeBadges += 1;
		ensurePrizes(player).push({
			id: secret.pairId ?? secret.id,
			label: secret.label,
			icon: secret.icon
		});
		state.remainingPrizePairs = Math.max(0, state.remainingPrizePairs - 1);
		pushEvent(
			state,
			'prize_matched',
			`${player.name} matched ${secret.label} (+1 ${pack.ui.prizeBadgeSingular})!`,
			now,
			secret.icon,
			[firstIndex, tileIndex]
		);
		advanceTurn(state, now);
		return { state, secretBoard };
	}

	// 3b) Matched Start Over Pair!
	if (firstSecret.kind === 'start_over' && secret.kind === 'start_over') {
		if (state.remainingPrizePairs > START_OVER_THRESHOLD_PRIZE_PAIRS) {
			// > 3 prize pairs remaining -> open 10-second reactive BLOCK IT! window
			state.status = 'block_window';
			state.blockWindow = {
				triggeredByPlayerId: playerId,
				tileIndices: [firstIndex, tileIndex],
				startsAt: now,
				endsAt: now + BLOCK_WINDOW_MS,
				status: 'open',
				blockedByPlayerId: null
			};
			pushEvent(
				state,
				'start_over_triggered',
				`${player.name} matched START OVER! 10 seconds to BLOCK IT!`,
				now,
				pack.startOver.icon,
				[firstIndex, tileIndex]
			);
			return { state, secretBoard };
		}

		// <= 3 prize pairs remaining -> Mystery Prize (+1 bonus Prize Badge)
		state.tiles[firstIndex] = {
			index: firstIndex,
			state: 'matched',
			kind: 'start_over',
			payload: toPublicPayload(firstSecret, true, pack)
		};
		state.tiles[tileIndex] = {
			index: tileIndex,
			state: 'matched',
			kind: 'start_over',
			payload: toPublicPayload(secret, true, pack)
		};
		player.prizeBadges += 1;
		ensurePrizes(player).push({
			id: 'mystery-prize',
			label: pack.startOver.mysteryPrizeTitle,
			icon: pack.startOver.mysteryPrizeIcon
		});
		state.startOverActive = false;
		pushEvent(
			state,
			'mystery_prize',
			`${player.name} matched Start Over with <= 3 Prize Pairs left—Mystery Prize (+1 ${pack.ui.prizeBadgeSingular})!`,
			now,
			pack.startOver.mysteryPrizeIcon,
			[firstIndex, tileIndex],
			{ actorPlayerId: playerId, boardWide: true }
		);
		advanceTurn(state, now);
		return { state, secretBoard };
	}

	// 3c) Mismatch!
	if (player.stocking.includes('mulligan')) {
		state.status = 'mulligan_pending';
		state.pendingMulligan = {
			playerId,
			reason: 'mismatch',
			tileIndices: [firstIndex, tileIndex],
			landmineIndex: null,
			priorFlipIndex: firstIndex,
			title: 'Mismatch!',
			description: 'Use a Mulligan to retry your turn without passing?',
			icon: pack.powerUps.mulligan.icon
		};
		pushEvent(
			state,
			'mulligan_prompt',
			`${player.name} missed the match—use a Mulligan to retry?`,
			now,
			pack.powerUps.mulligan.icon,
			[firstIndex, tileIndex]
		);
		return { state, secretBoard };
	}

	// Standard mismatch: keep visible briefly until Host/Client clears it
	state.turnPhase = 'mismatch_reveal';
	pushEvent(
		state,
		'mismatch',
		`${player.name} flipped ${firstSecret.label} & ${secret.label} — no match.`,
		now,
		'🔄',
		[firstIndex, tileIndex]
	);
	return { state, secretBoard };
}

/**
 * Flips mismatched tiles back face-down after the brief viewing pause and advances turn.
 * @param {GameState} currentState
 * @param {number} [now]
 * @returns {GameState}
 */
export function clearMismatch(currentState, now = Date.now()) {
	if (currentState.status !== 'playing' || currentState.turnPhase !== 'mismatch_reveal') {
		throw new Error('No mismatch waiting to be cleared');
	}
	const state = structuredClone(currentState);
	for (const idx of state.selectedTileIndices) {
		hideTile(state, idx);
	}
	state.updatedAt = now;
	advanceTurn(state, now);
	return state;
}

/**
 * Host resolves a pending Action / Challenge tile with Success or Fail.
 * Success awards a random Power-Up from the eligible pool and lets the player continue their turn.
 * Fail ends the player's turn.
 * @param {GameState} currentState
 * @param {'success' | 'fail'} outcome
 * @param {number} [now]
 * @param {() => number} [rng]
 * @returns {GameState}
 */
export function resolveChallenge(currentState, outcome, now = Date.now(), rng = Math.random) {
	if (currentState.status !== 'challenge_pending' || !currentState.pendingChallenge) {
		throw new Error('No challenge is currently pending');
	}
	if (outcome !== 'success' && outcome !== 'fail') {
		throw new Error('Outcome must be "success" or "fail"');
	}

	const state = structuredClone(currentState);
	const pack = getThemePack(state.themePackId);
	const pending = state.pendingChallenge;
	if (!pending) throw new Error('No challenge is currently pending');
	const player = state.players[pending.playerId];

	// Resolve and remove the challenge tile; hide any Flip 1 tile that preceded it
	removeTile(state, pending.tileIndex);
	if (pending.priorFlipIndex !== null) {
		hideTile(state, pending.priorFlipIndex);
	}
	state.pendingChallenge = null;
	state.status = 'playing';
	state.updatedAt = now;

	if (outcome === 'success') {
		const pool = getEligiblePowerUpPool(state);
		const awarded = pool[Math.floor(rng() * pool.length)];
		player.stocking.push(awarded);
		const powerUpMeta = pack.powerUps[awarded];
		const inventoryNoun = pack.ui.inventoryLabel.replace(/^your\s+/i, '');
		state.selectedTileIndices = [];
		state.turnPhase = 'flip_1';
		pushEvent(
			state,
			'challenge_success',
			`${player.name} nailed "${pending.title}" and earned ${powerUpMeta.name} for their ${inventoryNoun}!`,
			now,
			powerUpMeta.icon,
			undefined,
			{ actorPlayerId: pending.playerId }
		);
	} else {
		pushEvent(
			state,
			'challenge_fail',
			`${player.name} missed "${pending.title}" — turn ends!`,
			now,
			'💨',
			undefined,
			{ actorPlayerId: pending.playerId }
		);
		advanceTurn(state, now);
	}

	return state;
}

/**
 * Active player decides whether to spend their Mulligan on a Landmine or Mismatch.
 * @param {GameState} currentState
 * @param {SecretTile[]} currentSecretBoard
 * @param {string} playerId
 * @param {'use' | 'accept'} decision
 * @param {number} [now]
 * @param {() => number} [rng]
 * @returns {{ state: GameState, secretBoard: SecretTile[] }}
 */
export function resolveMulligan(
	currentState,
	currentSecretBoard,
	playerId,
	decision,
	now = Date.now(),
	rng = Math.random
) {
	if (currentState.status !== 'mulligan_pending' || !currentState.pendingMulligan) {
		throw new Error('No mulligan prompt is active');
	}
	if (currentState.pendingMulligan.playerId !== playerId) {
		throw new Error('Only the active player can respond to this Mulligan prompt');
	}
	if (decision !== 'use' && decision !== 'accept') {
		throw new Error('Decision must be "use" or "accept"');
	}

	const { state, secretBoard } = clonePair(currentState, currentSecretBoard);
	const pending = state.pendingMulligan;
	if (!pending) throw new Error('No mulligan prompt is active');
	const player = state.players[playerId];
	state.pendingMulligan = null;
	state.status = 'playing';
	state.updatedAt = now;

	if (decision === 'use') {
		const mIdx = player.stocking.indexOf('mulligan');
		if (mIdx === -1) {
			throw new Error('You do not have a Mulligan in your Stocking');
		}
		player.stocking.splice(mIdx, 1);

		if (pending.reason === 'landmine' && pending.landmineIndex !== null) {
			// Disarm and remove the landmine!
			removeTile(state, pending.landmineIndex);
			if (pending.priorFlipIndex !== null) {
				// Happened on 2nd flip: keep 1st flip revealed and let player pick another 2nd tile
				state.selectedTileIndices = [pending.priorFlipIndex];
				state.turnPhase = 'flip_2';
			} else {
				// Happened on 1st flip: player keeps their turn from flip_1
				state.selectedTileIndices = [];
				state.turnPhase = 'flip_1';
			}
			pushEvent(
				state,
				'mulligan_used',
				`${player.name} used a Mulligan to disarm ${pending.title}!`,
				now,
				'🍀',
				[pending.landmineIndex]
			);
			return { state, secretBoard };
		}

		// Reason === 'mismatch': hide mismatched tiles and retry turn
		for (const idx of pending.tileIndices) {
			hideTile(state, idx);
		}
		state.selectedTileIndices = [];
		state.turnPhase = 'flip_1';
		pushEvent(
			state,
			'mulligan_used',
			`${player.name} used a Mulligan to retry their mismatch!`,
			now,
			'🍀'
		);
		return { state, secretBoard };
	}

	// Decision === 'accept' (save Mulligan)
	if (pending.reason === 'landmine' && pending.landmineIndex !== null) {
		const mineSecret = secretBoard[pending.landmineIndex];
		if (pending.priorFlipIndex !== null) {
			hideTile(state, pending.priorFlipIndex);
		}
		executeLandmine(state, secretBoard, mineSecret, playerId, pending.priorFlipIndex, now, rng);
		advanceTurn(state, now);
		return { state, secretBoard };
	}

	// Accept mismatch: hide tiles and end turn
	for (const idx of pending.tileIndices) {
		hideTile(state, idx);
	}
	pushEvent(state, 'mismatch', `${player.name} saved their Mulligan — turn ends.`, now, '🔄');
	advanceTurn(state, now);
	return { state, secretBoard };
}

/**
 * Player uses an active or reactive Power-Up from their Stocking:
 * - `extra_turn`: playable by active player during `'playing'`
 * - `steal_prize`: playable by active player during `'playing'` against an opponent with 1+ badges
 * - `block_start_over`: playable by ANY eligible player (1+ badges) during open `'block_window'`
 * @param {GameState} currentState
 * @param {string} playerId
 * @param {PowerUpType} powerUpType
 * @param {{ targetPlayerId?: string | null, now?: number }} [opts]
 * @returns {GameState}
 */
export function usePowerUp(currentState, playerId, powerUpType, opts = {}) {
	const now = opts.now ?? Date.now();
	const state = structuredClone(currentState);
	const player = state.players[playerId];
	if (!player) throw new Error('Player not found');

	const cardIdx = player.stocking.indexOf(powerUpType);
	if (cardIdx === -1) {
		throw new Error(`You do not hold "${powerUpType}"`);
	}

	if (powerUpType === 'block_start_over') {
		if (state.status !== 'block_window' || !state.blockWindow || state.blockWindow.status !== 'open') {
			throw new Error('No Start Over block window is currently open');
		}
		if (now > state.blockWindow.endsAt) {
			throw new Error('The 10-second BLOCK IT! window has already expired');
		}
		if (player.prizeBadges < 1) {
			throw new Error('You must have at least 1 Prize Badge to block Start Over');
		}

		// Consume card & cancel Start Over!
		player.stocking.splice(cardIdx, 1);
		for (const idx of state.blockWindow.tileIndices) {
			removeTile(state, idx);
		}
		state.startOverActive = false;
		state.blockWindow.status = 'blocked';
		state.blockWindow.blockedByPlayerId = playerId;
		state.status = 'playing';
		state.updatedAt = now;
		pushEvent(
			state,
			'start_over_blocked',
			`${player.name} slammed BLOCK IT! Start Over is cancelled and removed!`,
			now,
			'🛡️',
			undefined,
			{ actorPlayerId: playerId, boardWide: true }
		);
		advanceTurn(state, now);
		return state;
	}

	if (state.status !== 'playing') {
		throw new Error('You can only play this Power-Up during normal play');
	}
	if (state.activePlayerId !== playerId) {
		throw new Error('You can only play this Power-Up on your turn');
	}
	if (state.turnPhase === 'mismatch_reveal') {
		throw new Error('Wait for the mismatch to clear first');
	}

	if (powerUpType === 'extra_turn') {
		player.stocking.splice(cardIdx, 1);
		player.extraTurnsQueued += 1;
		state.updatedAt = now;
		pushEvent(
			state,
			'powerup_extra_turn',
			`${player.name} activated Extra Turn! They'll go again right after this turn.`,
			now,
			'⚡'
		);
		return state;
	}

	if (powerUpType === 'steal_prize') {
		const targetId = opts.targetPlayerId;
		if (!targetId || targetId === playerId || !state.players[targetId]) {
			throw new Error('Select another player to steal from');
		}
		const target = state.players[targetId];
		if (target.prizeBadges < 1) {
			throw new Error(`${target.name} has no Prize Badges to steal`);
		}
		player.stocking.splice(cardIdx, 1);
		const stolen = transferOnePrize(target, player);
		const stolenLabel = stolen ? `${stolen.icon} ${stolen.label}` : '1 Prize Badge';
		state.updatedAt = now;
		pushEvent(
			state,
			'powerup_steal',
			`${player.name} stole ${stolenLabel} from ${target.name}!`,
			now,
			'🦝',
			undefined,
			{ actorPlayerId: playerId, targetPlayerId: targetId }
		);
		return state;
	}

	throw new Error('Mulligan can only be used reactively on a Landmine or Mismatch');
}

/**
 * Resolves an expired 10-second Start Over block window.
 * If unblocked at/after `endsAt`, triggers the full hard reset:
 * - All 36 non-reset tiles restored face-down & reshuffled
 * - All players' Prize Badges reset to 0
 * - Start Over pair (2 tiles) permanently removed (`startOverActive = false`)
 * @param {GameState} currentState
 * @param {SecretTile[]} currentSecretBoard
 * @param {number} [now]
 * @param {() => number} [rng]
 * @returns {{ state: GameState, secretBoard: SecretTile[] }}
 */
export function resolveBlockWindow(
	currentState,
	currentSecretBoard,
	now = Date.now(),
	rng = Math.random
) {
	if (
		currentState.status !== 'block_window' ||
		!currentState.blockWindow ||
		currentState.blockWindow.status !== 'open'
	) {
		throw new Error('No open block window to resolve');
	}
	if (now < currentState.blockWindow.endsAt) {
		throw new Error('Block window has not expired yet');
	}

	const { state, secretBoard } = clonePair(currentState, currentSecretBoard);
	const pack = getThemePack(state.themePackId);
	const bw = state.blockWindow;
	if (!bw) throw new Error('No open block window to resolve');
	const startOverIndices = new Set(bw.tileIndices);

	// Collect all 36 non-reset secret tiles, shuffle them, and place them back into the 36 non-reset slots
	const nonResetTiles = secretBoard.filter((t) => t.kind !== 'start_over');
	const reshuffled = shuffle(nonResetTiles, rng);

	let cursor = 0;
	for (let i = 0; i < state.tiles.length; i++) {
		if (startOverIndices.has(i)) {
			// Permanently remove the 2 Start Over tiles
			removeTile(state, i);
		} else {
			secretBoard[i] = { ...reshuffled[cursor++], index: i };
			hideTile(state, i);
		}
	}

	// Reset all Prize Badges & won prize cards to 0
	for (const p of Object.values(state.players)) {
		p.prizeBadges = 0;
		p.prizes = [];
	}

	state.remainingPrizePairs = PRIZE_PAIR_COUNT;
	state.startOverActive = false;
	state.resetCount += 1;
	bw.status = 'expired';
	state.status = 'playing';
	state.updatedAt = now;

	pushEvent(
		state,
		'hard_reset',
		`${pack.ui.blockWindowTitle} Unblocked! All 36 tiles reshuffled, Prize Badges reset to 0, and Start Over is permanently removed!`,
		now,
		pack.startOver.icon,
		undefined,
		{ boardWide: true }
	);

	advanceTurn(state, now);
	return { state, secretBoard };
}

/**
 * Host emergency action to skip the current player's turn (e.g., player walked away / phone died).
 * @param {GameState} currentState
 * @param {number} [now]
 * @returns {GameState}
 */
export function hostSkipTurn(currentState, now = Date.now()) {
	if (currentState.status === 'lobby' || currentState.status === 'finished') {
		throw new Error('Game is not active');
	}
	if (currentState.status === 'block_window') {
		throw new Error('Wait for the BLOCK IT! window to resolve');
	}
	const state = structuredClone(currentState);
	const skippedName = state.activePlayerId ? state.players[state.activePlayerId]?.name : 'Player';

	for (const idx of state.selectedTileIndices) {
		if (state.tiles[idx]?.state === 'flipped') {
			hideTile(state, idx);
		}
	}
	if (state.pendingChallenge) {
		hideTile(state, state.pendingChallenge.tileIndex);
		if (state.pendingChallenge.priorFlipIndex !== null) {
			hideTile(state, state.pendingChallenge.priorFlipIndex);
		}
		state.pendingChallenge = null;
	}
	if (state.pendingMulligan) {
		for (const idx of state.pendingMulligan.tileIndices) {
			hideTile(state, idx);
		}
		state.pendingMulligan = null;
	}
	if (state.status !== 'block_window') {
		state.status = 'playing';
	}
	state.updatedAt = now;
	pushEvent(state, 'host_skip', `Host skipped ${skippedName}'s turn.`, now, '⏭️');
	advanceTurn(state, now);
	return state;
}
