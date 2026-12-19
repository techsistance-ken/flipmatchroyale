import { json } from '@sveltejs/kit';
import { errorResponse, joinRoom } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ params, request }) {
	try {
		const body = await request.json();
		const joined = await joinRoom(params.code, String(body?.name ?? ''));
		return json(joined, { status: 201 });
	} catch (err) {
		return errorResponse(err);
	}
}
