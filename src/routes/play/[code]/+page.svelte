<script>
	import { page } from '$app/state';
	import { getThemePack } from '$lib/themes/index.js';
	import { isEligibleToBlockStartOver } from '$lib/game/engine.js';
	import {
		apiClearMismatch,
		apiFlipTile,
		apiJoinGame,
		apiResolveBlockWindow,
		apiResolveMulligan,
		apiUsePowerUp,
		loadPlayerSession,
		notifyStateApplied,
		requestGameRefresh,
		savePlayerSession,
		subscribeToGame
	} from '$lib/client/gameApi.js';
	import DebugHud from '$lib/components/DebugHud.svelte';
	import TileBoard from '$lib/components/TileBoard.svelte';

	/** @typedef {import('$lib/game/types.js').GameState} GameState */
	/** @typedef {import('$lib/themes/index.js').PowerUpType} PowerUpType */

	let code = $derived((page.params.code ?? '').toUpperCase());
	let game = $state(/** @type {GameState | null} */ (null));
	let loading = $state(true);
	let notFound = $state(false);

	let session = $state(
		/** @type {{ playerId: string, playerToken: string, name: string } | null} */ (null)
	);

	// Join form state (for players who scanned QR code directly)
	let joinName = $state('');
	let joining = $state(false);
	let joinError = $state('');

	let busy = $state(false);
	let feedbackError = $state('');
	let stealPickerOpen = $state(false);
	let nowMs = $state(Date.now());
	let fx3d = $state(true);
	let armedTileIndex = $state(/** @type {number | null} */ (null));
	let pendingFlipIndex = $state(/** @type {number | null} */ (null));
	let alertBanner = $state(
		/** @type {{ id: string, type: string, icon: string, title: string, cardTitle?: string, cardRule?: string, message: string, extraNote?: string, isModal: boolean } | null} */ (
			null
		)
	);
	let lastAlertEventId = $state('');
	let seenInitialSnapshot = $state(false);
	let manualDebugOpen = $state(false);
	let debugDismissed = $state(false);
	let debugOpen = $derived(
		manualDebugOpen || (!debugDismissed && page.url.searchParams.get('debug') === '1')
	);
	let headerTapCount = 0;
	let headerTapResetAt = 0;
	/** @type {ReturnType<typeof setTimeout> | null} */
	let alertDismissTimer = null;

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

	let me = $derived(
		game && session ? game.players[session.playerId] ?? null : null
	);

	let isMyTurn = $derived(
		Boolean(game && me && game.status === 'playing' && game.activePlayerId === me.id)
	);

	let activePlayer = $derived(
		game && game.activePlayerId ? game.players[game.activePlayerId] ?? null : null
	);

	let canFlipNow = $derived(
		isMyTurn && game?.turnPhase !== 'mismatch_reveal'
	);

	let canIBlock = $derived(
		Boolean(
			game &&
				me &&
				game.status === 'block_window' &&
				game.blockWindow?.status === 'open' &&
				isEligibleToBlockStartOver(me) &&
				nowMs <= game.blockWindow.endsAt
		)
	);

	let blockMsLeft = $derived(
		game?.blockWindow?.status === 'open'
			? Math.max(0, game.blockWindow.endsAt - nowMs)
			: 0
	);

	let stealTargets = $derived(
		game && me
			? game.turnOrder
					.map((id) => /** @type {GameState} */ (game).players[id])
					.filter((p) => Boolean(p) && p.id !== me.id && p.prizeBadges >= 1)
			: []
	);

	/**
	 * Monotonically applies a newer GameState (from either an immediate POST response
	 * or a Firestore/HTTP sync) so own actions update instantaneously without waiting
	 * for the Firestore listener round-trip, and duplicate snapshots don't re-render.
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

	// Ensure alert dismiss timer is cleaned up only on unmount (not on every game update)
	$effect(() => {
		return () => {
			if (alertDismissTimer) clearTimeout(alertDismissTimer);
		};
	});

	// Subscribe to room & restore saved player session + 3D FX preference
	$effect(() => {
		const roomCode = code;
		if (!roomCode) return;
		session = loadPlayerSession(roomCode);
		if (typeof window !== 'undefined') {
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
				feedbackError = err.message;
			}
		);
		return () => unsub();
	});

	// Fallback auto-clear for mismatch_reveal in case the Host TV tab slept, lost Wi-Fi, or has no hostToken.
	// Host fires at 2.2s; active player backs it up at 3.6s, spectators at 5.2s, with retry if still stuck.
	$effect(() => {
		if (!game || !session) return;
		if (game.status !== 'playing' || game.turnPhase !== 'mismatch_reveal') return;
		const currentSession = session;
		const roomCode = code;
		const initialDelay = game.activePlayerId === currentSession.playerId ? 3600 : 5200;
		let cancelled = false;
		/** @type {ReturnType<typeof setTimeout> | null} */
		let timer = null;

		const attemptClear = () => {
			if (cancelled) return;
			apiClearMismatch(roomCode, {
				playerId: currentSession.playerId,
				playerToken: currentSession.playerToken
			})
				.then((res) => applyState(res?.state, true))
				.catch(() => {
					if (!cancelled) {
						timer = setTimeout(attemptClear, 3000);
					}
				});
		};

		timer = setTimeout(attemptClear, initialDelay);
		return () => {
			cancelled = true;
			if (timer) clearTimeout(timer);
		};
	});

	// Block window live ticker on phone (with retrying fallback resolve if host tab lags)
	$effect(() => {
		if (!game || game.status !== 'block_window' || game.blockWindow?.status !== 'open') return;
		const endsAt = game.blockWindow.endsAt;
		const currentSession = session;
		const roomCode = code;
		let fallbackInFlight = false;
		let nextFallbackAt = endsAt + 1200;

		const interval = setInterval(() => {
			nowMs = Date.now();
			if (nowMs >= nextFallbackAt && !fallbackInFlight && currentSession) {
				fallbackInFlight = true;
				apiResolveBlockWindow(roomCode, {
					playerId: currentSession.playerId,
					playerToken: currentSession.playerToken
				})
					.then((res) => applyState(res?.state, true))
					.catch(() => {
						// Retry if client clock was slightly ahead of server endsAt
						nextFallbackAt = Date.now() + 1500;
					})
					.finally(() => {
						fallbackInFlight = false;
					});
			}
		}, 100);
		return () => clearInterval(interval);
	});

	/** @param {SubmitEvent} e */
	async function handleJoin(e) {
		e.preventDefault();
		if (joining) return;
		const trimmed = joinName.trim();
		if (!trimmed) {
			joinError = 'Please enter your name.';
			return;
		}
		joining = true;
		joinError = '';
		try {
			const res = await apiJoinGame(code, trimmed);
			const nextSession = {
				playerId: res.playerId,
				playerToken: res.playerToken,
				name: trimmed
			};
			savePlayerSession(code, nextSession);
			session = nextSession;
			applyState(res?.state, true);
		} catch (err) {
			joinError = err instanceof Error ? err.message : 'Could not join room';
		} finally {
			joining = false;
		}
	}

	/** @param {() => Promise<any>} fn */
	async function runAction(fn) {
		if (busy) return;
		busy = true;
		feedbackError = '';
		try {
			const res = await fn();
			if (res && typeof res === 'object' && 'state' in res) {
				applyState(res.state, true);
			}
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Action failed';
			// Immediately sync from server in case the server committed before a timeout/drop
			requestGameRefresh(code, 'post_error');
		} finally {
			busy = false;
		}
	}

	// Pop a clear centered modal card on dramatic events (scanning ALL new events since last seen
	// so paired events like Landmine + Extra Turn never shadow each other!)
	$effect(() => {
		const log = game?.eventLog ?? [];
		if (!game) return;
		const top = log[0];
		if (!seenInitialSnapshot) {
			seenInitialSnapshot = true;
			lastAlertEventId = top?.id ?? '';
			return;
		}
		if (!top || top.id === lastAlertEventId) return;

		/** @type {typeof log} */
		const newEvents = [];
		for (const evt of log) {
			if (evt.id === lastAlertEventId) break;
			newEvents.push(evt);
		}
		lastAlertEventId = top.id;

		const priority = [
			'hard_reset',
			'start_over_blocked',
			'landmine',
			'mystery_prize',
			'challenge_success',
			'challenge_fail',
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

		const myId = session?.playerId ?? null;
		const isActorMe = Boolean(myId && primary.actorPlayerId === myId);
		const isTargetMe = Boolean(myId && primary.targetPlayerId === myId);
		const isBoardWide =
			Boolean(primary.boardWide) ||
			primary.type === 'hard_reset' ||
			primary.type === 'start_over_blocked';

		// Centered modal ONLY when it involves YOU directly or affects the entire board.
		// Everything happening to someone else shows as a compact top spectator toast!
		const isModal = isActorMe || isTargetMe || isBoardWide;

		/** @param {string} type */
		function personalizedTitle(type) {
			if (type === 'challenge_success') {
				return isActorMe ? '🎉 YOU EARNED A POWER-UP!' : 'POWER-UP AWARDED';
			}
			if (type === 'challenge_fail') {
				return isActorMe ? 'CHALLENGE MISSED' : 'CHALLENGE MISSED';
			}
			if (type === 'landmine') {
				if (isActorMe) return '💥 YOU HIT A LANDMINE!';
				if (isTargetMe) return '💥 LANDMINE HIT YOU!';
				return isBoardWide ? '🌪️ BOARD SCRAMBLED!' : 'LANDMINE TRIGGERED';
			}
			if (type === 'powerup_steal') {
				if (isTargetMe) return '🦝 YOUR PRIZE WAS STOLEN!';
				if (isActorMe) return '🦝 PRIZE STOLEN!';
				return 'PRIZE STOLEN';
			}
			if (type === 'mystery_prize') {
				return isActorMe ? '✨ YOU WON A MYSTERY PRIZE!' : '✨ MYSTERY PRIZE!';
			}
			if (type === 'start_over_blocked') return '🛡️ START OVER BLOCKED!';
			if (type === 'hard_reset') return '💥 BOARD HARD RESET!';
			if (type === 'mulligan_used') return isActorMe ? '🍀 MULLIGAN USED!' : 'MULLIGAN USED';
			if (type === 'turn_skipped') return isActorMe ? '🧊 YOUR TURN WAS SKIPPED!' : 'TURN SKIPPED';
			if (type === 'extra_turn_used') return isActorMe ? '⚡ YOUR EXTRA TURN!' : 'EXTRA TURN';
			return 'GAME UPDATE';
		}

		const bannerId = primary.id;
		alertBanner = {
			id: bannerId,
			type: primary.type,
			icon: primary.icon ?? '✨',
			title: personalizedTitle(primary.type),
			cardTitle: primary.cardTitle,
			cardRule: primary.cardRule,
			message: primary.message,
			extraNote: secondary ? `${secondary.icon ?? ''} ${secondary.message}`.trim() : undefined,
			isModal
		};
		if (alertDismissTimer) clearTimeout(alertDismissTimer);
		alertDismissTimer = setTimeout(() => {
			if (alertBanner?.id === bannerId) alertBanner = null;
		}, isModal ? 5800 : 3800);
	});

	// Clear any armed/pending tile selection once it's no longer your turn or that tile is no longer hidden
	$effect(() => {
		if (!canFlipNow) {
			armedTileIndex = null;
			pendingFlipIndex = null;
			return;
		}
		if (armedTileIndex !== null && game?.tiles[armedTileIndex]?.state !== 'hidden') {
			armedTileIndex = null;
		}
		if (pendingFlipIndex !== null && game?.tiles[pendingFlipIndex]?.state !== 'hidden') {
			pendingFlipIndex = null;
		}
	});

	function toggleFx3d() {
		fx3d = !fx3d;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem('fmr_fx3d', String(fx3d));
		}
	}

	/**
	 * Two-tap mobile protection: 1st tap highlights/arms the tile, 2nd tap on the same tile flips it immediately.
	 * @param {number} index
	 */
	function handleFlip(index) {
		if (!session || !canFlipNow || busy) return;
		if (armedTileIndex !== index) {
			armedTileIndex = index;
			if (typeof navigator !== 'undefined' && navigator.vibrate) {
				navigator.vibrate(10);
			}
			return;
		}
		confirmArmedFlip();
	}

	async function confirmArmedFlip() {
		if (!session || !canFlipNow || armedTileIndex === null || busy) return;
		const index = armedTileIndex;
		const prevUpdatedAt = game?.updatedAt ?? -1;
		armedTileIndex = null;
		pendingFlipIndex = index;
		if (typeof navigator !== 'undefined' && navigator.vibrate) {
			navigator.vibrate(20);
		}
		const auth = { playerId: session.playerId, playerToken: session.playerToken };
		await runAction(() => apiFlipTile(code, index, auth));
		// Clear pending spinner if the request errored OR state already updated (including non-actionable landmine swaps)
		if (feedbackError || (game?.updatedAt ?? -1) > prevUpdatedAt || !canFlipNow) {
			pendingFlipIndex = null;
		}
	}

	/** @param {PowerUpType} type */
	function handleTapPowerUp(type) {
		if (!session) return;
		if (type === 'steal_prize') {
			stealPickerOpen = true;
			return;
		}
		const auth = { playerId: session.playerId, playerToken: session.playerToken };
		runAction(() => apiUsePowerUp(code, type, null, auth));
	}

	/** @param {string} targetId */
	function handleSteal(targetId) {
		if (!session) return;
		stealPickerOpen = false;
		const auth = { playerId: session.playerId, playerToken: session.playerToken };
		runAction(() => apiUsePowerUp(code, 'steal_prize', targetId, auth));
	}
</script>

<svelte:head>
	<title>Play ({code}) — Flip Match Royale</title>
</svelte:head>

<div
	class="min-h-screen px-3 py-4 text-white sm:px-5"
	style="background: radial-gradient(circle at top, {pack.ui.themeTokens.bgVia}, {pack.ui.themeTokens.bgFrom} 60%, {pack.ui.themeTokens.bgTo});"
>
	{#if loading}
		<div class="flex min-h-[80vh] items-center justify-center text-lg font-bold text-amber-200">
			Connecting to Room {code}…
		</div>
	{:else if !game && feedbackError}
		<div class="mx-auto mt-16 max-w-sm rounded-3xl border border-amber-500/40 bg-slate-950/85 p-6 text-center">
			<h1 class="text-xl font-black text-amber-300">Connection Issue</h1>
			<p class="mt-2 text-sm text-white/75">{feedbackError}</p>
			<p class="mt-2 text-xs text-white/50">
				If running locally over Tailscale/LAN, ensure the Firebase emulator is bound to 0.0.0.0:8080.
			</p>
			<button
				type="button"
				onclick={() => location.reload()}
				class="mt-5 inline-block cursor-pointer rounded-xl bg-amber-400 px-5 py-3 font-bold text-slate-950"
			>
				Retry
			</button>
		</div>
	{:else if notFound || !game}
		<div class="mx-auto mt-16 max-w-sm rounded-3xl border border-rose-500/40 bg-slate-950/80 p-6 text-center">
			<h1 class="text-xl font-black">Room "{code}" Not Found</h1>
			<p class="mt-2 text-sm text-white/70">Check the room code on the Host TV.</p>
			<a href="/" class="mt-5 inline-block rounded-xl bg-amber-400 px-5 py-3 font-bold text-slate-950">
				Back to Home
			</a>
		</div>
	{:else if !me}
		<!-- QR DIRECT JOIN SCREEN -->
		<div class="mx-auto mt-10 max-w-sm rounded-3xl border border-emerald-400/35 bg-slate-950/75 p-6 shadow-2xl backdrop-blur-md">
			<div class="text-center">
				<div class="text-4xl">{pack.ui.prizeBadgeIcon}</div>
				<div class="mt-2 text-xs font-bold tracking-widest text-amber-300 uppercase">
					{pack.name} · Room {game.code}
				</div>
				<h1 class="mt-1 text-2xl font-black">Join the Game!</h1>
			</div>

			{#if game.status !== 'lobby'}
				<p class="mt-5 rounded-2xl border border-amber-400/35 bg-amber-500/15 p-4 text-center text-sm text-amber-100">
					This round has already started! Watch the Host TV or wait for the next rematch.
				</p>
			{:else}
				<form onsubmit={handleJoin} class="mt-6 space-y-4">
					<div>
						<label for="phone-name" class="mb-1.5 block text-xs font-bold tracking-wider text-emerald-300 uppercase">
							Your Display Name
						</label>
						<input
							id="phone-name"
							type="text"
							maxlength="24"
							autocomplete="nickname"
							placeholder="Enter your name"
							bind:value={joinName}
							class="w-full rounded-xl border border-white/15 bg-slate-900 px-4 py-3 text-lg text-white focus:border-emerald-400 focus:ring-emerald-400"
						/>
					</div>

					{#if joinError}
						<p class="rounded-xl bg-rose-950/70 px-3 py-2 text-sm text-rose-200">{joinError}</p>
					{/if}

					<button
						type="submit"
						disabled={joining}
						class="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-4 text-lg font-black text-slate-950 shadow-lg disabled:opacity-50"
					>
						{joining ? 'Joining…' : 'Enter Lobby →'}
					</button>
				</form>
			{/if}
		</div>
	{:else}
		<!-- PLAYER CONTROLLER HUD -->
		<div class="mx-auto max-w-lg space-y-4 pb-8">
			<!-- Sticky Top Identity & Score Bar (solid bg avoids iOS Safari backdrop-blur jank over 3D grid) -->
			<header class="sticky top-2 z-20 flex items-center justify-between rounded-2xl border border-amber-400/35 bg-slate-950/95 px-4 py-3 shadow-xl">
				<div class="min-w-0">
					<button
						type="button"
						onclick={handleSecretDebugTap}
						class="block text-left text-[11px] font-bold tracking-wider text-amber-300 uppercase"
					>
						Room {game.code} · {pack.name}
					</button>
					<div class="truncate text-lg font-black text-white">{me.name}</div>
				</div>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={toggleFx3d}
						class="cursor-pointer rounded-xl border px-2 py-1.5 text-[11px] font-bold
							{fx3d
								? 'border-amber-400/40 bg-amber-400/15 text-amber-200'
								: 'border-white/15 bg-white/5 text-white/55'}"
						title="Toggle 3D card-flip animations"
					>
						✨ {fx3d ? '3D' : 'Flat'}
					</button>
					<div class="rounded-xl bg-amber-500/20 px-3 py-1.5 font-mono text-lg font-black text-amber-300 ring-1 ring-amber-400/40">
						{pack.ui.prizeBadgeIcon} {me.prizeBadges}
					</div>
				</div>
			</header>

			{#if feedbackError}
				<div class="rounded-xl border border-rose-500/40 bg-rose-950/80 px-4 py-2 text-sm text-rose-200">
					{feedbackError}
				</div>
			{/if}

			{#if game.status === 'lobby'}
				<section class="rounded-3xl border border-emerald-400/30 bg-slate-950/65 p-6 text-center">
					<div class="text-4xl">🎉</div>
					<h2 class="mt-2 text-2xl font-black">You're In, {me.name}!</h2>
					<p class="mt-2 text-sm text-emerald-100/75">
						Look up at the Host TV while everyone joins ({game.turnOrder.length} player{game.turnOrder.length === 1 ? '' : 's'} ready).
					</p>
				</section>
			{:else if game.status === 'finished'}
				{@const myPrizes = me.prizes ?? []}
				<section class="rounded-3xl border border-amber-400/40 bg-slate-950/75 p-6 text-center">
					<div class="text-5xl">🏆</div>
					<h2 class="mt-2 text-2xl font-black">Game Over!</h2>
					<p class="mt-2 text-base text-amber-200">
						You finished with <span class="font-black">{me.prizeBadges}</span> {me.prizeBadges === 1 ? pack.ui.prizeBadgeSingular : pack.ui.prizeBadgePlural}!
					</p>
					{#if myPrizes.length > 0}
						<div class="mt-4 flex flex-wrap justify-center gap-2">
							{#each myPrizes as prize, idx (`${prize.id}-${idx}`)}
								<span class="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-950/75 px-3 py-1.5 text-sm font-bold text-emerald-100">
									<span>{prize.icon}</span>
									<span>{prize.label}</span>
								</span>
							{/each}
						</div>
					{/if}
					<p class="mt-4 text-xs text-white/60">Check the Host TV for the final prize distribution!</p>
				</section>
			{:else}
				<!-- Fixed-height Action / Turn Status Bar (NEVER shifts the tile grid below!) -->
				<div
					class="flex h-14 items-center justify-between gap-2 rounded-2xl border px-3.5 transition-colors
						{pendingFlipIndex !== null
							? 'border-emerald-300 bg-emerald-500/30 text-emerald-50'
							: armedTileIndex !== null && canFlipNow
								? 'border-yellow-300 bg-amber-500/25 text-yellow-50'
								: isMyTurn
									? 'border-emerald-400 bg-emerald-500/25 text-emerald-100 shadow-lg shadow-emerald-950/40'
									: 'border-white/15 bg-slate-950/60 text-white/80'}"
				>
					{#if pendingFlipIndex !== null}
						<div class="flex w-full items-center justify-center gap-2 text-sm font-black">
							<span class="animate-spin">✦</span>
							<span>Flipping Tile #{pendingFlipIndex + 1}…</span>
						</div>
					{:else if armedTileIndex !== null && canFlipNow}
						<span class="truncate text-sm font-black text-yellow-100">
							Tile #{armedTileIndex + 1} aimed
						</span>
						<div class="flex shrink-0 items-center gap-2">
							<button
								type="button"
								onclick={() => (armedTileIndex = null)}
								class="cursor-pointer rounded-xl border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white/85"
							>
								Cancel
							</button>
							<button
								type="button"
								disabled={busy}
								onclick={confirmArmedFlip}
								class="cursor-pointer rounded-xl bg-yellow-300 px-3.5 py-1.5 text-xs font-black text-slate-950 shadow active:scale-95 disabled:opacity-50"
							>
								Flip #{armedTileIndex + 1}!
							</button>
						</div>
					{:else}
						<div class="w-full text-center text-sm font-black">
							{#if game.status === 'challenge_pending'}
								🎤 Challenge in progress!
							{:else if isMyTurn}
								{#if game.turnPhase === 'flip_1'}
									🌟 YOUR TURN — Tap Tile 1 of 2!
								{:else if game.turnPhase === 'flip_2'}
									🌟 YOUR TURN — Tap Tile 2 of 2!
								{:else}
									🔄 Mismatch — flipping back…
								{/if}
							{:else}
								Waiting for <span class="text-amber-300">{activePlayer?.name ?? 'next player'}</span>…
							{/if}
						</div>
					{/if}
				</div>

				<!-- Mobile Tile Picker -->
				<section class="rounded-3xl border border-white/15 bg-slate-950/55 p-3">
					<div class="mb-2 flex items-center justify-between text-xs text-white/65">
						<span>38-Tile Board {canFlipNow ? '· Tap to aim, tap again to flip' : ''}</span>
						<span>{game.remainingPrizePairs} Prize Pairs left</span>
					</div>

					<TileBoard
						tiles={game.tiles}
						{pack}
						{fx3d}
						canFlip={canFlipNow}
						{busy}
						compact={true}
						selectedIndex={armedTileIndex}
						pendingIndex={pendingFlipIndex}
						onFlip={handleFlip}
					/>
				</section>

				<!-- YOUR STOCKING (Power-Ups) -->
				<section class="rounded-3xl border border-amber-400/30 bg-slate-950/70 p-4">
					<div class="mb-3 flex items-center justify-between">
						<h2 class="text-sm font-black tracking-wider text-amber-300 uppercase">
							{pack.ui.inventoryIcon} {pack.ui.inventoryLabel} ({me.stocking.length})
						</h2>
						{#if me.extraTurnsQueued > 0}
							<span class="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-bold text-amber-300">
								⚡ Extra Turn Queued
							</span>
						{/if}
					</div>

					{#if me.stocking.length === 0}
						<p class="rounded-2xl bg-white/5 px-4 py-4 text-center text-xs text-white/55">
							Succeed on Action / Challenge tiles to earn Power-Ups!
						</p>
					{:else}
						<div class="space-y-2">
							{#each me.stocking as cardType, idx (`${cardType}-${idx}`)}
								{@const meta = pack.powerUps[cardType]}
								{@const playableNow =
									(cardType === 'extra_turn' && canFlipNow) ||
									(cardType === 'steal_prize' && canFlipNow && stealTargets.length > 0)}
								<div class="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/5 p-3">
									<div class="min-w-0">
										<div class="flex items-center gap-1.5 text-sm font-extrabold text-white">
											<span>{meta.icon}</span>
											<span>{meta.name}</span>
										</div>
										<p class="mt-0.5 text-[11px] leading-snug text-white/65">{meta.description}</p>
									</div>

									{#if cardType === 'extra_turn' || cardType === 'steal_prize'}
										<button
											type="button"
											disabled={!playableNow || busy}
											onclick={() => handleTapPowerUp(cardType)}
											class="shrink-0 cursor-pointer rounded-xl bg-amber-400 px-3 py-2 text-xs font-black text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
										>
											Use
										</button>
									{:else}
										<span class="shrink-0 rounded-xl border border-sky-400/35 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-bold text-sky-200">
											Auto-Prompt
										</span>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</section>

				<!-- Latest Room Event -->
				{#if game.eventLog[0]}
					<div class="flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs text-white/80">
						<span class="text-base">{game.eventLog[0].icon ?? '✨'}</span>
						<span>{game.eventLog[0].message}</span>
					</div>
				{/if}
			{/if}
		</div>

		<!-- MODAL 0: ACTION / CHALLENGE MODAL ON PLAYER PHONE -->
		{#if game.status === 'challenge_pending' && game.pendingChallenge}
			{@const isMyChallenge = game.pendingChallenge.playerId === me.id}
			{@const chalPlayer = game.players[game.pendingChallenge.playerId]}
			<div class="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
				<div
					class="w-full max-w-sm rounded-3xl border-2 p-6 text-center shadow-2xl
						{isMyChallenge
							? 'border-amber-400 bg-slate-950 ring-4 ring-amber-400/25'
							: 'border-white/25 bg-slate-950/95'}"
				>
					<div class="text-xs font-black tracking-widest text-amber-300 uppercase">
						{isMyChallenge
							? '🌟 YOUR CHALLENGE!'
							: `Challenge · ${chalPlayer?.name ?? 'Player'}`}
					</div>
					<div class="mt-2 text-5xl">{game.pendingChallenge.icon}</div>
					<h3 class="mt-2 text-2xl font-black text-white">{game.pendingChallenge.title}</h3>
					<p class="mt-3 rounded-2xl bg-white/10 p-4 text-sm leading-relaxed text-amber-100">
						{game.pendingChallenge.prompt}
					</p>
					<p class="mt-4 text-xs font-semibold text-white/65">
						{isMyChallenge
							? `Nail it for a random Power-Up in ${pack.ui.inventoryLabel}! Host clicks Success or Fail on TV.`
							: 'Host is judging Success or Fail on the TV…'}
					</p>
				</div>
			</div>
		{/if}

		<!-- PERSONALIZED EVENT POPUP: centered modal for YOUR / board-wide events, compact toast for others -->
		{#if alertBanner && game.status !== 'block_window' && game.status !== 'challenge_pending' && game.status !== 'mulligan_pending'}
			{#if alertBanner.isModal}
				<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
					<button
						type="button"
						onclick={() => (alertBanner = null)}
						class="w-full max-w-sm cursor-pointer rounded-3xl border-2 p-6 text-center shadow-2xl
							{alertBanner.type === 'landmine' || alertBanner.type === 'hard_reset' || alertBanner.type === 'powerup_steal'
								? 'border-rose-400 bg-rose-950/95 text-rose-50 ring-4 ring-rose-500/30'
								: alertBanner.type === 'challenge_success' || alertBanner.type === 'mystery_prize'
									? 'border-emerald-400 bg-emerald-950/95 text-emerald-50 ring-4 ring-emerald-500/30'
									: 'border-amber-400 bg-slate-950/95 text-amber-50 ring-4 ring-amber-400/25'}"
					>
						<div class="text-5xl">{alertBanner.icon}</div>
						<div class="mt-2 text-xs font-black tracking-widest uppercase opacity-80">
							{alertBanner.title}
						</div>
						{#if alertBanner.cardTitle}
							<div class="mt-1 text-2xl font-black text-white">{alertBanner.cardTitle}</div>
							{#if alertBanner.cardRule}
								<p class="mt-1.5 text-xs leading-relaxed text-white/80 italic">
									"{alertBanner.cardRule}"
								</p>
							{/if}
							<div class="mt-3 rounded-2xl border border-white/20 bg-black/35 px-4 py-3 text-sm leading-snug font-extrabold text-amber-100">
								<div class="mb-0.5 text-[10px] font-black tracking-widest text-amber-300 uppercase">
									Result
								</div>
								{alertBanner.message}
							</div>
						{:else}
							<div class="mt-2 text-lg leading-snug font-black">{alertBanner.message}</div>
						{/if}
						{#if alertBanner.extraNote}
							<div class="mt-3 rounded-xl bg-amber-400/20 px-3 py-2 text-xs font-extrabold text-amber-200">
								{alertBanner.extraNote}
							</div>
						{/if}
						<div class="mt-4 text-[11px] font-bold tracking-wider uppercase opacity-60">
							Tap to dismiss
						</div>
					</button>
				</div>
			{:else}
				<button
					type="button"
					onclick={() => (alertBanner = null)}
					class="fixed inset-x-3 top-16 z-40 mx-auto flex max-w-md cursor-pointer items-center gap-2.5 rounded-2xl border border-white/25 bg-slate-950/95 px-3.5 py-2.5 text-left text-white shadow-xl"
				>
					<span class="text-2xl">{alertBanner.icon}</span>
					<div class="min-w-0 flex-1">
						<div class="text-[10px] font-black tracking-widest text-amber-300 uppercase">
							{alertBanner.title}
						</div>
						<div class="text-xs leading-snug font-semibold text-white/90">{alertBanner.message}</div>
					</div>
					<span class="text-xs opacity-50">✕</span>
				</button>
			{/if}
		{/if}

		<!-- MODAL 1: STEAL A PRIZE TARGET PICKER -->
		{#if stealPickerOpen}
			<div class="fixed inset-0 z-40 flex items-end justify-center bg-black/75 p-4 sm:items-center">
				<div class="w-full max-w-sm rounded-3xl border border-amber-400/40 bg-slate-950 p-6 shadow-2xl">
					<h3 class="text-xl font-black text-amber-300">🦝 Steal a Prize!</h3>
					<p class="mt-1 text-xs text-white/70">Pick who loses 1 {pack.ui.prizeBadgeSingular}:</p>
					<div class="mt-4 space-y-2">
						{#each stealTargets as target (target.id)}
							<button
								type="button"
								disabled={busy}
								onclick={() => handleSteal(target.id)}
								class="flex w-full cursor-pointer items-center justify-between rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-left font-bold hover:border-amber-400"
							>
								<span>{target.name}</span>
								<span class="font-mono text-amber-300">
									{pack.ui.prizeBadgeIcon} {target.prizeBadges}
								</span>
							</button>
						{/each}
					</div>
					<button
						type="button"
						onclick={() => (stealPickerOpen = false)}
						class="mt-4 w-full cursor-pointer rounded-xl border border-white/15 py-2.5 text-sm font-bold text-white/75"
					>
						Cancel
					</button>
				</div>
			</div>
		{/if}

		<!-- MODAL 2: MULLIGAN REACTIVE PROMPT -->
		{#if game.status === 'mulligan_pending' && game.pendingMulligan && game.pendingMulligan.playerId === me.id && session}
			{@const currentAuth = { playerId: session.playerId, playerToken: session.playerToken }}
			<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
				<div class="w-full max-w-sm rounded-3xl border-2 border-sky-400 bg-slate-950 p-6 text-center shadow-2xl">
					<div class="text-5xl">{game.pendingMulligan.icon}</div>
					<h3 class="mt-2 text-2xl font-black text-white">{game.pendingMulligan.title}</h3>
					<p class="mt-2 text-sm text-sky-100/85">{game.pendingMulligan.description}</p>
					<div class="mt-6 space-y-3">
						<button
							type="button"
							disabled={busy}
							onclick={() => runAction(() => apiResolveMulligan(code, 'use', currentAuth))}
							class="w-full cursor-pointer rounded-2xl bg-sky-400 px-5 py-4 text-lg font-black text-slate-950 shadow-lg disabled:opacity-50"
						>
							{busy ? 'Using Mulligan…' : `${pack.powerUps.mulligan.icon} Use Mulligan!`}
						</button>
						<button
							type="button"
							disabled={busy}
							onclick={() => runAction(() => apiResolveMulligan(code, 'accept', currentAuth))}
							class="w-full cursor-pointer rounded-2xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
						>
							Save Mulligan &amp; Accept
						</button>
					</div>
				</div>
			</div>
		{/if}

		<!-- MODAL 3: URGENT 10-SECOND "BLOCK IT!" WINDOW -->
		{#if game.status === 'block_window' && game.blockWindow && session}
			{@const currentAuth = { playerId: session.playerId, playerToken: session.playerToken }}
			<div class="fixed inset-0 z-50 flex items-center justify-center bg-red-950/95 p-4">
				<div class="w-full max-w-sm rounded-3xl border-4 border-red-400 bg-slate-950 p-6 text-center shadow-2xl">
					<div class="text-5xl">{pack.startOver.icon}</div>
					<h3 class="mt-2 text-3xl font-black text-red-400">{pack.ui.blockWindowTitle}</h3>
					<div class="mt-3 font-mono text-5xl font-black text-amber-300">
						{(blockMsLeft / 1000).toFixed(1)}s
					</div>

					{#if canIBlock}
						<p class="mt-3 text-sm text-white/85">
							You have a <span class="font-bold text-amber-300">Block Start Over</span> card and
							{me.prizeBadges} {me.prizeBadges === 1 ? pack.ui.prizeBadgeSingular : pack.ui.prizeBadgePlural}!
						</p>
						<button
							type="button"
							disabled={busy}
							onclick={() =>
								runAction(() => apiUsePowerUp(code, 'block_start_over', null, currentAuth))}
							class="mt-5 w-full animate-pulse cursor-pointer rounded-2xl bg-gradient-to-r from-red-500 via-rose-500 to-amber-500 px-6 py-6 text-3xl font-black tracking-wider text-white shadow-2xl ring-4 ring-amber-300 active:scale-95 disabled:opacity-50"
						>
							{busy ? 'BLOCKING…' : `${pack.powerUps.block_start_over.icon} ${pack.ui.blockWindowCta}`}
						</button>
					{:else}
						<p class="mt-4 rounded-2xl bg-white/10 p-4 text-sm text-red-100/85">
							{#if me.stocking.includes('block_start_over') && me.prizeBadges < 1}
								You hold Block Start Over, but you need at least 1 Prize Badge to activate it!
							{:else}
								Hold tight! Waiting to see if anyone blocks the Start Over reset…
							{/if}
						</p>
					{/if}
				</div>
			</div>
		{/if}
	{/if}

	<DebugHud
		open={debugOpen}
		{code}
		role="player"
		{busy}
		{pendingFlipIndex}
		gameStatus={game?.status ?? null}
		turnPhase={game?.turnPhase ?? null}
		gameUpdatedAt={game?.updatedAt ?? null}
		onClose={() => {
			manualDebugOpen = false;
			debugDismissed = true;
		}}
		onResetBusy={() => {
			busy = false;
			pendingFlipIndex = null;
			feedbackError = '';
		}}
	/>
</div>
