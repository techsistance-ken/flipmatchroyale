# flipmatchroyale

## Stack
- SvelteKit 2 + Svelte 5 (runes), JavaScript with JSDoc types (`jsconfig.json`)
- Tailwind CSS v4 via `@tailwindcss/vite` (theme in `src/routes/layout.css`)
- Firebase: Firestore + Storage. Browser uses `src/lib/firebase/client.js` (read-only by rules);
  server routes use `src/lib/server/firebaseAdmin.js` (firebase-admin, bypasses rules)
- Hosting: Google Cloud Run via `@sveltejs/adapter-node` and distroless `Dockerfile` (`gcr.io/distroless/nodejs24-debian13:nonroot`), deployed via keyless GitHub Actions WIF (`.github/workflows/deploy.yml`); `firebaseAdmin.js` uses Cloud Run ADC natively (no exported service-account JSON keys).
- Vitest (unit + browser component tests)

## Local dev
```
npm run emulators   # terminal 1: Firestore/Storage/Auth emulators, UI at http://127.0.0.1:4000
npm run dev         # terminal 2: http://localhost:5173
```
`.env` points at the `demo-flipmatchroyale` emulator project, so no cloud login is needed.
Emulator data persists in `.emulator-data/` (gitignored).

## Checks
`npm run check`, `npm test`, `npm run build`. Deployed health check: `/api/health`.

## Conventions
- Mobile-first layouts.
- Responsiveness: the root layout shows a progress bar while `navigating.to` is set, and does a full
  reload on the next navigation after a new deploy (`updated.current`, polled every 60s via
  `version.pollInterval`). Keep server `load` functions fast: run independent queries with
  `Promise.all`, and avoid per-request DB calls in `hooks.server.js`.
- Give buttons that submit `use:enhance` forms a pending state (disable plus a label change) so taps register.
- All writes go through server routes; Firestore/Storage rules deny browser writes.
- Secrets only in Netlify env vars; `PUBLIC_*` vars are bundled into the client.
