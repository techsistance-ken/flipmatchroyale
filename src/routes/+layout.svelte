<script>
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';
	import { navigating, updated } from '$app/state';
	import { beforeNavigate } from '$app/navigation';

	let { children } = $props();

	// Deploy skew: each Netlify deploy removes the previous build's JS chunks, so a tab
	// opened before a deploy can't load code for the next page (clicks seem to do nothing,
	// then the page hard-reloads). SvelteKit polls /_app/version.json (see `version` in
	// vite.config.js); once a new version is detected, turn the next in-app navigation into
	// a normal full page load so it picks up the new build cleanly.
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) location.href = to.url.href;
	});
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

<!-- Instant feedback while the next page's load functions run on the server. -->
{#if navigating.to}
	<div class="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden" role="progressbar" aria-label="Loading">
		<div class="nav-progress h-full w-1/3 bg-current opacity-70"></div>
	</div>
{/if}

{@render children()}

<style>
	.nav-progress {
		animation: nav-progress 1s ease-in-out infinite;
	}
	@keyframes nav-progress {
		from { transform: translateX(-100%); }
		to { transform: translateX(300%); }
	}
</style>
