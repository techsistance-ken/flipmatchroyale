import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/public';

// Quick deploy check: confirms functions run and which Node/Firebase mode they use.
export async function GET() {
	return json(
		{
			ok: true,
			node: process.version,
			region: process.env.AWS_REGION ?? null,
			firebaseProject: env.PUBLIC_FIREBASE_PROJECT_ID ?? null,
			emulator: env.PUBLIC_FIREBASE_USE_EMULATOR === 'true',
			at: new Date().toISOString()
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
}
