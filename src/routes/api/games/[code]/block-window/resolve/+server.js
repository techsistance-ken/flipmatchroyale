import { json } from '@sveltejs/kit';
import {
	errorResponse,
	readAuthHeaders,
	resolveRoomBlockWindow
} from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const auth = readAuthHeaders(request);
		const result = await resolveRoomBlockWindow(params.code, auth);
		return json(result);
	} catch (err) {
		return errorResponse(err);
	}
}
