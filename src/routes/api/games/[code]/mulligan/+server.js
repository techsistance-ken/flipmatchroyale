import { json } from '@sveltejs/kit';
import { errorResponse, readAuthHeaders, resolveRoomMulligan } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const body = await request.json();
		const auth = readAuthHeaders(request);
		const result = await resolveRoomMulligan(params.code, body?.decision, auth);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
