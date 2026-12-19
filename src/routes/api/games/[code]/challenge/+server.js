import { json } from '@sveltejs/kit';
import { errorResponse, readAuthHeaders, resolveRoomChallenge } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const body = await request.json();
		const { hostToken } = readAuthHeaders(request);
		const result = await resolveRoomChallenge(params.code, body?.outcome, hostToken);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
