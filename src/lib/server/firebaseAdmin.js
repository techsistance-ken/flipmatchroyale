// Server-side Firebase (bypasses security rules). Only import from +server.js / +page.server.js.
import { initializeApp, getApps, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';

function init() {
	if (getApps().length) return getApps()[0];
	const projectId = publicEnv.PUBLIC_FIREBASE_PROJECT_ID;
	const storageBucket = publicEnv.PUBLIC_FIREBASE_STORAGE_BUCKET;
	if (env.FIRESTORE_EMULATOR_HOST) {
		// Emulator: firebase-admin reads *_EMULATOR_HOST from process.env and needs no credentials.
		for (const k of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
			if (env[k]) process.env[k] = env[k];
		}
		return initializeApp({ projectId, storageBucket });
	}
	if (env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
		// Explicit service account key (e.g. non-GCP host env var).
		const sa = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'));
		return initializeApp({ credential: cert(sa), projectId: sa.project_id, storageBucket });
	}
	// Cloud Run / GCP native: Application Default Credentials via attached service account (zero key files).
	return initializeApp({ credential: applicationDefault(), projectId, storageBucket });
}

const app = init();
export const adminDb = getFirestore(app);
export const adminStorage = getStorage(app);
export const adminAuth = getAuth(app);
