import { json } from '@sveltejs/kit';
import { errorResponse, getPublicRoomState } from '$lib/server/gameStore.js';

/**
 * Read-only same-origin fetch of public `games/{code}` state.
 * Fallback when direct browser -> `firestore.googleapis.com` streams stall
 * on corporate networks, iCloud Private Relay, or after iOS sleep.
 * @type {import('./$types').RequestHandler}
 */
export async function GET({ params }) {
	try {
		const state = await getPublicRoomState(params.code);
		if (!state) {
			return json(
				{ error: `Room "${params.code}" not found` },
				{ status: 404, headers: { 'cache-control': 'no-store' } }
			);
		}
		return json({ state }, { headers: { 'cache-control': 'no-store' } });
	} catch (err) {
		return errorResponse(err);
	}
}
