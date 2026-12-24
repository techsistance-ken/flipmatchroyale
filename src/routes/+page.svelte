<script>
	import { goto } from '$app/navigation';
	import { DEFAULT_THEME_PACK_ID, getThemePack, listThemePacks } from '$lib/themes/index.js';
	import {
		apiCreateGame,
		apiJoinGame,
		saveHostSession,
		savePlayerSession
	} from '$lib/client/gameApi.js';
	import HowToPlayModal from '$lib/components/HowToPlayModal.svelte';

	const themePacks = listThemePacks();

	let selectedThemeId = $state(DEFAULT_THEME_PACK_ID);
	let creating = $state(false);
	let createError = $state('');
	let howToPlayOpen = $state(false);

	let joinCode = $state('');
	let playerName = $state('');
	let joining = $state(false);
	let joinError = $state('');

	let previewPack = $derived(getThemePack(selectedThemeId));

	/** @param {SubmitEvent} e */
	async function handleCreateGame(e) {
		e.preventDefault();
		if (creating) return;
		creating = true;
		createError = '';
		try {
			const res = await apiCreateGame(selectedThemeId);
			saveHostSession(res.code, res.hostToken);
			await goto(`/host/${res.code}`);
		} catch (err) {
			createError = err instanceof Error ? err.message : 'Could not create room';
		} finally {
			creating = false;
		}
	}

	/** @param {SubmitEvent} e */
	async function handleJoinGame(e) {
		e.preventDefault();
		if (joining) return;
		const code = joinCode.trim().toUpperCase();
		const name = playerName.trim();
		if (!code || !name) {
			joinError = 'Enter both a room code and your name.';
			return;
		}
		joining = true;
		joinError = '';
		try {
			const res = await apiJoinGame(code, name);
			savePlayerSession(code, {
				playerId: res.playerId,
				playerToken: res.playerToken,
				name
			});
			await goto(`/play/${code}`);
		} catch (err) {
			joinError = err instanceof Error ? err.message : 'Could not join room';
		} finally {
			joining = false;
		}
	}
</script>

<svelte:head>
	<title>Flip Match Royale — {previewPack.name}</title>
</svelte:head>

<div
	class="min-h-screen px-4 py-4 text-white sm:px-6 xl:py-8"
	style="background: radial-gradient(circle at top, {previewPack.ui.themeTokens.bgVia}, {previewPack.ui.themeTokens.bgFrom} 55%, {previewPack.ui.themeTokens.bgTo});"
>
	<div class="mx-auto max-w-5xl">
		<header class="mb-5 text-center xl:mb-10">
			<div
				class="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-400/10 px-3 py-0.5 text-[11px] font-bold tracking-widest text-amber-300 uppercase xl:mb-3 xl:px-4 xl:py-1 xl:text-xs"
			>
				<span>{previewPack.ui.prizeBadgeIcon}</span>
				<span>Real-Time Party Match Game · 6–12 Players</span>
			</div>
			<h1 class="text-3xl font-black tracking-tight text-white xl:text-6xl">
				Flip Match <span class="text-amber-400">Royale</span>
			</h1>
			<p class="mx-auto mt-1.5 max-w-2xl text-xs text-emerald-100/80 xl:mt-3 xl:text-lg">
				Put the board up on the TV, scan the QR code on your phones, and battle across 38 tiles of
				prizes, live party challenges, landmines, and the dreaded Start Over pair.
			</p>
		</header>

		<div class="grid gap-4 md:grid-cols-2 xl:gap-6">
			<!-- Host a Game Card -->
			<section
				class="flex flex-col justify-between rounded-3xl border border-amber-400/30 bg-slate-950/60 p-6 shadow-2xl backdrop-blur-md sm:p-8"
			>
				<div>
					<div class="mb-4 flex items-center gap-3">
						<div
							class="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-600/25 text-2xl ring-1 ring-rose-400/40"
						>
							📺
						</div>
						<div>
							<h2 class="text-2xl font-extrabold">Host Display</h2>
							<p class="text-sm text-emerald-100/70">Open on the laptop or TV via HDMI</p>
						</div>
					</div>

					<form onsubmit={handleCreateGame} class="mt-6 space-y-5">
						<div>
							<label for="theme-pack" class="mb-2 block text-xs font-bold tracking-wider text-amber-300 uppercase">
								JSON Theme Pack
							</label>
							<select
								id="theme-pack"
								bind:value={selectedThemeId}
								class="w-full rounded-xl border border-white/15 bg-slate-900/90 px-4 py-3 text-white focus:border-amber-400 focus:ring-amber-400"
							>
								{#each themePacks as pack (pack.id)}
									<option value={pack.id}>
										{pack.prizeIcon} {pack.name} ({pack.id})
									</option>
								{/each}
							</select>
							{#if previewPack.subtitle}
								<p class="mt-2 text-xs text-emerald-100/65">{previewPack.subtitle}</p>
							{/if}
						</div>

						{#if createError}
							<p class="rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-sm text-rose-200">
								{createError}
							</p>
						{/if}

						<button
							type="submit"
							disabled={creating}
							class="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-rose-600 to-amber-500 px-6 py-4 text-lg font-black text-white shadow-lg shadow-rose-950/50 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
						>
							{creating ? 'Setting up TV Board…' : 'Host New Game →'}
						</button>

						<button
							type="button"
							onclick={() => (howToPlayOpen = true)}
							class="w-full cursor-pointer rounded-2xl border border-amber-400/45 bg-amber-400/10 px-6 py-3 text-sm font-extrabold text-amber-200 transition hover:bg-amber-400/20 active:scale-[0.99]"
						>
							📖 How to Play (TV Walkthrough)
						</button>
					</form>
				</div>

				<div class="mt-6 grid grid-cols-4 gap-2 border-t border-white/10 pt-5 text-center text-xs">
					<div class="rounded-xl bg-white/5 p-2">
						<div class="text-base font-black text-emerald-300">24</div>
						<div class="text-white/65">Prize Tiles</div>
					</div>
					<div class="rounded-xl bg-white/5 p-2">
						<div class="text-base font-black text-amber-300">6</div>
						<div class="text-white/65">Challenges</div>
					</div>
					<div class="rounded-xl bg-white/5 p-2">
						<div class="text-base font-black text-rose-300">6</div>
						<div class="text-white/65">Landmines</div>
					</div>
					<div class="rounded-xl bg-white/5 p-2">
						<div class="text-base font-black text-red-400">2</div>
						<div class="text-white/65">Start Over</div>
					</div>
				</div>
			</section>

			<!-- Join a Game Card -->
			<section
				class="flex flex-col justify-between rounded-3xl border border-emerald-400/30 bg-slate-950/60 p-6 shadow-2xl backdrop-blur-md sm:p-8"
			>
				<div>
					<div class="mb-4 flex items-center gap-3">
						<div
							class="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600/25 text-2xl ring-1 ring-emerald-400/40"
						>
							📱
						</div>
						<div>
							<h2 class="text-2xl font-extrabold">Join on Phone</h2>
							<p class="text-sm text-emerald-100/70">No app install or account needed</p>
						</div>
					</div>

					<form onsubmit={handleJoinGame} class="mt-6 space-y-4">
						<div>
							<label for="room-code" class="mb-1.5 block text-xs font-bold tracking-wider text-emerald-300 uppercase">
								Room Code
							</label>
							<input
								id="room-code"
								type="text"
								maxlength="6"
								autocomplete="off"
								placeholder="e.g. X7K9"
								bind:value={joinCode}
								class="w-full rounded-xl border border-white/15 bg-slate-900/90 px-4 py-3 font-mono text-2xl font-black tracking-[0.25em] text-white uppercase placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-white/35 focus:border-emerald-400 focus:ring-emerald-400"
							/>
						</div>

						<div>
							<label for="player-name" class="mb-1.5 block text-xs font-bold tracking-wider text-emerald-300 uppercase">
								Your Name
							</label>
							<input
								id="player-name"
								type="text"
								maxlength="24"
								autocomplete="nickname"
								placeholder="What should the TV call you?"
								bind:value={playerName}
								class="w-full rounded-xl border border-white/15 bg-slate-900/90 px-4 py-3 text-lg text-white placeholder:text-white/35 focus:border-emerald-400 focus:ring-emerald-400"
							/>
						</div>

						{#if joinError}
							<p class="rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-sm text-rose-200">
								{joinError}
							</p>
						{/if}

						<button
							type="submit"
							disabled={joining}
							class="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-4 text-lg font-black text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
						>
							{joining ? 'Joining Party…' : 'Join Room →'}
						</button>
					</form>
				</div>

				<p class="mt-6 border-t border-white/10 pt-5 text-xs text-emerald-100/60">
					Tip: Scanning the QR code on the Host TV skips typing the room code automatically.
				</p>
			</section>
		</div>
	</div>

	<HowToPlayModal
		open={howToPlayOpen}
		pack={previewPack}
		onClose={() => (howToPlayOpen = false)}
	/>
</div>
