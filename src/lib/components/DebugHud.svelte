<script>
	import { isIOS } from '$lib/firebase/client.js';
	import { clearDebugLog, getDebugSnapshot } from '$lib/client/debugLog.js';
	import { requestGameRefresh } from '$lib/client/gameApi.js';

	/**
	 * @type {{
	 *   open: boolean,
	 *   code: string,
	 *   role: 'player' | 'host',
	 *   busy: boolean,
	 *   pendingFlipIndex?: number | null,
	 *   gameStatus?: string | null,
	 *   turnPhase?: string | null,
	 *   gameUpdatedAt?: number | null,
	 *   onClose: () => void,
	 *   onResetBusy?: () => void
	 * }}
	 */
	let {
		open,
		code,
		role,
		busy,
		pendingFlipIndex = null,
		gameStatus = null,
		turnPhase = null,
		gameUpdatedAt = null,
		onClose,
		onResetBusy
	} = $props();

	let minimized = $state(false);
	let copied = $state(false);
	let nowMs = $state(Date.now());
	let snap = $state(getDebugSnapshot());

	$effect(() => {
		if (!open) return;
		snap = getDebugSnapshot();
		nowMs = Date.now();
		const interval = setInterval(() => {
			snap = getDebugSnapshot();
			nowMs = Date.now();
		}, 500);
		return () => clearInterval(interval);
	});

	/**
	 * @param {number | null | undefined} ts
	 */
	function fmtAge(ts) {
		if (!ts) return 'never';
		const sec = Math.max(0, (nowMs - ts) / 1000);
		return `${sec.toFixed(1)}s ago`;
	}

	/**
	 * @param {number} ts
	 */
	function fmtClock(ts) {
		const d = new Date(ts);
		return d.toISOString().slice(11, 23);
	}

	async function copyReport() {
		const payload = {
			capturedAt: new Date().toISOString(),
			code,
			role,
			isIOS,
			userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
			ui: { busy, pendingFlipIndex, gameStatus, turnPhase, gameUpdatedAt },
			diagnostics: getDebugSnapshot()
		};
		try {
			await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 1800);
		} catch {
			copied = false;
		}
	}
</script>

{#if open}
	<div class="fixed right-2 bottom-2 z-[60] max-w-[94vw] font-mono text-[11px] text-slate-100">
		{#if minimized}
			<button
				type="button"
				onclick={() => (minimized = false)}
				class="cursor-pointer rounded-full border border-amber-400/60 bg-slate-950/95 px-3 py-1.5 font-bold text-amber-300 shadow-xl"
			>
				🛠 Debug {busy ? '· BUSY' : ''} · {fmtAge(snap.lastSnapshotAt)}
			</button>
		{:else}
			<div class="w-[340px] max-w-[94vw] rounded-2xl border border-amber-400/50 bg-slate-950/95 p-3 shadow-2xl">
				<div class="mb-2 flex items-center justify-between gap-2 border-b border-white/10 pb-1.5">
					<div class="font-bold text-amber-300">
						🛠 FMR Debug · {code} ({role})
					</div>
					<div class="flex items-center gap-1">
						<button
							type="button"
							onclick={() => (minimized = true)}
							class="cursor-pointer rounded bg-white/10 px-1.5 py-0.5 text-[10px] hover:bg-white/20"
						>
							_
						</button>
						<button
							type="button"
							onclick={onClose}
							class="cursor-pointer rounded bg-white/10 px-1.5 py-0.5 text-[10px] hover:bg-white/20"
						>
							✕
						</button>
					</div>
				</div>

				<div class="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
					<div>iOS: <span class="font-bold text-white">{isIOS ? 'yes' : 'no'}</span></div>
					<div>
						Net:
						<span class="font-bold {snap.online ? 'text-emerald-300' : 'text-rose-400'}">
							{snap.online ? 'online' : 'offline'}
						</span>
					</div>
					<div>Vis: <span class="font-bold text-white">{snap.visibility ?? '?'}</span></div>
					<div>
						Busy:
						<span class="font-bold {busy ? 'text-rose-400' : 'text-emerald-300'}">
							{busy ? 'TRUE' : 'false'}
						</span>
					</div>
					<div>
						Snap:
						<span class="font-bold text-white">{fmtAge(snap.lastSnapshotAt)}</span>
					</div>
					<div>
						Cache:
						<span class="font-bold text-white">
							{snap.lastSnapshotFromCache === null ? '—' : String(snap.lastSnapshotFromCache)}
						</span>
					</div>
					<div>Sync: <span class="font-bold text-sky-300">{snap.lastSyncSource ?? '—'}</span></div>
					<div>
						HTTP mode:
						<span class="font-bold {snap.httpFallbackUntil > nowMs ? 'text-amber-300' : 'text-white/60'}">
							{snap.httpFallbackUntil > nowMs
								? `${Math.ceil((snap.httpFallbackUntil - nowMs) / 1000)}s`
								: 'off'}
						</span>
					</div>
					<div>
						State:
						<span class="font-bold text-white">{gameStatus ?? '—'}/{turnPhase ?? '—'}</span>
					</div>
					<div>
						Pending:
						<span class="font-bold text-white">
							{pendingFlipIndex !== null ? `#${pendingFlipIndex + 1}` : 'none'}
						</span>
					</div>
				</div>

				{#if snap.inFlightPost}
					<div class="mt-2 rounded bg-amber-500/20 px-2 py-1 text-[10px] text-amber-200">
						POST in-flight: {snap.inFlightPost.path} ({fmtAge(snap.inFlightPost.startedAt)})
					</div>
				{:else if snap.lastPost}
					<div class="mt-2 rounded bg-white/5 px-2 py-1 text-[10px] text-white/80">
						Last POST: {snap.lastPost.path} →
						<span class={snap.lastPost.ok ? 'text-emerald-300' : 'text-rose-400'}>
							{snap.lastPost.ok ? `${snap.lastPost.status}` : snap.lastPost.error}
						</span>
						({snap.lastPost.ms}ms, {fmtAge(snap.lastPost.at)})
					</div>
				{/if}

				{#if snap.inFlightRefresh}
					<div class="mt-1 rounded bg-sky-500/20 px-2 py-1 text-[10px] text-sky-200">
						Refresh in-flight: {snap.inFlightRefresh.source} ({snap.inFlightRefresh.reason}, {fmtAge(snap.inFlightRefresh.startedAt)})
					</div>
				{/if}

				{#if snap.lastError}
					<div class="mt-1 rounded bg-rose-950/90 px-2 py-1 text-[10px] text-rose-200">
						Err ({fmtAge(snap.lastError.at)}): {snap.lastError.message}
					</div>
				{/if}

				<div class="mt-2 flex flex-wrap gap-1.5">
					<button
						type="button"
						onclick={() => requestGameRefresh(code, 'manual_debug')}
						class="cursor-pointer rounded bg-sky-500/25 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/40"
					>
						Force Sync
					</button>
					{#if onResetBusy}
						<button
							type="button"
							onclick={onResetBusy}
							class="cursor-pointer rounded bg-rose-500/25 px-2 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-500/40"
						>
							Reset Busy
						</button>
					{/if}
					<button
						type="button"
						onclick={copyReport}
						class="cursor-pointer rounded bg-amber-400/25 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-400/40"
					>
						{copied ? 'Copied!' : 'Copy Log'}
					</button>
					<button
						type="button"
						onclick={() => {
							clearDebugLog();
							snap = getDebugSnapshot();
						}}
						class="cursor-pointer rounded bg-white/10 px-2 py-1 text-[10px] text-white/70 hover:bg-white/20"
					>
						Clear
					</button>
				</div>

				<div class="mt-2 max-h-36 overflow-y-auto rounded bg-black/50 p-1.5 text-[9.5px] leading-tight">
					{#if snap.events.length === 0}
						<div class="text-white/40">No events recorded yet.</div>
					{:else}
						{#each [...snap.events].reverse().slice(0, 20) as evt, idx (`${evt.at}-${idx}`)}
							<div class="truncate border-b border-white/5 py-0.5 text-white/80">
								<span class="text-white/40">{fmtClock(evt.at)}</span>
								<span class="ml-1 font-bold text-amber-300">{evt.kind}</span>
								<span class="ml-1">{evt.detail}</span>
							</div>
						{/each}
					{/if}
				</div>
			</div>
		{/if}
	</div>
{/if}
