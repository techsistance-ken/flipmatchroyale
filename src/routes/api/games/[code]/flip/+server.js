import { json } from '@sveltejs/kit';
import { errorResponse, flipRoomTile, readAuthHeaders } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const body = await request.json();
		const tileIndex = Number(body?.tileIndex);
		const auth = readAuthHeaders(request);
		const result = await flipRoomTile(params.code, tileIndex, auth);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
