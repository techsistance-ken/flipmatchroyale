import { json } from '@sveltejs/kit';
import { errorResponse, readAuthHeaders, startRoomGame } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const { hostToken } = readAuthHeaders(request);
		const result = await startRoomGame(params.code, hostToken);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
