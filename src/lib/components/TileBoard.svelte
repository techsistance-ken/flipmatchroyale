<script>
	/**
	 * @typedef {import('$lib/game/types.js').PublicTile} PublicTile
	 * @typedef {import('$lib/themes/index.js').ThemePack} ThemePack
	 */

	/**
	 * @type {{
	 *   tiles: PublicTile[],
	 *   pack: ThemePack,
	 *   canFlip: boolean,
	 *   busy?: boolean,
	 *   compact?: boolean,
	 *   tvFit?: boolean,
	 *   fx3d?: boolean,
	 *   selectedIndex?: number | null,
	 *   pendingIndex?: number | null,
	 *   highlightedIndices?: number[],
	 *   onFlip: (index: number) => void
	 * }}
	 */
	let {
		tiles,
		pack,
		canFlip,
		busy = false,
		compact = false,
		tvFit = false,
		fx3d = true,
		selectedIndex = null,
		pendingIndex = null,
		highlightedIndices = [],
		onFlip
	} = $props();

	let highlightSet = $derived(new Set(highlightedIndices));

	/**
	 * Remembers the last publicly revealed face per tile index so the front face
	 * stays visible during the 520ms 3D flip-back animation on a mismatch.
	 * @type {Record<number, { kind: PublicTile['kind'], payload: PublicTile['payload'] }>}
	 */
	let lastFace = $state({});

	$effect(() => {
		for (const tile of tiles) {
			if ((tile.state === 'flipped' || tile.state === 'matched') && tile.payload) {
				const prev = lastFace[tile.index];
				if (prev?.payload?.id !== tile.payload.id || prev?.kind !== tile.kind || prev?.payload?.mysteryPrize !== tile.payload.mysteryPrize) {
					lastFace[tile.index] = { kind: tile.kind, payload: tile.payload };
				}
			}
		}
	});

	/**
	 * @param {PublicTile['kind']} kind
	 * @param {PublicTile['payload']} payload
	 */
	function revealedStyle(kind, payload) {
		if (kind === 'prize') {
			return 'border-emerald-400/75 bg-gradient-to-br from-emerald-900/95 to-emerald-950 text-emerald-50';
		}
		if (kind === 'challenge') {
			return 'border-amber-400 bg-gradient-to-br from-amber-900/95 to-amber-950 text-amber-50';
		}
		if (kind === 'landmine') {
			return 'border-rose-500 bg-gradient-to-br from-rose-900/95 to-rose-950 text-rose-50';
		}
		if (kind === 'start_over') {
			return payload?.mysteryPrize
				? 'border-yellow-300 bg-gradient-to-br from-yellow-800/95 to-amber-950 text-yellow-50'
				: 'border-red-500 bg-gradient-to-br from-red-900/95 to-red-950 text-red-50';
		}
		return 'border-white/20 bg-slate-900 text-white';
	}
	/**
	 * Stamp label shown on used-up (removed) tiles.
	 * @param {PublicTile['kind']} kind
	 */
	function removedStamp(kind) {
		if (kind === 'challenge') return 'DONE';
		if (kind === 'landmine') return 'USED';
		if (kind === 'start_over') return 'GONE';
		return 'USED';
	}
</script>

<div
	class={compact
		? 'grid grid-cols-5 gap-1.5 sm:grid-cols-6'
		: tvFit
			? 'grid grid-cols-5 gap-1.5 sm:grid-cols-7 md:h-full md:grid-cols-8 md:grid-rows-5 md:gap-1.5 xl:gap-2.5'
			: 'grid grid-cols-5 gap-2 sm:grid-cols-7 lg:grid-cols-8 xl:grid-cols-10'}
>
	{#each tiles as tile (tile.index)}
		{@const isHidden = tile.state === 'hidden'}
		{@const isRemoved = tile.state === 'removed'}
		{@const isMatched = tile.state === 'matched'}
		{@const isFlipped = tile.state === 'flipped'}
		{@const isRevealed = isFlipped || isMatched}
		{@const isHighlighted = highlightSet.has(tile.index)}
		{@const isPending = isHidden && pendingIndex === tile.index}
		{@const isArmed = isHidden && !isPending && selectedIndex === tile.index}
		{@const clickable = isHidden && canFlip && !busy}
		{@const faceKind = isRevealed ? tile.kind : (lastFace[tile.index]?.kind ?? null)}
		{@const facePayload = isRevealed ? tile.payload : (lastFace[tile.index]?.payload ?? null)}

		{#if fx3d}
			<!-- 3D FLIP CARD MODE (GPU-composited transform + opacity only) -->
			<button
				type="button"
				disabled={!clickable}
				onclick={() => clickable && onFlip(tile.index)}
				aria-label={isHidden
					? `Tile ${tile.index + 1}, face down`
					: isRemoved
						? `Tile ${tile.index + 1}, removed`
						: `Tile ${tile.index + 1}, ${tile.payload?.label ?? tile.kind}`}
				class="group relative block w-full bg-transparent p-0 text-left select-none
					{compact ? 'aspect-square' : tvFit ? 'aspect-square md:aspect-auto md:h-full' : 'aspect-[4/5]'}
					{clickable ? 'cursor-pointer' : 'cursor-default'}
					{isHighlighted ? 'tile-wiggle' : ''}"
			>
				{#if isRemoved}
					<div
						class="relative flex h-full w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-white/15 bg-slate-950/60 text-center transition-opacity duration-300
							{compact ? 'p-1' : tvFit ? 'p-1 xl:p-2' : 'p-2'}"
					>
						<span
							class="absolute top-0.5 left-1 font-mono font-bold {compact
								? 'text-[9px]'
								: 'text-[10px]'} text-white/30"
						>
							{tile.index + 1}
						</span>
						{#if tile.payload}
							{#if !compact}
								<span
									class="absolute top-0.5 right-1 rounded bg-white/10 px-1 py-0.5 text-[8px] font-black tracking-wider text-white/55 uppercase"
								>
									{removedStamp(tile.kind)}
								</span>
							{/if}
							<span
								class="opacity-45 grayscale {compact
									? 'text-lg'
									: tvFit
										? 'text-lg xl:text-3xl'
										: 'text-xl lg:text-3xl'}"
								aria-hidden="true"
							>
								{tile.payload.icon ?? '✨'}
							</span>
							{#if !compact}
								<span
									class="mt-0.5 line-clamp-2 leading-tight font-semibold text-white/40 line-through {tvFit
										? 'text-[8px] xl:text-[11px]'
										: 'text-[10px]'}"
								>
									{tile.payload.label ?? tile.payload.title ?? ''}
								</span>
							{:else}
								<span class="text-[8px] font-black tracking-wider text-white/35 uppercase">
									{removedStamp(tile.kind)}
								</span>
							{/if}
						{:else}
							<span class="font-mono text-xs text-white/30">{tile.index + 1}</span>
						{/if}
					</div>
				{:else}
					<div class="tile-scene h-full w-full">
						<div
							class="tile-inner h-full w-full
								{compact ? 'tile-inner-fast' : ''}
								{isPending ? 'tile-pending-flip' : ''}
								{isRevealed ? 'is-revealed' : ''}
								{isMatched ? 'tile-matched-pop' : ''}
								{clickable ? 'tile-hoverable' : ''}"
						>
							<!-- BACK FACE (face-down) -->
							<div
								class="tile-face tile-back flex flex-col items-center justify-center rounded-xl border-2 text-center
									{compact ? 'p-1' : tvFit ? 'p-1 xl:p-2' : 'p-2'}
									{isPending
										? 'border-emerald-300 bg-gradient-to-br from-emerald-500 via-amber-500 to-rose-600 text-white shadow-lg ring-4 ring-emerald-300/80'
										: isArmed
											? 'scale-105 border-yellow-300 bg-gradient-to-br from-amber-500 via-rose-600 to-red-800 text-white shadow-lg ring-4 ring-yellow-300/80'
											: clickable
												? 'border-amber-400/60 bg-gradient-to-br from-rose-700 via-rose-800 to-red-950 text-amber-100 shadow-md group-hover:border-amber-300'
												: 'border-amber-500/25 bg-gradient-to-br from-rose-900/85 to-red-950/90 text-amber-200/70'}
									{isHighlighted ? 'ring-2 ring-sky-400' : ''}"
							>
								<span
									class="absolute top-0.5 left-1 font-mono font-bold {compact
										? 'text-[10px]'
										: tvFit
											? 'text-[10px] xl:text-xs'
											: 'text-xs'} {isArmed || isPending ? 'text-yellow-100' : 'text-amber-200/85'}"
								>
									{tile.index + 1}
								</span>
								{#if isPending}
									<span class="animate-spin text-base" aria-hidden="true">✦</span>
								{:else if isArmed}
									<span class="text-xs font-black tracking-wide uppercase text-yellow-100">
										TAP!
									</span>
								{:else}
									<span class={compact ? 'text-lg' : tvFit ? 'text-xl xl:text-3xl' : 'text-2xl lg:text-3xl'} aria-hidden="true">
										{pack.ui.tileBackIcon}
									</span>
								{/if}
								{#if !compact}
									<span
										class="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-tr from-transparent via-white/5 to-white/15 opacity-60"
										aria-hidden="true"
									></span>
								{/if}
							</div>

							<!-- FRONT FACE (revealed) -->
							<div
								class="tile-face tile-front flex flex-col items-center justify-center rounded-xl border-2 text-center
									{compact ? 'p-1' : tvFit ? 'p-1 xl:p-2' : 'p-2'}
									{revealedStyle(faceKind, facePayload)}
									{isMatched
										? 'opacity-70 ring-1 ring-emerald-400/50'
										: 'shadow-lg ring-2 ring-amber-300'}"
							>
								<span
									class="absolute top-0.5 left-1 font-mono font-bold {compact
										? 'text-[9px]'
										: 'text-[10px]'} opacity-60"
								>
									{tile.index + 1}
								</span>
								{#if isMatched}
									<span
										class="absolute top-0.5 right-1 text-[10px] font-bold text-emerald-300"
										title="Matched"
									>
										✓
									</span>
								{/if}
								<span class={compact ? 'text-xl' : tvFit ? 'text-xl xl:text-4xl' : 'text-2xl lg:text-4xl'} aria-hidden="true">
									{facePayload?.icon ?? '✨'}
								</span>
								{#if !compact}
									<span
										class="mt-0.5 line-clamp-2 leading-tight font-semibold {tvFit
											? 'text-[9px] xl:text-xs'
											: 'text-[11px] lg:text-xs'}"
									>
										{facePayload?.label ?? facePayload?.title ?? ''}
									</span>
								{/if}
								{#if isFlipped && faceKind === 'start_over'}
									<span
										class="mt-0.5 rounded bg-red-600/85 px-1 text-[9px] font-black tracking-wider uppercase"
									>
										RESET!
									</span>
								{/if}
							</div>
						</div>
					</div>
				{/if}
			</button>
		{:else}
			<!-- FLAT INSTANT MODE (3D FX Off / Reduced Motion) -->
			<button
				type="button"
				disabled={!clickable}
				onclick={() => clickable && onFlip(tile.index)}
				aria-label={isHidden
					? `Tile ${tile.index + 1}, face down`
					: isRemoved
						? `Tile ${tile.index + 1}, removed`
						: `Tile ${tile.index + 1}, ${tile.payload?.label ?? tile.kind}`}
				class="relative flex flex-col items-center justify-center rounded-xl border-2 text-center select-none
					{compact ? 'aspect-square p-1' : tvFit ? 'aspect-square p-1 md:aspect-auto md:h-full xl:p-2' : 'aspect-[4/5] p-2'}
					{isRemoved
						? 'border-dashed border-white/15 bg-slate-950/60'
						: isHidden
							? isPending
								? 'animate-pulse border-emerald-300 bg-gradient-to-br from-emerald-500 to-amber-500 text-white ring-4 ring-emerald-300/80'
								: isArmed
									? 'cursor-pointer scale-105 border-yellow-300 bg-gradient-to-br from-amber-500 to-rose-700 text-white ring-4 ring-yellow-300/80'
									: clickable
										? 'cursor-pointer border-amber-400/50 bg-gradient-to-br from-rose-800 to-red-950 text-amber-100 hover:border-amber-300'
										: 'cursor-default border-amber-500/25 bg-gradient-to-br from-rose-900/80 to-red-950/80 text-amber-200/70'
							: isMatched
								? `${revealedStyle(tile.kind, tile.payload)} opacity-65 ring-1 ring-emerald-400/40`
								: `${revealedStyle(tile.kind, tile.payload)} ring-2 ring-amber-300`}
					{isHighlighted ? 'ring-2 ring-sky-400' : ''}"
			>
				{#if isRemoved}
					<span
						class="absolute top-0.5 left-1 font-mono font-bold {compact
							? 'text-[9px]'
							: 'text-[10px]'} text-white/30"
					>
						{tile.index + 1}
					</span>
					{#if tile.payload}
						{#if !compact}
							<span
								class="absolute top-0.5 right-1 rounded bg-white/10 px-1 py-0.5 text-[8px] font-black tracking-wider text-white/55 uppercase"
							>
								{removedStamp(tile.kind)}
							</span>
						{/if}
						<span
							class="opacity-45 grayscale {compact
								? 'text-lg'
								: tvFit
									? 'text-lg xl:text-3xl'
									: 'text-xl lg:text-3xl'}"
							aria-hidden="true"
						>
							{tile.payload.icon ?? '✨'}
						</span>
						{#if !compact}
							<span
								class="mt-0.5 line-clamp-2 leading-tight font-semibold text-white/40 line-through {tvFit
									? 'text-[8px] xl:text-[11px]'
									: 'text-[10px]'}"
							>
								{tile.payload.label ?? tile.payload.title ?? ''}
							</span>
						{:else}
							<span class="text-[8px] font-black tracking-wider text-white/35 uppercase">
								{removedStamp(tile.kind)}
							</span>
						{/if}
					{:else}
						<span class="font-mono text-xs text-white/30">{tile.index + 1}</span>
					{/if}
				{:else if isHidden}
					<span
						class="absolute top-1 left-1.5 font-mono font-bold {compact
							? 'text-[10px]'
							: 'text-xs'} {isArmed || isPending ? 'text-yellow-100' : 'text-amber-200/80'}"
					>
						{tile.index + 1}
					</span>
					{#if isPending}
						<span class="animate-spin text-base" aria-hidden="true">✦</span>
					{:else if isArmed}
						<span class="text-xs font-black tracking-wide uppercase text-yellow-100">TAP!</span>
					{:else}
						<span class={compact ? 'text-lg' : 'text-2xl lg:text-3xl'} aria-hidden="true">
							{pack.ui.tileBackIcon}
						</span>
					{/if}
				{:else}
					<span
						class="absolute top-1 left-1.5 font-mono font-bold {compact
							? 'text-[9px]'
							: 'text-[11px]'} opacity-60"
					>
						{tile.index + 1}
					</span>
					{#if isMatched}
						<span
							class="absolute top-1 right-1 text-[10px] font-bold text-emerald-300"
							title="Matched"
						>
							✓
						</span>
					{/if}
					<span class={compact ? 'text-xl' : 'text-2xl lg:text-4xl'} aria-hidden="true">
						{tile.payload?.icon ?? '✨'}
					</span>
					{#if !compact}
						<span class="mt-1 line-clamp-2 text-[11px] leading-tight font-semibold lg:text-xs">
							{tile.payload?.label ?? tile.payload?.title ?? ''}
						</span>
					{/if}
					{#if isFlipped && tile.kind === 'start_over'}
						<span
							class="mt-0.5 rounded bg-red-600/80 px-1 text-[9px] font-black tracking-wider uppercase"
						>
							RESET!
						</span>
					{/if}
				{/if}
			</button>
		{/if}
	{/each}
</div>

<style>
	.tile-scene {
		perspective: 580px;
		-webkit-perspective: 580px;
	}

	.tile-inner {
		position: relative;
		transform-style: preserve-3d;
		-webkit-transform-style: preserve-3d;
		transition: transform 720ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	.tile-inner-fast {
		transition-duration: 380ms;
	}

	.tile-pending-flip {
		transform: rotateY(32deg) scale(1.06);
	}

	@media (hover: hover) and (pointer: fine) {
		.tile-scene:hover .tile-hoverable:not(.is-revealed) {
			transform: translateY(-5px) rotateX(12deg) rotateY(-10deg) scale(1.03);
		}
	}

	.tile-scene:active .tile-hoverable:not(.is-revealed) {
		transform: scale(0.95);
	}

	.tile-inner.is-revealed {
		transform: rotateY(180deg);
	}

	.tile-face {
		position: absolute;
		inset: 0;
		backface-visibility: hidden;
		-webkit-backface-visibility: hidden;
	}

	.tile-front {
		transform: rotateY(180deg);
	}

	.tile-matched-pop {
		animation: match-pop 450ms cubic-bezier(0.22, 1, 0.36, 1) 700ms;
	}

	.tile-wiggle {
		animation: shuffle-wiggle 620ms ease-in-out 2;
	}

	@keyframes match-pop {
		0% {
			transform: rotateY(180deg) scale(1);
		}
		50% {
			transform: rotateY(180deg) scale(1.1);
		}
		100% {
			transform: rotateY(180deg) scale(1);
		}
	}

	@keyframes shuffle-wiggle {
		0%,
		100% {
			transform: rotateZ(0deg) scale(1);
		}
		25% {
			transform: rotateZ(-5deg) scale(1.05);
		}
		50% {
			transform: rotateZ(5deg) scale(1.06);
		}
		75% {
			transform: rotateZ(-3deg) scale(1.03);
		}
	}
</style>
