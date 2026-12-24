<script>
	import { POWER_UP_TYPES } from '$lib/themes/index.js';

	/** @typedef {import('$lib/themes/index.js').ThemePack} ThemePack */

	/**
	 * @type {{
	 *   open: boolean,
	 *   pack: ThemePack,
	 *   onClose: () => void
	 * }}
	 */
	let { open, pack, onClose } = $props();

	const SLIDES = [
		{ id: 'basics', label: '1. Memory & Flipping' },
		{ id: 'challenges', label: '2. Action Cards' },
		{ id: 'stocking', label: '3. Stocking Power-Ups' },
		{ id: 'landmines', label: '4. Landmines' },
		{ id: 'start_over', label: '5. Start Over' }
	];

	let step = $state(0);

	// Reset to Slide 1 each time the walkthrough opens
	$effect(() => {
		if (open) {
			step = 0;
		}
	});

	function prev() {
		if (step > 0) step -= 1;
	}

	function next() {
		if (step < SLIDES.length - 1) {
			step += 1;
		} else {
			onClose();
		}
	}

	/** @param {KeyboardEvent} e */
	function handleKeydown(e) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			onClose();
		} else if (e.key === 'ArrowRight' || e.key === ' ') {
			e.preventDefault();
			next();
		} else if (e.key === 'ArrowLeft') {
			e.preventDefault();
			prev();
		}
	}

	let samplePrize = $derived(pack.prizePairs[0] ?? { icon: '🎄', label: 'Golden Ornament' });
	let samplePrize2 = $derived(pack.prizePairs[1] ?? { icon: '🍬', label: 'Candy Cane' });
	let samplePrize3 = $derived(pack.prizePairs[2] ?? { icon: '🍪', label: 'Gingerbread Man' });
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-2.5 sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-label="How to Play Flip Match Royale"
	>
		<div
			class="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border-2 border-amber-400/45 bg-slate-950 text-white shadow-2xl"
			style="background: radial-gradient(circle at top, {pack.ui.themeTokens.bgVia}, {pack.ui.themeTokens.bgFrom} 60%, {pack.ui.themeTokens.bgTo});"
		>
			<!-- Top Bar: Title + Clickable Slide Tabs + Close -->
			<header class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-slate-950/75 px-4 py-2.5 xl:px-6 xl:py-3.5">
				<div class="flex items-center gap-2">
					<span class="text-xl xl:text-2xl">{pack.ui.prizeBadgeIcon}</span>
					<div>
						<div class="text-[10px] font-black tracking-widest text-amber-300 uppercase xl:text-xs">
							How to Play · {pack.name}
						</div>
						<div class="text-xs font-bold text-white/75 xl:text-sm">
							Slide {step + 1} of {SLIDES.length}
						</div>
					</div>
				</div>

				<nav class="flex flex-wrap items-center gap-1 xl:gap-1.5" aria-label="Walkthrough slides">
					{#each SLIDES as s, idx (s.id)}
						<button
							type="button"
							onclick={() => (step = idx)}
							class="cursor-pointer rounded-full px-2.5 py-1 text-[10px] font-extrabold transition xl:px-3 xl:py-1.5 xl:text-xs
								{idx === step
									? 'bg-amber-400 text-slate-950 shadow'
									: 'bg-white/10 text-white/75 hover:bg-white/20'}"
						>
							{s.label}
						</button>
					{/each}
				</nav>

				<button
					type="button"
					onclick={onClose}
					class="cursor-pointer rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white/85 hover:bg-white/20"
				>
					Close ✕
				</button>
			</header>

			<!-- Slide Body -->
			<div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 xl:px-8 xl:py-6">
				{#if step === 0}
					<!-- SLIDE 1: MEMORY BASICS + TWO-TAP FLIP + PRIZE BADGES -->
					<div class="mx-auto flex max-w-4xl flex-col gap-4 xl:gap-6">
						<div class="text-center">
							<h2 class="text-2xl font-black text-white sm:text-3xl xl:text-5xl">
								Memory Match — Win {pack.ui.prizeBadgePlural}!
							</h2>
							<p class="mx-auto mt-1.5 max-w-2xl text-xs text-emerald-100/85 sm:text-sm xl:text-lg">
								On your turn, flip <span class="font-extrabold text-amber-300">2 tiles</span> on your phone. Match a pair to score
								<span class="font-extrabold text-emerald-300">+1 {pack.ui.prizeBadgeIcon} {pack.ui.prizeBadgeSingular}</span>!
							</p>
						</div>

						<!-- Visual Two-Tap & Match Demo using actual game tile graphics -->
						<div class="grid gap-3 md:grid-cols-3 xl:gap-5">
							<!-- Step 1: Tap Once to Aim -->
							<div class="flex flex-col items-center rounded-2xl border border-white/15 bg-slate-950/65 p-3.5 text-center xl:p-5">
								<div class="text-[10px] font-black tracking-widest text-amber-300 uppercase xl:text-xs">
									Step 1 · Select
								</div>
								<div class="mt-3 flex items-center justify-center gap-3">
									<!-- Actual Face-Down Tile -->
									<div class="relative flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-amber-400/60 bg-gradient-to-br from-rose-700 via-rose-800 to-red-950 text-amber-100 shadow-md xl:h-24 xl:w-24">
										<span class="absolute top-1 left-1.5 font-mono text-[10px] font-bold text-amber-200/85">7</span>
										<span class="text-2xl xl:text-3xl">{pack.ui.tileBackIcon}</span>
									</div>
									<span class="text-xl font-black text-amber-300">→</span>
									<!-- Actual Armed Tile -->
									<div class="relative flex h-20 w-20 scale-105 flex-col items-center justify-center rounded-xl border-2 border-yellow-300 bg-gradient-to-br from-amber-500 via-rose-600 to-red-800 text-white shadow-lg ring-4 ring-yellow-300/80 xl:h-24 xl:w-24">
										<span class="absolute top-1 left-1.5 font-mono text-[10px] font-bold text-yellow-100">7</span>
										<span class="text-sm font-black tracking-wide text-yellow-100 uppercase xl:text-base">TAP!</span>
									</div>
								</div>
								<p class="mt-3 text-xs font-semibold text-white/85 xl:text-sm">
									Tap a tile once to <span class="text-yellow-300">select/aim</span> it, then <span class="text-yellow-300">tap it again</span> to flip!
								</p>
							</div>

							<!-- Step 2: Match a Pair -->
							<div class="flex flex-col items-center rounded-2xl border border-emerald-400/35 bg-slate-950/65 p-3.5 text-center xl:p-5">
								<div class="text-[10px] font-black tracking-widest text-emerald-300 uppercase xl:text-xs">
									Step 2 · Match 2 Tiles
								</div>
								<div class="mt-3 flex items-center justify-center gap-2.5">
									<div class="relative flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-emerald-400/75 bg-gradient-to-br from-emerald-900/95 to-emerald-950 p-1 text-center text-emerald-50 ring-2 ring-emerald-400/50 xl:h-24 xl:w-24">
										<span class="absolute top-1 left-1.5 font-mono text-[9px] font-bold opacity-60">7</span>
										<span class="absolute top-1 right-1.5 text-[10px] font-bold text-emerald-300">✓</span>
										<span class="text-2xl xl:text-3xl">{samplePrize.icon}</span>
										<span class="mt-0.5 line-clamp-1 text-[9px] font-semibold xl:text-[10px]">{samplePrize.label}</span>
									</div>
									<div class="relative flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-emerald-400/75 bg-gradient-to-br from-emerald-900/95 to-emerald-950 p-1 text-center text-emerald-50 ring-2 ring-emerald-400/50 xl:h-24 xl:w-24">
										<span class="absolute top-1 left-1.5 font-mono text-[9px] font-bold opacity-60">22</span>
										<span class="absolute top-1 right-1.5 text-[10px] font-bold text-emerald-300">✓</span>
										<span class="text-2xl xl:text-3xl">{samplePrize.icon}</span>
										<span class="mt-0.5 line-clamp-1 text-[9px] font-semibold xl:text-[10px]">{samplePrize.label}</span>
									</div>
								</div>
								<p class="mt-3 text-xs font-semibold text-white/85 xl:text-sm">
									Match any of the <span class="text-emerald-300">12 Prize Pairs</span> to earn a <span class="text-amber-300">{pack.ui.prizeBadgeIcon} {pack.ui.prizeBadgeSingular}</span>!
								</p>
							</div>

							<!-- Step 3: Win Prizes -->
							<div class="flex flex-col items-center justify-between rounded-2xl border border-amber-400/35 bg-slate-950/65 p-3.5 text-center xl:p-5">
								<div class="text-[10px] font-black tracking-widest text-amber-300 uppercase xl:text-xs">
									Step 3 · Collect Prizes
								</div>
								<div class="mt-3 flex flex-col items-center gap-2">
									<div class="rounded-2xl bg-amber-500/20 px-4 py-2 font-mono text-2xl font-black text-amber-300 ring-1 ring-amber-400/50 xl:text-3xl">
										{pack.ui.prizeBadgeIcon} +1
									</div>
									<div class="flex items-center gap-1.5 text-lg opacity-90">
										<span>{samplePrize.icon}</span>
										<span>{samplePrize2.icon}</span>
										<span>{samplePrize3.icon}</span>
									</div>
								</div>
								<p class="mt-3 text-xs font-semibold text-white/85 xl:text-sm">
									Mismatch? Both flip back face-down so everyone can memorize them! Game ends when all 12 pairs are found.
								</p>
							</div>
						</div>

						<!-- Twist Teaser -->
						<div class="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-rose-400/40 bg-rose-950/45 px-4 py-3 text-center text-xs font-bold text-rose-100 xl:text-base">
							<span class="rounded-full bg-rose-500/30 px-2.5 py-0.5 text-[10px] font-black tracking-widest text-amber-200 uppercase xl:text-xs">
								The Twist!
							</span>
							<span>
								Hidden among the 38 tiles are
								<span class="text-amber-300">6 Action Cards</span>,
								<span class="text-rose-300">6 Landmines</span>, and
								<span class="text-red-400">2 Start Over Tiles</span>!
							</span>
						</div>
					</div>
				{:else if step === 1}
					<!-- SLIDE 2: ALL 6 ACTION / CHALLENGE CARDS -->
					<div class="mx-auto flex max-w-4xl flex-col gap-3.5 xl:gap-5">
						<div class="text-center">
							<div class="inline-block rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-0.5 text-[10px] font-black tracking-widest text-amber-300 uppercase xl:text-xs">
								Twist #1 · 6 Gold Tiles on the Board
							</div>
							<h2 class="mt-1 text-2xl font-black text-white sm:text-3xl xl:text-4xl">
								Action / Challenge Cards
							</h2>
							<p class="mx-auto mt-1 max-w-2xl text-xs text-amber-100/85 sm:text-sm xl:text-base">
								Flip one and do the live challenge!
								<span class="font-extrabold text-emerald-300">✅ Success</span> = earn a random Power-Up for {pack.ui.inventoryLabel} &amp; keep your turn.
								<span class="font-extrabold text-rose-300">❌ Fail</span> = your turn ends.
							</p>
						</div>

						<div class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:gap-4">
							{#each pack.challenges as chal, idx (chal.id)}
								<div class="relative flex flex-col items-center rounded-2xl border-2 border-amber-400 bg-gradient-to-br from-amber-900/95 to-amber-950 p-3 text-center text-amber-50 shadow-lg ring-1 ring-amber-300/40 xl:p-4">
									<span class="absolute top-1.5 left-2 font-mono text-[10px] font-bold text-amber-200/60">
										#{idx + 1}
									</span>
									<div class="text-3xl xl:text-4xl">{chal.icon}</div>
									<div class="mt-1.5 text-sm font-black text-white xl:text-base">{chal.title}</div>
									<p class="mt-1 text-[11px] leading-snug text-amber-100/85 xl:text-xs">
										{chal.prompt}
									</p>
								</div>
							{/each}
						</div>
					</div>
				{:else if step === 2}
					<!-- SLIDE 3: STOCKING POWER-UPS -->
					<div class="mx-auto flex max-w-4xl flex-col gap-4 xl:gap-6">
						<div class="text-center">
							<div class="inline-block rounded-full border border-emerald-400/50 bg-emerald-500/20 px-3 py-0.5 text-[10px] font-black tracking-widest text-emerald-300 uppercase xl:text-xs">
								Action Card Rewards
							</div>
							<h2 class="mt-1 text-2xl font-black text-white sm:text-3xl xl:text-4xl">
								{pack.ui.inventoryIcon} What You Can Win in {pack.ui.inventoryLabel}
							</h2>
							<p class="mx-auto mt-1 max-w-2xl text-xs text-emerald-100/80 sm:text-sm xl:text-base">
								Every time you nail an Action Card, one of these 4 Power-Ups drops into {pack.ui.inventoryLabel} on your phone:
							</p>
						</div>

						<div class="grid gap-3 md:grid-cols-2 xl:gap-4">
							{#each POWER_UP_TYPES as key (key)}
								{@const meta = pack.powerUps[key]}
								{@const isManual = key === 'extra_turn' || key === 'steal_prize'}
								<div class="flex items-start gap-3.5 rounded-2xl border border-amber-400/35 bg-slate-950/75 p-4 shadow-xl xl:p-5">
									<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-3xl xl:h-16 xl:w-16 xl:text-4xl">
										{meta.icon}
									</div>
									<div class="min-w-0 flex-1">
										<div class="flex flex-wrap items-center justify-between gap-2">
											<h3 class="text-base font-black text-white xl:text-xl">{meta.name}</h3>
											{#if isManual}
												<span class="rounded-lg bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950 uppercase">
													Tap "Use" on Your Turn
												</span>
											{:else}
												<span class="rounded-lg border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200 uppercase">
													Auto-Prompt
												</span>
											{/if}
										</div>
										<p class="mt-1.5 text-xs leading-relaxed text-white/80 xl:text-sm">
											{meta.description}
										</p>
									</div>
								</div>
							{/each}
						</div>
					</div>
				{:else if step === 3}
					<!-- SLIDE 4: ALL 6 LANDMINES -->
					<div class="mx-auto flex max-w-4xl flex-col gap-3.5 xl:gap-5">
						<div class="text-center">
							<div class="inline-block rounded-full border border-rose-400/50 bg-rose-500/20 px-3 py-0.5 text-[10px] font-black tracking-widest text-rose-300 uppercase xl:text-xs">
								Twist #2 · 6 Red Tiles on the Board
							</div>
							<h2 class="mt-1 text-2xl font-black text-white sm:text-3xl xl:text-4xl">
								Watch Out for Landmines!
							</h2>
							<p class="mx-auto mt-1 max-w-2xl text-xs text-rose-100/85 sm:text-sm xl:text-base">
								Flip one and chaos strikes immediately — ending your turn (unless you use a
								<span class="font-extrabold text-sky-300">{pack.powerUps.mulligan.icon} Mulligan</span>!).
								If a prize Landmine isn't actionable yet, it swaps safely with an unflipped Prize!
							</p>
						</div>

						<div class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:gap-4">
							{#each pack.landmines as mine, idx (mine.id)}
								<div class="relative flex flex-col items-center rounded-2xl border-2 border-rose-500 bg-gradient-to-br from-rose-900/95 to-rose-950 p-3 text-center text-rose-50 shadow-lg ring-1 ring-rose-400/40 xl:p-4">
									<span class="absolute top-1.5 left-2 font-mono text-[10px] font-bold text-rose-200/60">
										#{idx + 1}
									</span>
									<div class="text-3xl xl:text-4xl">{mine.icon}</div>
									<div class="mt-1.5 text-sm font-black text-white xl:text-base">{mine.title}</div>
									<p class="mt-1 text-[11px] leading-snug text-rose-100/85 xl:text-xs">
										{mine.description}
									</p>
								</div>
							{/each}
						</div>
					</div>
				{:else}
					<!-- SLIDE 5: START OVER PAIR -->
					<div class="mx-auto flex max-w-4xl flex-col gap-4 xl:gap-6">
						<div class="text-center">
							<div class="inline-block rounded-full border border-red-400/60 bg-red-500/20 px-3 py-0.5 text-[10px] font-black tracking-widest text-red-300 uppercase xl:text-xs">
								Final Twist · 1 Dangerous Pair (2 Tiles)
							</div>
							<h2 class="mt-1 text-2xl font-black text-white sm:text-3xl xl:text-4xl">
								{pack.startOver.icon} The "{pack.startOver.title}" Tiles!
							</h2>
							<p class="mx-auto mt-1 max-w-2xl text-xs text-red-100/85 sm:text-sm xl:text-base">
								There are <span class="font-extrabold text-white">2 matching {pack.startOver.title} tiles</span> hiding on the board.
								What happens when someone matches both depends on how many Prize Pairs are left:
							</p>
						</div>

						<div class="grid gap-4 md:grid-cols-2 xl:gap-6">
							<!-- Armed (> 3 prize pairs left) -->
							<div class="flex flex-col items-center rounded-3xl border-2 border-red-500 bg-gradient-to-br from-red-950/95 to-slate-950 p-4 text-center shadow-2xl xl:p-6">
								<span class="rounded-full bg-red-500/25 px-3 py-0.5 text-[10px] font-black tracking-widest text-red-300 uppercase xl:text-xs">
									More than 3 Prize Pairs Left
								</span>

								<!-- Actual Red Start Over Pair Tiles -->
								<div class="mt-3 flex items-center justify-center gap-3">
									{#each [14, 31] as num (num)}
										<div class="relative flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-red-500 bg-gradient-to-br from-red-900/95 to-red-950 p-1 text-red-50 shadow-lg ring-2 ring-amber-300 xl:h-24 xl:w-24">
											<span class="absolute top-1 left-1.5 font-mono text-[9px] font-bold opacity-60">{num}</span>
											<span class="text-2xl xl:text-3xl">{pack.startOver.icon}</span>
											<span class="mt-0.5 rounded bg-red-600/85 px-1 text-[9px] font-black tracking-wider uppercase">
												RESET!
											</span>
										</div>
									{/each}
								</div>

								<h3 class="mt-3 text-lg font-black text-red-400 xl:text-2xl">
									{pack.ui.blockWindowTitle}
								</h3>
								<p class="mt-1.5 text-xs leading-relaxed text-red-100/90 xl:text-sm">
									{pack.startOver.resetDescription}
								</p>
								<div class="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-[11px] font-bold text-amber-200 xl:text-xs">
									{pack.powerUps.block_start_over.icon} Anyone with <span class="text-white">{pack.powerUps.block_start_over.name}</span> + 1+ {pack.ui.prizeBadgeIcon} has <span class="text-white">10 seconds</span> to slam <span class="text-amber-300">{pack.ui.blockWindowCta}</span>!
								</div>
							</div>

							<!-- Safe Mystery Prize (<= 3 prize pairs left) -->
							<div class="flex flex-col items-center rounded-3xl border-2 border-yellow-300/80 bg-gradient-to-br from-yellow-900/50 via-amber-950/90 to-slate-950 p-4 text-center shadow-2xl xl:p-6">
								<span class="rounded-full bg-yellow-400/20 px-3 py-0.5 text-[10px] font-black tracking-widest text-yellow-200 uppercase xl:text-xs">
									3 or Fewer Prize Pairs Left
								</span>

								<!-- Actual Gold Mystery Prize Pair Tiles -->
								<div class="mt-3 flex items-center justify-center gap-3">
									{#each [14, 31] as num (num)}
										<div class="relative flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-yellow-300 bg-gradient-to-br from-yellow-800/95 to-amber-950 p-1 text-yellow-50 shadow-lg ring-2 ring-emerald-400/60 xl:h-24 xl:w-24">
											<span class="absolute top-1 left-1.5 font-mono text-[9px] font-bold opacity-60">{num}</span>
											<span class="absolute top-1 right-1.5 text-[10px] font-bold text-emerald-300">✓</span>
											<span class="text-2xl xl:text-3xl">{pack.startOver.mysteryPrizeIcon}</span>
											<span class="mt-0.5 line-clamp-1 text-[8px] font-bold xl:text-[9px]">Mystery Prize</span>
										</div>
									{/each}
								</div>

								<h3 class="mt-3 text-lg font-black text-yellow-300 xl:text-2xl">
									{pack.startOver.mysteryPrizeTitle}!
								</h3>
								<p class="mt-1.5 text-xs leading-relaxed text-amber-100/90 xl:text-sm">
									{pack.startOver.mysteryPrizeDescription}
								</p>
								<div class="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-[11px] font-bold text-emerald-200 xl:text-xs">
									No late-game heartbreak — once you're down to the final 3 pairs, matching them is pure bonus!
								</div>
							</div>
						</div>
					</div>
				{/if}
			</div>

			<!-- Bottom Navigation Footer -->
			<footer class="flex shrink-0 items-center justify-between gap-3 border-t border-white/15 bg-slate-950/80 px-4 py-3 xl:px-6 xl:py-4">
				<button
					type="button"
					disabled={step === 0}
					onclick={prev}
					class="cursor-pointer rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35 xl:px-5 xl:py-2.5 xl:text-sm"
				>
					← Back
				</button>

				<div class="hidden text-[11px] text-white/50 sm:block">
					Tip: Use ← / → arrow keys on the Host laptop to advance slides
				</div>

				<button
					type="button"
					onclick={next}
					class="cursor-pointer rounded-xl bg-gradient-to-r from-emerald-500 to-amber-400 px-5 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:brightness-110 xl:px-6 xl:py-2.5 xl:text-sm"
				>
					{#if step < SLIDES.length - 1}
						Next: {SLIDES[step + 1].label.replace(/^\d+\.\s*/, '')} →
					{:else}
						Got It — Let's Play! {pack.ui.prizeBadgeIcon}
					{/if}
				</button>
			</footer>
		</div>
	</div>
{/if}
