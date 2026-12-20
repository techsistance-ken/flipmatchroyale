// Browser-side Firebase. Import from components/pages only (not server code).
import { initializeApp, getApps } from 'firebase/app';
import {
	getFirestore,
	initializeFirestore,
	connectFirestoreEmulator
} from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { env } from '$env/dynamic/public';

const isBrowser = typeof window !== 'undefined';
const userAgent = isBrowser ? navigator.userAgent : '';

/**
 * Detects iOS / iPadOS (all iOS browsers use WebKit, where Firestore WebChannel
 * streaming frequently stalls behind iCloud Private Relay, HTTP/3, or screen sleep).
 */
export const isIOS =
	isBrowser &&
	(/iPad|iPhone|iPod/.test(userAgent) ||
		(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const app =
	getApps()[0] ??
	initializeApp({
		apiKey: env.PUBLIC_FIREBASE_API_KEY,
		authDomain: env.PUBLIC_FIREBASE_AUTH_DOMAIN,
		projectId: env.PUBLIC_FIREBASE_PROJECT_ID,
		storageBucket: env.PUBLIC_FIREBASE_STORAGE_BUCKET,
		appId: env.PUBLIC_FIREBASE_APP_ID
	});

/**
 * On iOS WebKit, force HTTP long-polling with a short timeout so updates never
 * stall on buffered WebChannel streams. (Cannot be passed in Node/SSR.)
 */
function createFirestore() {
	if (isIOS) {
		try {
			return initializeFirestore(app, {
				experimentalForceLongPolling: true,
				experimentalLongPollingOptions: { timeoutSeconds: 15 }
			});
		} catch {
			// Already initialized (e.g. Vite HMR)
		}
	}
	return getFirestore(app);
}

export const db = createFirestore();
export const storage = getStorage(app);

if (env.PUBLIC_FIREBASE_USE_EMULATOR === 'true') {
	const configuredHost = env.PUBLIC_FIREBASE_EMULATOR_HOST || '127.0.0.1';
	const browserHost = isBrowser ? window.location.hostname : '';
	const isRemoteClient =
		isBrowser && browserHost !== '' && browserHost !== 'localhost' && browserHost !== '127.0.0.1';
	const browserPort =
		isBrowser && window.location.port
			? Number(window.location.port)
			: isBrowser && window.location.protocol === 'https:'
				? 443
				: 80;

	const fsHost = isRemoteClient ? browserHost : configuredHost;
	// Remote clients (phones over Tailscale/LAN) tunnel Firestore through Vite's dev proxy port
	// so they don't need port 8080 forwarded separately.
	const fsPort = isRemoteClient ? browserPort : 8080;

	try {
		connectFirestoreEmulator(db, fsHost, fsPort);
		connectStorageEmulator(storage, isRemoteClient ? browserHost : configuredHost, 9199);
	} catch {
		// Already connected (e.g. module re-evaluated by Vite HMR).
	}
}

export { app };
