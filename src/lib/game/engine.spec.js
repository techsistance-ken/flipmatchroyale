import { describe, expect, it } from 'vitest';
import {
	BLOCK_WINDOW_MS,
	PRIZE_PAIR_COUNT,
	TOTAL_TILES,
	addPlayerToLobby,
	clearMismatch,
	createInitialGameState,
	flipTile,
	getEligiblePowerUpPool,
	isEligibleToBlockStartOver,
	resolveBlockWindow,
	resolveChallenge,
	resolveMulligan,
	startGame,
	usePowerUp
} from './engine.js';

/** Deterministic seeded PRNG for repeatable tests. */
function makeRng(seed = 42) {
	let s = seed >>> 0;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 0x100000000;
	};
}

/** Helper to start a 3-player game with deterministic order. */
function setupThreePlayerGame() {
	let state = createInitialGameState('XMAS', 'holiday-2026', 1000);
	state = addPlayerToLobby(state, 'p1', 'Alice', 1001);
	state = addPlayerToLobby(state, 'p2', 'Bob', 1002);
	state = addPlayerToLobby(state, 'p3', 'Cara', 1003);
	const started = startGame(state, 2000, makeRng(7));
	return started;
}

describe('Flip Match Royale 38-tile Engine', () => {
	it('creates exactly 38 tiles: 24 prize, 6 challenge, 6 landmine, 2 start_over and leaks nothing publicly', () => {
		const { state, secretBoard } = setupThreePlayerGame();
		expect(secretBoard).toHaveLength(TOTAL_TILES);
		expect(state.tiles).toHaveLength(TOTAL_TILES);

		const counts = secretBoard.reduce(
			(acc, t) => {
				acc[t.kind] = (acc[t.kind] ?? 0) + 1;
				return acc;
			},
			/** @type {Record<string, number>} */ ({})
		);
		expect(counts.prize).toBe(24);
		expect(counts.challenge).toBe(6);
		expect(counts.landmine).toBe(6);
		expect(counts.start_over).toBe(2);

		// Public tiles must not expose kind or payload while hidden
		for (const pub of state.tiles) {
			expect(pub.state).toBe('hidden');
			expect(pub.kind).toBeNull();
			expect(pub.payload).toBeNull();
		}
	});

	it('awards +1 Prize Badge on matching a Prize Pair and advances turn', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const active = /** @type {string} */ (state.activePlayerId);
		const pairTiles = secretBoard.filter((t) => t.kind === 'prize' && t.pairId === 'prize-01');
		expect(pairTiles).toHaveLength(2);

		({ state, secretBoard } = flipTile(state, secretBoard, active, pairTiles[0].index, 3000));
		expect(state.turnPhase).toBe('flip_2');
		expect(state.tiles[pairTiles[0].index].state).toBe('flipped');

		({ state, secretBoard } = flipTile(state, secretBoard, active, pairTiles[1].index, 3100));
		expect(state.tiles[pairTiles[0].index].state).toBe('matched');
		expect(state.tiles[pairTiles[1].index].state).toBe('matched');
		expect(state.players[active].prizeBadges).toBe(1);
		expect(state.players[active].prizes).toHaveLength(1);
		expect(state.players[active].prizes?.[0].id).toBe('prize-01');
		expect(state.remainingPrizePairs).toBe(PRIZE_PAIR_COUNT - 1);
		expect(state.activePlayerId).not.toBe(active);
	});

	it('shows mismatch briefly then clears and advances turn', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const active = /** @type {string} */ (state.activePlayerId);
		const p1 = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.pairId === 'prize-01')
		);
		const p2 = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.pairId === 'prize-02')
		);

		({ state, secretBoard } = flipTile(state, secretBoard, active, p1.index, 3000));
		({ state, secretBoard } = flipTile(state, secretBoard, active, p2.index, 3100));
		expect(state.turnPhase).toBe('mismatch_reveal');
		expect(state.tiles[p1.index].state).toBe('flipped');
		expect(state.tiles[p2.index].state).toBe('flipped');

		state = clearMismatch(state, 5000);
		expect(state.tiles[p1.index].state).toBe('hidden');
		expect(state.tiles[p2.index].state).toBe('hidden');
		expect(state.tiles[p1.index].payload).toBeNull();
		expect(state.activePlayerId).not.toBe(active);
	});

	it('Challenge Success awards a random Power-Up and keeps turn; Fail ends turn', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const active = /** @type {string} */ (state.activePlayerId);
		const challenges = secretBoard.filter((t) => t.kind === 'challenge');

		// Success path
		({ state, secretBoard } = flipTile(state, secretBoard, active, challenges[0].index, 3000));
		expect(state.status).toBe('challenge_pending');
		expect(state.pendingChallenge?.tileIndex).toBe(challenges[0].index);

		state = resolveChallenge(state, 'success', 3500, () => 0); // picks first in pool ('extra_turn')
		expect(state.status).toBe('playing');
		expect(state.players[active].stocking).toEqual(['extra_turn']);
		expect(state.activePlayerId).toBe(active);
		expect(state.tiles[challenges[0].index].state).toBe('removed');
		expect(state.tiles[challenges[0].index].payload?.label).toBeTruthy();

		// Fail path
		({ state, secretBoard } = flipTile(state, secretBoard, active, challenges[1].index, 4000));
		expect(state.status).toBe('challenge_pending');
		state = resolveChallenge(state, 'fail', 4500);
		expect(state.status).toBe('playing');
		expect(state.activePlayerId).not.toBe(active);
	});

	it('only includes block_start_over in Power-Up drop pool while Start Over is active', () => {
		const { state } = setupThreePlayerGame();
		expect(getEligiblePowerUpPool(state)).toContain('block_start_over');

		state.startOverActive = false;
		expect(getEligiblePowerUpPool(state)).not.toContain('block_start_over');
		expect(getEligiblePowerUpPool(state)).toEqual(['extra_turn', 'steal_prize', 'mulligan']);
	});

	it('Mulligan negates 1st-flip and 2nd-flip Landmines AND retries mismatches', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const active = /** @type {string} */ (state.activePlayerId);
		state.players[active].stocking.push('mulligan', 'mulligan', 'mulligan');

		const mines = secretBoard.filter((t) => t.kind === 'landmine');
		const p1 = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.pairId === 'prize-01')
		);
		const p2 = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.pairId === 'prize-02')
		);

		// 1st-flip landmine negated
		({ state, secretBoard } = flipTile(state, secretBoard, active, mines[0].index, 3000));
		expect(state.status).toBe('mulligan_pending');
		expect(state.pendingMulligan?.reason).toBe('landmine');
		({ state, secretBoard } = resolveMulligan(state, secretBoard, active, 'use', 3100));
		expect(state.status).toBe('playing');
		expect(state.activePlayerId).toBe(active);
		expect(state.turnPhase).toBe('flip_1');
		expect(state.tiles[mines[0].index].state).toBe('removed');

		// 2nd-flip landmine negated (1st flip stays revealed!)
		({ state, secretBoard } = flipTile(state, secretBoard, active, p1.index, 3200));
		({ state, secretBoard } = flipTile(state, secretBoard, active, mines[1].index, 3300));
		expect(state.status).toBe('mulligan_pending');
		({ state, secretBoard } = resolveMulligan(state, secretBoard, active, 'use', 3400));
		expect(state.turnPhase).toBe('flip_2');
		expect(state.selectedTileIndices).toEqual([p1.index]);
		expect(state.tiles[p1.index].state).toBe('flipped');
		expect(state.tiles[mines[1].index].state).toBe('removed');

		// Mismatch retried via Mulligan
		({ state, secretBoard } = flipTile(state, secretBoard, active, p2.index, 3500));
		expect(state.status).toBe('mulligan_pending');
		expect(state.pendingMulligan?.reason).toBe('mismatch');
		({ state, secretBoard } = resolveMulligan(state, secretBoard, active, 'use', 3600));
		expect(state.status).toBe('playing');
		expect(state.activePlayerId).toBe(active);
		expect(state.turnPhase).toBe('flip_1');
		expect(state.tiles[p1.index].state).toBe('hidden');
		expect(state.tiles[p2.index].state).toBe('hidden');
		expect(state.players[active].stocking).toHaveLength(0);
	});

	it('executes Landmine effects: Pass Prize Right, Trade with Leader, Shuffle 4 Unflipped, Lose Next Turn', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const [firstId, secondId, thirdId] = state.turnOrder;
		state.players[firstId].prizeBadges = 2;
		state.players[secondId].prizeBadges = 1;
		state.players[thirdId].prizeBadges = 5;

		// PASS_PRIZE_RIGHT
		const passMine = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.kind === 'landmine' && t.effect === 'PASS_PRIZE_RIGHT')
		);
		({ state, secretBoard } = flipTile(state, secretBoard, firstId, passMine.index, 3000));
		expect(state.players[firstId].prizeBadges).toBe(1);
		expect(state.players[secondId].prizeBadges).toBe(2);
		expect(state.activePlayerId).toBe(secondId);

		// TRADE_WITH_LEADER (secondId has 2, thirdId leads with 5)
		const tradeMine = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.kind === 'landmine' && t.effect === 'TRADE_WITH_LEADER')
		);
		({ state, secretBoard } = flipTile(state, secretBoard, secondId, tradeMine.index, 3100));
		expect(state.players[secondId].prizeBadges).toBe(5);
		expect(state.players[thirdId].prizeBadges).toBe(2);
		expect(state.activePlayerId).toBe(thirdId);

		// SHUFFLE_4_UNFLIPPED
		const beforeOrder = secretBoard.map((t) => t.id).join(',');
		const shuffleMine = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.kind === 'landmine' && t.effect === 'SHUFFLE_4_UNFLIPPED')
		);
		({ state, secretBoard } = flipTile(state, secretBoard, thirdId, shuffleMine.index, 3200, makeRng(99)));
		const afterOrder = secretBoard.map((t) => t.id).join(',');
		expect(afterOrder).not.toBe(beforeOrder);
		expect(state.activePlayerId).toBe(firstId);

		// LOSE_NEXT_TURN
		const loseMine = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.kind === 'landmine' && t.effect === 'LOSE_NEXT_TURN')
		);
		({ state, secretBoard } = flipTile(state, secretBoard, firstId, loseMine.index, 3300));
		expect(state.players[firstId].skipNextTurn).toBe(true);
		expect(state.activePlayerId).toBe(secondId);
	});

	it('swaps non-actionable prize Landmines with an undiscovered Prize tile so that spot becomes safe', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const [firstId, secondId] = state.turnOrder;
		// Everyone starts with 0 badges -> PASS_PRIZE_RIGHT and TRADE_WITH_LEADER are not actionable!

		const passMine = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.kind === 'landmine' && t.effect === 'PASS_PRIZE_RIGHT')
		);
		const origIdx = passMine.index;
		({ state, secretBoard } = flipTile(state, secretBoard, firstId, origIdx, 3000, makeRng(11)));

		// Original spot is hidden again and NOW holds a guaranteed Prize card!
		expect(state.tiles[origIdx].state).toBe('hidden');
		expect(state.tiles[origIdx].payload).toBeNull();
		expect(secretBoard[origIdx].kind).toBe('prize');
		// The landmine moved elsewhere and is still alive on the board!
		const relocatedMine = secretBoard.find((t) => t.id === passMine.id);
		expect(relocatedMine).toBeTruthy();
		expect(relocatedMine?.index).not.toBe(origIdx);
		expect(state.eventLog[0].cardTitle).toBe(passMine.label);
		expect(state.eventLog[0].message).toContain(`Tile #${origIdx + 1}`);
		expect(state.activePlayerId).toBe(secondId);

		// Same for TRADE_WITH_LEADER when nobody has prizes yet
		const tradeMine = /** @type {import('./types.js').SecretTile} */ (
			secretBoard.find((t) => t.kind === 'landmine' && t.effect === 'TRADE_WITH_LEADER')
		);
		const tradeOrigIdx = tradeMine.index;
		({ state, secretBoard } = flipTile(state, secretBoard, secondId, tradeOrigIdx, 3100, makeRng(12)));
		expect(state.tiles[tradeOrigIdx].state).toBe('hidden');
		expect(secretBoard[tradeOrigIdx].kind).toBe('prize');
		expect(secretBoard.find((t) => t.id === tradeMine.id)?.index).not.toBe(tradeOrigIdx);
	});

	it('Start Over (> 3 prize pairs remaining): opens 10s BLOCK IT! window and executes full hard reset if unblocked', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const active = /** @type {string} */ (state.activePlayerId);
		const [p1Id, p2Id, p3Id] = state.turnOrder;
		state.players[p1Id].prizeBadges = 3;
		state.players[p2Id].prizeBadges = 2;
		state.players[p3Id].prizeBadges = 1;
		// Match one prize pair first to prove hard reset restores matched tiles too
		const prize1 = secretBoard.filter((t) => t.pairId === 'prize-01');
		state.tiles[prize1[0].index].state = 'matched';
		state.tiles[prize1[1].index].state = 'matched';
		state.remainingPrizePairs = 11;

		const startOverTiles = secretBoard.filter((t) => t.kind === 'start_over');
		({ state, secretBoard } = flipTile(state, secretBoard, active, startOverTiles[0].index, 10_000));
		({ state, secretBoard } = flipTile(state, secretBoard, active, startOverTiles[1].index, 10_500));

		expect(state.status).toBe('block_window');
		expect(state.blockWindow?.endsAt).toBe(10_500 + BLOCK_WINDOW_MS);

		// Cannot resolve early
		expect(() => resolveBlockWindow(state, secretBoard, 15_000)).toThrow();

		// Resolve after 10s expires -> full hard reset!
		({ state, secretBoard } = resolveBlockWindow(state, secretBoard, 20_500, makeRng(123)));
		expect(state.status).toBe('playing');
		expect(state.resetCount).toBe(1);
		expect(state.startOverActive).toBe(false);
		expect(state.remainingPrizePairs).toBe(12);
		expect(state.players[p1Id].prizeBadges).toBe(0);
		expect(state.players[p2Id].prizeBadges).toBe(0);
		expect(state.players[p3Id].prizeBadges).toBe(0);

		const removedCount = state.tiles.filter((t) => t.state === 'removed').length;
		const hiddenCount = state.tiles.filter((t) => t.state === 'hidden').length;
		expect(removedCount).toBe(2);
		expect(hiddenCount).toBe(36);
	});

	it('Start Over (> 3 prize pairs remaining): can be blocked ONLY by player with block_start_over AND 1+ Prize Badges', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const [p1Id, p2Id, p3Id] = state.turnOrder;
		state.players[p1Id].prizeBadges = 2;
		state.players[p2Id].prizeBadges = 0;
		state.players[p2Id].stocking.push('block_start_over'); // 0 badges -> NOT eligible!
		state.players[p3Id].prizeBadges = 1;
		state.players[p3Id].stocking.push('block_start_over'); // 1 badge -> ELIGIBLE!

		expect(isEligibleToBlockStartOver(state.players[p2Id])).toBe(false);
		expect(isEligibleToBlockStartOver(state.players[p3Id])).toBe(true);

		const startOverTiles = secretBoard.filter((t) => t.kind === 'start_over');
		({ state, secretBoard } = flipTile(state, secretBoard, p1Id, startOverTiles[0].index, 10_000));
		({ state, secretBoard } = flipTile(state, secretBoard, p1Id, startOverTiles[1].index, 10_200));

		// p2 has 0 badges -> rejected
		expect(() => usePowerUp(state, p2Id, 'block_start_over', { now: 12_000 })).toThrow();

		// p3 blocks within 10s -> cancelled, prizes preserved, Start Over removed!
		state = usePowerUp(state, p3Id, 'block_start_over', { now: 12_000 });
		expect(state.status).toBe('playing');
		expect(state.startOverActive).toBe(false);
		expect(state.players[p1Id].prizeBadges).toBe(2);
		expect(state.players[p3Id].prizeBadges).toBe(1);
		expect(state.players[p3Id].stocking).not.toContain('block_start_over');
		expect(state.tiles[startOverTiles[0].index].state).toBe('removed');
		expect(state.tiles[startOverTiles[1].index].state).toBe('removed');
	});

	it('Start Over (<= 3 prize pairs remaining): converts into Mystery Prize (+1 bonus Prize Badge)', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const active = /** @type {string} */ (state.activePlayerId);
		state.remainingPrizePairs = 3;

		const startOverTiles = secretBoard.filter((t) => t.kind === 'start_over');
		({ state, secretBoard } = flipTile(state, secretBoard, active, startOverTiles[0].index, 10_000));
		({ state, secretBoard } = flipTile(state, secretBoard, active, startOverTiles[1].index, 10_200));

		expect(state.status).toBe('playing');
		expect(state.blockWindow).toBeNull();
		expect(state.startOverActive).toBe(false);
		expect(state.players[active].prizeBadges).toBe(1);
		expect(state.tiles[startOverTiles[0].index].state).toBe('matched');
		expect(state.tiles[startOverTiles[0].index].payload?.mysteryPrize).toBe(true);
	});

	it('supports Extra Turn and Steal a Prize Power-Ups', () => {
		let { state, secretBoard } = setupThreePlayerGame();
		const [p1Id, p2Id] = state.turnOrder;
		state.players[p1Id].stocking.push('extra_turn', 'steal_prize');
		state.players[p2Id].prizeBadges = 2;

		// Steal a prize
		state = usePowerUp(state, p1Id, 'steal_prize', { targetPlayerId: p2Id, now: 3000 });
		expect(state.players[p1Id].prizeBadges).toBe(1);
		expect(state.players[p2Id].prizeBadges).toBe(1);

		// Extra Turn: match a pair and keep turn!
		state = usePowerUp(state, p1Id, 'extra_turn', { now: 3100 });
		const prize1 = secretBoard.filter((t) => t.pairId === 'prize-01');
		({ state, secretBoard } = flipTile(state, secretBoard, p1Id, prize1[0].index, 3200));
		({ state, secretBoard } = flipTile(state, secretBoard, p1Id, prize1[1].index, 3300));
		expect(state.activePlayerId).toBe(p1Id);
		expect(state.players[p1Id].prizeBadges).toBe(2);
	});
});
