import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/public';

// Quick deploy check: confirms server runs and which Node/Firebase/runtime mode it uses.
export async function GET() {
	return json(
		{
			ok: true,
			node: process.version,
			region: process.env.AWS_REGION ?? process.env.CLOUD_RUN_REGION ?? null,
			service: process.env.K_SERVICE ?? null,
			revision: process.env.K_REVISION ?? null,
			firebaseProject: env.PUBLIC_FIREBASE_PROJECT_ID ?? null,
			emulator: env.PUBLIC_FIREBASE_USE_EMULATOR === 'true',
			at: new Date().toISOString()
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
}
