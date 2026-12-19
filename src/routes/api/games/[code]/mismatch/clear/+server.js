import { json } from '@sveltejs/kit';
import { clearRoomMismatch, errorResponse, readAuthHeaders } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const auth = readAuthHeaders(request);
		const result = await clearRoomMismatch(params.code, auth);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
