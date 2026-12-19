import { json } from '@sveltejs/kit';
import { DEFAULT_THEME_PACK_ID } from '$lib/themes/index.js';
import { createRoom, errorResponse } from '$lib/server/gameStore.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ request }) {
	try {
		const body = await request.json().catch(() => ({}));
		const themePackId =
			typeof body?.themePackId === 'string' && body.themePackId
				? body.themePackId
				: DEFAULT_THEME_PACK_ID;
		const created = await createRoom(themePackId);
		return json(created, { status: 201 });
	} catch (err) {
		return errorResponse(err);
	}
}
