<script>
	import { page } from '$app/state';
	import { getThemePack } from '$lib/themes/index.js';
	import { isEligibleToBlockStartOver } from '$lib/game/engine.js';
	import {
		apiClearMismatch,
		apiFlipTile,
		apiHostAction,
		apiResolveBlockWindow,
		apiResolveChallenge,
		apiResolveMulligan,
		apiStartGame,
		loadHostSession,
		notifyStateApplied,
		requestGameRefresh,
		subscribeToGame
	} from '$lib/client/gameApi.js';
	import DebugHud from '$lib/components/DebugHud.svelte';
	import HowToPlayModal from '$lib/components/HowToPlayModal.svelte';
	import QrCode from '$lib/components/QrCode.svelte';
	import TileBoard from '$lib/components/TileBoard.svelte';

	/** @typedef {import('$lib/game/types.js').GameState} GameState */

	let code = $derived((page.params.code ?? '').toUpperCase());
	let game = $state(/** @type {GameState | null} */ (null));
	let loading = $state(true);
	let notFound = $state(false);
	let hostToken = $state(/** @type {string | null} */ (null));
	let actionBusy = $state(false);
	let errorBanner = $state('');
	let nowMs = $state(Date.now());
	let joinUrl = $state('');
	let fx3d = $state(true);
	let boardShake = $state(false);
	let lastLandmineEventId = $state('');
	let hostAlert = $state(
		/** @type {{ id: string, type: string, icon: string, title: string, cardTitle?: string, cardRule?: string, message: string, extraNote?: string } | null} */ (
			null
		)
	);
	let lastHostAlertId = $state('');
	let seenInitialHostSnapshot = $state(false);
	let howToPlayOpen = $state(false);
	let manualDebugOpen = $state(false);
	let debugDismissed = $state(false);
	let debugOpen = $derived(
		manualDebugOpen || (!debugDismissed && page.url.searchParams.get('debug') === '1')
	);
	let headerTapCount = 0;
	let headerTapResetAt = 0;
	/** @type {ReturnType<typeof setTimeout> | null} */
	let hostAlertTimer = null;

	function handleSecretDebugTap() {
		const now = Date.now();
		if (now > headerTapResetAt) {
			headerTapCount = 0;
		}
		headerTapCount += 1;
		headerTapResetAt = now + 2500;
		if (headerTapCount >= 5) {
			headerTapCount = 0;
			if (debugOpen) {
				manualDebugOpen = false;
				debugDismissed = true;
			} else {
				manualDebugOpen = true;
				debugDismissed = false;
			}
		}
	}

	let pack = $derived(getThemePack(game?.themePackId ?? 'holiday-2026'));

	let orderedPlayers = $derived(
		game
			? game.turnOrder.map((id) => /** @type {GameState} */ (game).players[id]).filter(Boolean)
			: []
	);

	let leaderboard = $derived(
		[...orderedPlayers].sort((a, b) => b.prizeBadges - a.prizeBadges || a.seatIndex - b.seatIndex)
	);

	let activePlayer = $derived(
		game && game.activePlayerId ? game.players[game.activePlayerId] ?? null : null
	);

	let eligibleBlockers = $derived(
		orderedPlayers.filter((p) => isEligibleToBlockStartOver(p))
	);

	let blockMsLeft = $derived(
		game?.blockWindow?.status === 'open'
			? Math.max(0, game.blockWindow.endsAt - nowMs)
			: 0
	);

	let blockPct = $derived(Math.min(100, (blockMsLeft / 10_000) * 100));

	let latestShuffledTiles = $derived.by(() => {
		const log = game?.eventLog ?? [];
		const topAt = log[0]?.at;
		if (!topAt) return [];
		const landmineEvt = log.find((e) => e.at === topAt && e.type === 'landmine' && e.affectedTiles);
		return landmineEvt?.affectedTiles ?? [];
	});

	/**
	 * Monotonically applies a newer GameState from POST responses or Firestore/HTTP sync.
	 * Uses strict `>` so a duplicate snapshot after a POST doesn't re-render or reset timers.
	 * @param {GameState | null | undefined} next
	 * @param {boolean} [fromPost]
	 */
	function applyState(next, fromPost = false) {
		if (!next) return;
		if (fromPost && typeof next.updatedAt === 'number') {
			notifyStateApplied(code, next.updatedAt);
		}
		if (!game || next.updatedAt > game.updatedAt) {
			game = next;
			loading = false;
			notFound = false;
		}
	}

	// Clean up host alert dismiss timer only on unmount
	$effect(() => {
		return () => {
			if (hostAlertTimer) clearTimeout(hostAlertTimer);
		};
	});

	// Load host session, 3D FX preference & construct join URL on browser
	$effect(() => {
		const roomCode = code;
		if (!roomCode) return;
		hostToken = loadHostSession(roomCode);
		if (typeof window !== 'undefined') {
			joinUrl = `${window.location.origin}/play/${roomCode}`;
			const savedFx = localStorage.getItem('fmr_fx3d');
			if (savedFx !== null) {
				fx3d = savedFx === 'true';
			} else {
				fx3d = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			}
		}
		loading = true;
		notFound = false;

		const unsub = subscribeToGame(
			roomCode,
			(state) => {
				loading = false;
				if (!state) {
					game = null;
					notFound = true;
				} else {
					applyState(state);
				}
			},
			(err) => {
				loading = false;
				errorBanner = err.message;
			}
		);
		return () => unsub();
	});

	// Auto-clear mismatched tiles after a 2.2s viewing pause, retrying on transient failure
	// so a single network hiccup can never lock the room in `mismatch_reveal`.
	$effect(() => {
		if (!game || !hostToken) return;
		if (game.status !== 'playing' || game.turnPhase !== 'mismatch_reveal') return;
		const token = hostToken;
		const roomCode = code;
		let cancelled = false;
		/** @type {ReturnType<typeof setTimeout> | null} */
		let timer = null;

		const attemptClear = () => {
			if (cancelled) return;
			apiClearMismatch(roomCode, { hostToken: token })
				.then((res) => applyState(res?.state, true))
				.catch(() => {
					if (!cancelled) {
						timer = setTimeout(attemptClear, 2500);
					}
				});
		};

		timer = setTimeout(attemptClear, 2200);
		return () => {
			cancelled = true;
			if (timer) clearTimeout(timer);
		};
	});

	// Smooth 10-second countdown ticker + automatic server resolution on expiry
	$effect(() => {
		if (!game || game.status !== 'block_window' || game.blockWindow?.status !== 'open') return;
		const endsAt = game.blockWindow.endsAt;
		const token = hostToken;
		const roomCode = code;
		let resolveInFlight = false;
		let nextResolveAt = endsAt;

		const interval = setInterval(() => {
			nowMs = Date.now();
			if (nowMs >= nextResolveAt && !resolveInFlight && token) {
				resolveInFlight = true;
				apiResolveBlockWindow(roomCode, { hostToken: token })
					.then((res) => applyState(res?.state, true))
					.catch(() => {
						nextResolveAt = Date.now() + 1500;
					})
					.finally(() => {
						resolveInFlight = false;
					});
			}
		}, 100);

		return () => clearInterval(interval);
	});

	// Pop a big TV banner on dramatic events (scanning ALL new events so Landmine + Extra Turn never shadow each other)
	$effect(() => {
		const log = game?.eventLog ?? [];
		if (!game) return;
		const top = log[0];
		if (!seenInitialHostSnapshot) {
			seenInitialHostSnapshot = true;
			lastHostAlertId = top?.id ?? '';
			return;
		}
		if (!top || top.id === lastHostAlertId) return;

		/** @type {typeof log} */
		const newEvents = [];
		for (const evt of log) {
			if (evt.id === lastHostAlertId) break;
			newEvents.push(evt);
		}
		lastHostAlertId = top.id;

		// Trigger board shake if any new event in this batch was a landmine
		const newLandmine = newEvents.find((e) => e.type === 'landmine');
		if (fx3d && newLandmine && newLandmine.id !== lastLandmineEventId) {
			lastLandmineEventId = newLandmine.id;
			boardShake = true;
			setTimeout(() => {
				boardShake = false;
			}, 500);
		}

		const priority = [
			'hard_reset',
			'start_over_blocked',
			'landmine',
			'mystery_prize',
			'challenge_success',
			'mulligan_used',
			'powerup_steal',
			'turn_skipped',
			'extra_turn_used'
		];
		const primary = priority
			.map((t) => newEvents.find((e) => e.type === t))
			.find(Boolean);
		if (!primary) return;

		const secondary = newEvents.find(
			(e) => e.id !== primary.id && (e.type === 'extra_turn_used' || e.type === 'turn_skipped')
		);

		const titles = /** @type {Record<string, string>} */ ({
			landmine: 'LANDMINE TRIGGERED!',
			challenge_success: 'POWER-UP AWARDED!',
			mystery_prize: 'MYSTERY PRIZE!',
			start_over_blocked: 'START OVER BLOCKED!',
			hard_reset: 'BOARD HARD RESET!',
			mulligan_used: 'MULLIGAN USED!',
			powerup_steal: 'PRIZE STOLEN!',
			turn_skipped: 'TURN SKIPPED!',
			extra_turn_used: 'EXTRA TURN!'
		});

		const bannerId = primary.id;
		hostAlert = {
			id: bannerId,
			type: primary.type,
			icon: primary.icon ?? '✨',
			title: titles[primary.type] ?? 'CHAOS ALERT!',
			cardTitle: primary.cardTitle,
			cardRule: primary.cardRule,
			message: primary.message,
			extraNote: secondary ? `${secondary.icon ?? ''} ${secondary.message}`.trim() : undefined
		};
		if (hostAlertTimer) clearTimeout(hostAlertTimer);
		hostAlertTimer = setTimeout(() => {
			if (hostAlert?.id === bannerId) hostAlert = null;
		}, 5800);
	});

	function toggleFx3d() {
		fx3d = !fx3d;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem('fmr_fx3d', String(fx3d));
		}
	}

	/**
	 * @param {() => Promise<any>} fn
	 */
	async function runHost(fn) {
		if (actionBusy) return;
		actionBusy = true;
		errorBanner = '';
		try {
			const res = await fn();
			if (res && typeof res === 'object' && 'state' in res) {
				applyState(res.state, true);
			}
		} catch (err) {
			errorBanner = err instanceof Error ? err.message : 'Action failed';
			requestGameRefresh(code, 'host_post_error');
		} finally {
			actionBusy = false;
		}
	}

	/** @param {number} index */
	function handleHostFlip(index) {
		if (!hostToken) return;
		const token = hostToken;
		runHost(() => apiFlipTile(code, index, { hostToken: token }));
	}
</script>

<svelte:head>
	<title>Host TV ({code}) — Flip Match Royale</title>
</svelte:head>

<div
	class="min-h-screen px-3 py-2.5 text-white sm:px-4 md:h-screen md:overflow-hidden"
	style="background: radial-gradient(circle at top, {pack.ui.themeTokens.bgVia}, {pack.ui.themeTokens.bgFrom} 55%, {pack.ui.themeTokens.bgTo});"
>
	{#if loading}
		<div class="flex min-h-[80vh] items-center justify-center text-xl font-bold text-amber-200">
			Connecting to Room {code}…
		</div>
	{:else if notFound || !game}
		<div class="mx-auto mt-20 max-w-md rounded-3xl border border-rose-500/40 bg-slate-950/80 p-8 text-center">
			<h1 class="text-2xl font-black">Room "{code}" Not Found</h1>
			<p class="mt-2 text-sm text-white/70">Double-check the room code or start a fresh game.</p>
			<a
				href="/"
				class="mt-6 inline-block rounded-xl bg-amber-500 px-5 py-3 font-bold text-slate-950"
			>
				Back to Home
			</a>
		</div>
	{:else if game.status === 'lobby'}
		<!-- LOBBY VIEW (fits cleanly on 960x540 Fire TV Silk through 4K) -->
		<div class="mx-auto flex h-full max-w-6xl flex-col py-1 xl:py-4">
			<header class="mb-3 flex flex-wrap items-center justify-between gap-3 xl:mb-6">
				<div>
					<div class="text-[11px] font-bold tracking-widest text-amber-300 uppercase xl:text-xs">
						{pack.ui.prizeBadgeIcon} {pack.name} · Host Display
					</div>
					<h1 class="text-2xl font-black xl:text-5xl">Flip Match Royale</h1>
				</div>
				<div class="flex items-center gap-2.5 xl:gap-3">
					<button
						type="button"
						onclick={() => (howToPlayOpen = true)}
						class="cursor-pointer rounded-2xl border border-amber-400/45 bg-amber-400/15 px-3.5 py-2 text-xs font-extrabold text-amber-200 transition hover:bg-amber-400/25 xl:px-5 xl:py-3 xl:text-sm"
					>
						📖 How to Play
					</button>
					<div class="rounded-2xl border border-amber-400/40 bg-slate-950/75 px-4 py-1.5 text-right xl:px-6 xl:py-3">
						<div class="text-[10px] font-bold tracking-widest text-amber-300 uppercase xl:text-[11px]">Room Code</div>
						<div class="font-mono text-3xl font-black tracking-[0.2em] text-white xl:text-4xl">{game.code}</div>
					</div>
				</div>
			</header>

			<div class="grid min-h-0 flex-1 gap-4 md:grid-cols-[240px_1fr] xl:grid-cols-[340px_1fr] xl:gap-6">
				<!-- QR Join Panel -->
				<div class="flex flex-col items-center justify-center rounded-3xl border border-amber-400/30 bg-slate-950/65 p-4 text-center shadow-2xl xl:p-6">
					<h2 class="mb-2 text-sm font-extrabold text-amber-200 xl:mb-4 xl:text-lg">Scan to Join on Your Phone</h2>
					<QrCode value={joinUrl} size={175} />
					<p class="mt-2.5 break-all rounded-xl bg-white/10 px-2.5 py-1.5 font-mono text-[10px] text-emerald-200 xl:mt-4 xl:text-xs">
						{joinUrl}
					</p>
					<p class="mt-2 text-[11px] text-white/60 xl:text-xs">
						No app install or account needed (2–12 players).
					</p>
				</div>

				<!-- Roster + Start Controls -->
				<div class="flex min-h-0 flex-col justify-between rounded-3xl border border-white/15 bg-slate-950/60 p-4 shadow-2xl xl:p-6">
					<div class="min-h-0 flex-1 overflow-y-auto">
						<div class="mb-3 flex items-center justify-between">
							<h2 class="text-base font-extrabold xl:text-xl">
								Players Joined ({orderedPlayers.length} / 12)
							</h2>
							{#if !hostToken}
								<span class="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-200">
									Spectator Display Mode
								</span>
							{/if}
						</div>

						{#if orderedPlayers.length === 0}
							<div class="rounded-2xl border border-dashed border-white/20 bg-white/5 p-6 text-center text-sm text-white/60 xl:p-10">
								Waiting for guests to scan the QR code and enter their names…
							</div>
						{:else}
							<div class="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:gap-3">
								{#each orderedPlayers as p, idx (p.id)}
									<div class="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-950/50 px-3 py-2 xl:rounded-2xl xl:px-4 xl:py-3">
										<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-400/20 font-mono text-xs font-black text-amber-300 xl:h-8 xl:w-8 xl:text-sm">
											{idx + 1}
										</span>
										<span class="truncate text-sm font-bold xl:text-base">{p.name}</span>
									</div>
								{/each}
							</div>
						{/if}
					</div>

					<div class="mt-3 border-t border-white/10 pt-3 xl:mt-6 xl:pt-5">
						{#if errorBanner}
							<p class="mb-2 rounded-xl border border-rose-500/40 bg-rose-950/70 px-3 py-1.5 text-xs text-rose-200 xl:text-sm">
								{errorBanner}
							</p>
						{/if}
						{#if hostToken}
							<button
								type="button"
								disabled={orderedPlayers.length < 2 || actionBusy}
								onclick={() => hostToken && runHost(() => apiStartGame(code, /** @type {string} */ (hostToken)))}
								class="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-emerald-500 to-amber-400 px-5 py-3 text-base font-black text-slate-950 shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 xl:py-4 xl:text-xl"
							>
								{#if actionBusy}
									Shuffling 38 Tiles…
								{:else if orderedPlayers.length < 2}
									Need at least 2 players to start ({orderedPlayers.length}/2)
								{:else}
									Start {pack.name} ({orderedPlayers.length} Players) →
								{/if}
							</button>
						{:else}
							<p class="text-center text-sm text-white/65">
								Waiting for the Host browser to start the game…
							</p>
						{/if}
					</div>
				</div>
			</div>
		</div>
	{:else if game.status === 'finished'}
		<!-- GAME OVER / PRIZE DISTRIBUTION PODIUM -->
		<div class="mx-auto flex h-full max-w-5xl flex-col py-2 text-center xl:py-6">
			<div class="shrink-0">
				<div class="text-3xl xl:text-5xl">🏆</div>
				<h1 class="text-2xl font-black xl:text-5xl">Game Over — Distribute Prizes!</h1>
				<p class="mt-1 text-xs text-emerald-100/75 xl:text-base">
					Hand out physical prizes matching each player's final {pack.ui.prizeBadgePlural}.
				</p>
			</div>

			<div class="mt-4 grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto text-left md:grid-cols-2 xl:mt-6 xl:gap-3">
				{#each leaderboard as player, rank (player.id)}
					{@const wonPrizes = player.prizes ?? []}
					<div
						class="flex flex-col justify-between gap-2 rounded-2xl border px-4 py-2.5 xl:px-5 xl:py-4
							{rank === 0
								? 'border-amber-400 bg-amber-500/20 shadow-lg shadow-amber-950/40'
								: 'border-white/15 bg-slate-950/65'}"
					>
						<div class="flex items-center justify-between gap-3">
							<div class="flex items-center gap-2.5 min-w-0">
								<span class="font-mono text-lg font-black text-amber-300 xl:text-2xl">#{rank + 1}</span>
								<div class="truncate text-base font-extrabold xl:text-xl">{player.name}</div>
							</div>
							<div class="flex shrink-0 items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1 text-base font-black text-amber-300 xl:px-4 xl:py-1.5 xl:text-xl">
								<span>{pack.ui.prizeBadgeIcon}</span>
								<span>{player.prizeBadges}</span>
							</div>
						</div>

						{#if wonPrizes.length > 0}
							<div class="flex flex-wrap gap-1.5">
								{#each wonPrizes as prize, idx (`${prize.id}-${idx}`)}
									<span class="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-950/70 px-2 py-0.5 text-[11px] font-bold text-emerald-100 xl:px-2.5 xl:py-1 xl:text-xs">
										<span>{prize.icon}</span>
										<span>{prize.label}</span>
									</span>
								{/each}
							</div>
						{:else}
							<div class="text-[11px] text-white/45 italic">No prize cards claimed</div>
						{/if}
					</div>
				{/each}
			</div>

			{#if hostToken}
				<div class="mt-4 flex shrink-0 flex-wrap justify-center gap-3 xl:mt-6 xl:gap-4">
					<button
						type="button"
						disabled={actionBusy}
						onclick={() => hostToken && runHost(() => apiHostAction(code, 'rematch', /** @type {string} */ (hostToken)))}
						class="cursor-pointer rounded-2xl bg-gradient-to-r from-rose-600 to-amber-500 px-6 py-2.5 text-base font-black text-white shadow-lg transition hover:brightness-110 disabled:opacity-50 xl:px-8 xl:py-4 xl:text-lg"
					>
						{actionBusy ? 'Shuffling New Board…' : 'Play Again (Rematch) ↻'}
					</button>
					<a
						href="/"
						class="rounded-2xl border border-white/20 bg-white/10 px-5 py-2.5 text-base font-bold text-white hover:bg-white/15 xl:px-6 xl:py-4 xl:text-lg"
					>
						New Room
					</a>
				</div>
			{/if}
		</div>
	{:else}
		<!-- ACTIVE GAME BOARD VIEW (single-screen fit for 960x540 Fire TV Silk through 4K) -->
		<div class="mx-auto flex h-full max-w-[1600px] flex-col gap-2.5 xl:gap-4">
			<!-- Top HUD Bar -->
			<header class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-slate-950/75 px-3 py-1.5 backdrop-blur-md xl:px-4 xl:py-3">
				<div class="flex items-center gap-2.5">
					<span class="text-xl xl:text-2xl">{pack.ui.prizeBadgeIcon}</span>
					<div>
						<button
							type="button"
							onclick={handleSecretDebugTap}
							class="block text-left text-[10px] font-bold tracking-wider text-amber-300 uppercase xl:text-xs"
						>
							{pack.name} · Room <span class="font-mono">{game.code}</span>
						</button>
						<div class="text-xs font-semibold text-white/80 xl:text-sm">
							Pairs:
							<span class="font-black text-emerald-300">{game.remainingPrizePairs}/12</span>
							<span class="mx-1.5 opacity-40">·</span>
							Start Over:
							{#if game.startOverActive}
								<span class="font-bold text-rose-400">
									{game.remainingPrizePairs > 3 ? 'ARMED' : 'MYSTERY'}
								</span>
							{:else}
								<span class="font-bold text-white/50">Removed</span>
							{/if}
						</div>
					</div>
				</div>

				{#if activePlayer}
					<div class="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-1 xl:rounded-2xl xl:px-5 xl:py-2">
						<span class="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400"></span>
						<div class="flex items-baseline gap-1.5">
							<span class="text-sm font-black text-white xl:text-xl">{activePlayer.name}</span>
							<span class="text-xs font-semibold text-amber-300 xl:text-sm">
								{#if game.turnPhase === 'flip_1'}
									· Flip 1/2
								{:else if game.turnPhase === 'flip_2'}
									· Flip 2/2
								{:else}
									· Mismatch!
								{/if}
							</span>
						</div>
					</div>
				{/if}

				<div class="flex items-center gap-1.5 xl:gap-2">
					<button
						type="button"
						onclick={toggleFx3d}
						class="cursor-pointer rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition xl:px-3 xl:py-2 xl:text-xs
							{fx3d
								? 'border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
								: 'border-white/15 bg-white/5 text-white/60 hover:bg-white/15'}"
						title="Toggle 3D card-flip animations"
					>
						✨ 3D: {fx3d ? 'On' : 'Off'}
					</button>
					{#if hostToken && game.turnPhase === 'mismatch_reveal'}
						<button
							type="button"
							disabled={actionBusy}
							onclick={() => hostToken && runHost(() => apiClearMismatch(code, { hostToken }))}
							class="cursor-pointer rounded-xl bg-amber-400 px-2.5 py-1.5 text-[11px] font-black text-slate-950 xl:px-3 xl:py-2 xl:text-xs"
						>
							Next →
						</button>
					{/if}
					{#if hostToken && game.status !== 'block_window'}
						<button
							type="button"
							disabled={actionBusy}
							onclick={() => hostToken && runHost(() => apiHostAction(code, 'skip_turn', /** @type {string} */ (hostToken)))}
							class="cursor-pointer rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white/80 hover:bg-white/20 disabled:opacity-40 xl:px-3 xl:py-2 xl:text-xs"
						>
							Skip
						</button>
					{/if}
				</div>
			</header>

			{#if errorBanner}
				<div class="shrink-0 rounded-xl border border-rose-500/40 bg-rose-950/70 px-3 py-1.5 text-xs text-rose-200">
					{errorBanner}
				</div>
			{/if}

			<!-- Board + Leaderboard Split (2 columns starting at md:768px so 960x540 Fire TV Silk fits cleanly) -->
			<div class="grid min-h-0 flex-1 gap-2.5 md:grid-cols-[1fr_220px] xl:grid-cols-[1fr_300px] xl:gap-4">
				<div
					class="min-h-0 rounded-2xl border border-white/10 bg-slate-950/45 p-2 xl:rounded-3xl xl:p-4 {boardShake
						? 'host-board-shake'
						: ''}"
				>
					<TileBoard
						tiles={game.tiles}
						{pack}
						{fx3d}
						tvFit={true}
						canFlip={Boolean(hostToken) && game.status === 'playing' && game.turnPhase !== 'mismatch_reveal'}
						busy={actionBusy}
						highlightedIndices={latestShuffledTiles}
						onFlip={handleHostFlip}
					/>
				</div>

				<!-- Right Sidebar: Leaderboard + Chaos Log -->
				<aside class="flex min-h-0 flex-col gap-2.5 xl:gap-4">
					<section class="flex min-h-0 flex-1 flex-col rounded-2xl border border-white/15 bg-slate-950/65 p-2.5 xl:rounded-3xl xl:p-4">
						<h2 class="mb-1.5 shrink-0 text-[10px] font-black tracking-widest text-amber-300 uppercase xl:mb-3 xl:text-xs">
							{pack.ui.prizeBadgePlural}
						</h2>
						<div class="min-h-0 flex-1 space-y-1 overflow-y-auto xl:space-y-2">
							{#each leaderboard as p (p.id)}
								{@const isTurn = p.id === game.activePlayerId}
								<div
									class="flex items-center justify-between rounded-lg border px-2 py-1 text-xs xl:rounded-xl xl:px-3 xl:py-2 xl:text-sm
										{isTurn
											? 'border-amber-400 bg-amber-500/20 font-bold'
											: 'border-white/10 bg-white/5'}"
								>
									<div class="min-w-0">
										<div class="flex items-center gap-1 truncate">
											{#if isTurn}
												<span class="text-emerald-400">▶</span>
											{/if}
											<span class="truncate">{p.name}</span>
											{#if p.skipNextTurn}
												<span title="Loses next turn">🧊</span>
											{/if}
											{#if p.extraTurnsQueued > 0}
												<span title="Extra turn queued" class="text-[10px] text-amber-300">
													⚡×{p.extraTurnsQueued}
												</span>
											{/if}
										</div>
										<div class="text-[10px] text-white/55">
											{pack.ui.inventoryIcon} {p.stocking.length}
										</div>
									</div>
									<div class="flex items-center gap-1 rounded-md bg-black/35 px-2 py-0.5 font-mono text-xs font-black text-amber-300 xl:rounded-lg xl:px-2.5 xl:py-1 xl:text-base">
										<span>{pack.ui.prizeBadgeIcon}</span>
										<span>{p.prizeBadges}</span>
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="flex max-h-32 shrink-0 flex-col rounded-2xl border border-white/15 bg-slate-950/65 p-2.5 xl:max-h-56 xl:rounded-3xl xl:p-4">
						<h2 class="mb-1 shrink-0 text-[10px] font-black tracking-widest text-emerald-300 uppercase xl:mb-2 xl:text-xs">
							Live Chaos Feed
						</h2>
						<ul class="min-h-0 flex-1 space-y-1 overflow-y-auto text-[10px] xl:space-y-1.5 xl:text-xs">
							{#each game.eventLog as evt (evt.id)}
								<li class="flex items-start gap-1.5 rounded-lg bg-white/5 px-2 py-1 text-white/85">
									<span>{evt.icon ?? '✨'}</span>
									<span class="line-clamp-2">{evt.message}</span>
								</li>
							{/each}
						</ul>
					</section>
				</aside>
			</div>
		</div>

		<!-- DRAMATIC TV EVENT BANNER (LANDMINE / POWER-UP / MYSTERY PRIZE / RESET) -->
		{#if hostAlert && game.status === 'playing'}
			<button
				type="button"
				onclick={() => (hostAlert = null)}
				class="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-2xl cursor-pointer items-center gap-4 rounded-2xl border-2 px-5 py-3 text-left shadow-2xl backdrop-blur-md xl:bottom-6 xl:px-6 xl:py-4
					{hostAlert.type === 'landmine' || hostAlert.type === 'hard_reset'
						? 'border-rose-400 bg-rose-950/95 text-rose-50'
						: hostAlert.type === 'challenge_success' || hostAlert.type === 'mystery_prize'
							? 'border-emerald-400 bg-emerald-950/95 text-emerald-50'
							: 'border-amber-400 bg-slate-950/95 text-amber-50'}"
			>
				<span class="text-4xl xl:text-5xl">{hostAlert.icon}</span>
				<div class="min-w-0 flex-1">
					<div class="text-[11px] font-black tracking-widest uppercase opacity-80 xl:text-xs">
						{hostAlert.title}{#if hostAlert.cardTitle} · {hostAlert.cardTitle}{/if}
					</div>
					{#if hostAlert.cardRule}
						<div class="mt-0.5 text-xs text-white/80 italic xl:text-sm">
							"{hostAlert.cardRule}"
						</div>
					{/if}
					<div class="mt-1 text-base leading-snug font-black text-amber-100 xl:text-xl">
						{hostAlert.cardRule ? '→ ' : ''}{hostAlert.message}
					</div>
					{#if hostAlert.extraNote}
						<div class="mt-1 inline-block rounded-lg bg-amber-400/20 px-2.5 py-0.5 text-xs font-extrabold text-amber-200">
							{hostAlert.extraNote}
						</div>
					{/if}
				</div>
				<span class="text-sm opacity-60">✕</span>
			</button>
		{/if}

		<!-- OVERLAY 1: ACTION / CHALLENGE ARBITRATION -->
		{#if game.status === 'challenge_pending' && game.pendingChallenge}
			{@const chalPlayer = game.players[game.pendingChallenge.playerId]}
			<div class="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
				<div class="w-full max-w-2xl rounded-3xl border-2 border-amber-400 bg-slate-950 p-8 text-center shadow-2xl">
					<div class="text-xs font-black tracking-widest text-amber-300 uppercase">
						Action / Challenge Tile · {chalPlayer?.name ?? 'Player'}
					</div>
					<div class="mt-3 text-6xl">{game.pendingChallenge.icon}</div>
					<h2 class="mt-3 text-3xl font-black text-white sm:text-4xl">
						{game.pendingChallenge.title}
					</h2>
					<p class="mt-4 rounded-2xl bg-white/10 p-5 text-lg text-amber-100 sm:text-xl">
						{game.pendingChallenge.prompt}
					</p>

					{#if hostToken}
						<div class="mt-8 grid grid-cols-2 gap-4">
							<button
								type="button"
								disabled={actionBusy}
								onclick={() => hostToken && runHost(() => apiResolveChallenge(code, 'success', /** @type {string} */ (hostToken)))}
								class="cursor-pointer rounded-2xl bg-emerald-500 px-6 py-4 text-xl font-black text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-50"
							>
								{actionBusy ? 'Saving…' : '✅ Success (+Power-Up)'}
							</button>
							<button
								type="button"
								disabled={actionBusy}
								onclick={() => hostToken && runHost(() => apiResolveChallenge(code, 'fail', /** @type {string} */ (hostToken)))}
								class="cursor-pointer rounded-2xl bg-rose-600 px-6 py-4 text-xl font-black text-white shadow-lg transition hover:brightness-110 disabled:opacity-50"
							>
								{actionBusy ? 'Saving…' : '❌ Fail (End Turn)'}
							</button>
						</div>
					{:else}
						<p class="mt-6 text-sm text-amber-200/80">Waiting for Host to click Success or Fail…</p>
					{/if}
				</div>
			</div>
		{/if}

		<!-- OVERLAY 2: MULLIGAN PENDING -->
		{#if game.status === 'mulligan_pending' && game.pendingMulligan}
			{@const mPlayer = game.players[game.pendingMulligan.playerId]}
			<div class="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
				<div class="w-full max-w-xl rounded-3xl border-2 border-sky-400 bg-slate-950 p-8 text-center shadow-2xl">
					<div class="text-5xl">{game.pendingMulligan.icon}</div>
					<h2 class="mt-3 text-3xl font-black text-white">{game.pendingMulligan.title}</h2>
					<p class="mt-2 text-base text-sky-100/85">{game.pendingMulligan.description}</p>
					<p class="mt-4 rounded-xl bg-sky-500/15 px-4 py-3 text-sm font-bold text-sky-200">
						Waiting for {mPlayer?.name ?? 'Player'} to decide on their phone whether to spend a
						Mulligan {pack.powerUps.mulligan.icon}…
					</p>

					{#if hostToken}
						<div class="mt-6 flex justify-center gap-3">
							<button
								type="button"
								disabled={actionBusy}
								onclick={() => hostToken && runHost(() => apiResolveMulligan(code, 'use', { hostToken }))}
								class="cursor-pointer rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-black text-slate-950"
							>
								Host Proxy: Use Mulligan {pack.powerUps.mulligan.icon}
							</button>
							<button
								type="button"
								disabled={actionBusy}
								onclick={() => hostToken && runHost(() => apiResolveMulligan(code, 'accept', { hostToken }))}
								class="cursor-pointer rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-white"
							>
								Host Proxy: Save Card
							</button>
						</div>
					{/if}
				</div>
			</div>
		{/if}

		<!-- OVERLAY 3: 10-SECOND REACTIVE "BLOCK IT!" WINDOW -->
		{#if game.status === 'block_window' && game.blockWindow}
			{@const trigPlayer = game.players[game.blockWindow.triggeredByPlayerId]}
			<div class="fixed inset-0 z-50 flex items-center justify-center bg-red-950/90 p-4 backdrop-blur-md">
				<div class="w-full max-w-2xl rounded-3xl border-4 border-red-400 bg-slate-950 p-8 text-center shadow-2xl">
					<div class="animate-bounce text-6xl">{pack.startOver.icon}</div>
					<h2 class="mt-2 text-4xl font-black tracking-tight text-red-400 sm:text-5xl">
						{pack.ui.blockWindowTitle}
					</h2>
					<p class="mt-2 text-lg font-bold text-white">
						{trigPlayer?.name ?? 'Someone'} matched the Start Over Pair!
					</p>
					<p class="mt-2 text-sm text-red-100/80">{pack.startOver.resetDescription}</p>

					<div class="mt-6">
						<div class="font-mono text-6xl font-black text-amber-300">
							{(blockMsLeft / 1000).toFixed(1)}s
						</div>
						<div class="mt-3 h-4 w-full overflow-hidden rounded-full bg-white/15">
							<div
								class="h-full bg-gradient-to-r from-red-500 via-amber-400 to-yellow-300 transition-all duration-100"
								style="width: {blockPct}%"
							></div>
						</div>
					</div>

					<div class="mt-6 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm">
						{#if eligibleBlockers.length > 0}
							<div class="font-bold text-amber-200">
								Eligible to slam <span class="text-white">{pack.ui.blockWindowCta}</span> on their
								phone right now:
							</div>
							<div class="mt-2 flex flex-wrap justify-center gap-2">
								{#each eligibleBlockers as defender (defender.id)}
									<span class="rounded-full bg-amber-400 px-3 py-1 font-black text-slate-950">
										{pack.powerUps.block_start_over.icon} {defender.name} ({defender.prizeBadges} {pack.ui.prizeBadgeIcon})
									</span>
								{/each}
							</div>
						{:else}
							<div class="font-bold text-red-200">
								No one holds a Block Start Over card with 1+ Prize Badges — brace for impact!
							</div>
						{/if}
					</div>
				</div>
			</div>
		{/if}
	{/if}

	<HowToPlayModal
		open={howToPlayOpen}
		{pack}
		onClose={() => (howToPlayOpen = false)}
	/>

	<DebugHud
		open={debugOpen}
		{code}
		role="host"
		busy={actionBusy}
		gameStatus={game?.status ?? null}
		turnPhase={game?.turnPhase ?? null}
		gameUpdatedAt={game?.updatedAt ?? null}
		onClose={() => {
			manualDebugOpen = false;
			debugDismissed = true;
		}}
		onResetBusy={() => {
			actionBusy = false;
			errorBanner = '';
		}}
	/>
</div>

<style>
	.host-board-shake {
		animation: board-shake 450ms ease-in-out;
	}
	@keyframes board-shake {
		0%,
		100% {
			transform: translateX(0);
		}
		20% {
			transform: translateX(-8px);
		}
		40% {
			transform: translateX(8px);
		}
		60% {
			transform: translateX(-5px);
		}
		80% {
			transform: translateX(5px);
		}
	}
</style>
