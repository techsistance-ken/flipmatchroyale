<script>
	import QRCode from 'qrcode';

	/**
	 * @typedef {{ value: string, size?: number, label?: string }} Props
	 */

	/** @type {Props} */
	let { value, size = 240, label = 'Scan QR code to join game' } = $props();

	let dataUrl = $state('');
	let failed = $state(false);

	$effect(() => {
		const target = value;
		if (!target) return;
		let cancelled = false;
		QRCode.toDataURL(target, {
			width: size,
			margin: 2,
			errorCorrectionLevel: 'M',
			color: { dark: '#0f172a', light: '#ffffff' }
		})
			.then((/** @type {string} */ url) => {
				if (!cancelled) {
					dataUrl = url;
					failed = false;
				}
			})
			.catch(() => {
				if (!cancelled) failed = true;
			});
		return () => {
			cancelled = true;
		};
	});
</script>

{#if dataUrl}
	<img
		src={dataUrl}
		alt={label}
		width={size}
		height={size}
		class="rounded-2xl bg-white p-2 shadow-xl ring-4 ring-amber-400/40"
	/>
{:else if failed}
	<div
		class="flex items-center justify-center rounded-2xl bg-white/10 p-6 text-center text-sm text-amber-200"
		style="width: {size}px; height: {size}px;"
	>
		QR unavailable — enter room code manually
	</div>
{:else}
	<div
		class="animate-pulse rounded-2xl bg-white/15"
		style="width: {size}px; height: {size}px;"
		aria-label="Generating QR code"
	></div>
{/if}
