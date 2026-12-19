import { json } from '@sveltejs/kit';
import { errorResponse, readAuthHeaders, useRoomPowerUp } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const body = await request.json();
		const auth = readAuthHeaders(request);
		const result = await useRoomPowerUp(
			params.code,
			body?.powerUpType,
			body?.targetPlayerId ?? null,
			auth
		);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
