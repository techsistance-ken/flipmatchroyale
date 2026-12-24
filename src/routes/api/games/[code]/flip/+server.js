import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { json } from '@sveltejs/kit';
import { errorResponse, flipRoomTile, readAuthHeaders } from '$lib/server/gameStore.js';

/** @param {number} ms */
function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const body = await request.json();
		const tileIndex = Number(body?.tileIndex);
		const auth = readAuthHeaders(request);

		const hangMs = dev ? Number(env.DEBUG_HANG_MS || 0) : 0;
		const hangPhase = dev ? (env.DEBUG_HANG_PHASE || 'before') : 'before';
		if (dev && hangMs > 0 && hangPhase !== 'after') {
			await sleep(hangMs);
		}

		const result = await flipRoomTile(params.code, tileIndex, auth);

		if (dev && hangMs > 0 && hangPhase === 'after') {
			await sleep(hangMs);
		}

		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
