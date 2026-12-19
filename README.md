# Flip Match Royale

A real-time, two-screen browser party match game built for **6–12 players**. Put the **Host Display** up on a TV or laptop (HDMI, screen share, or Fire TV browser), and everyone else joins on their phones by scanning a QR code—**no app install and no accounts required**.

Built to be **theme-agnostic from Day 1** via pure JSON Theme Packs, shipping with **`holiday-2026` ("North Pole Chaos")** as its first pack.

---

## How It Plays (38-Tile Baseline)

Every game starts with **38 face-down tiles** on the Host TV:

| Tile Type | Count | What Happens |
| :--- | :---: | :--- |
| **Prize Pairs** | **24** *(12 pairs)* | Match two identical tiles to earn **+1 Prize Badge** (distribute physical prizes or scratch-offs at the end!). |
| **Action / Challenge** | **6** | Shows a live party prompt on the Host TV (e.g., *"Finish This Lyric!"*). Host clicks **Success** (awards a random Power-Up to the player's inventory & keeps their turn) or **Fail** (ends turn). |
| **Landmines** | **6** | Immediate chaos: *Pass Prize Right*, *Trade with Leader*, *Shuffle 4 Unflipped*, or *Lose Next Turn*. |
| **"Start Over" Pair** | **2** *(1 pair)* | **With `> 3` Prize Pairs left:** opens a **10-second reactive `"BLOCK IT!"` window** for players holding a *Block Start Over* card with `1+` Prize Badges. If unblocked, triggers a **full hard reset** (all 36 other tiles restored & reshuffled, all Prize Badges reset to `0`, Start Over permanently removed).<br>**With `<= 3` Prize Pairs left:** converts into a **Mystery Prize (`+1` bonus Prize Badge)** instead! |

### Power-Ups (*"Your Stocking"* in `holiday-2026`)
- **Extra Turn** — Play on your turn to take another turn right after.
- **Steal a Prize** — Snatch `1` Prize Badge from any opponent holding `1+` badges.
- **Mulligan** — Negates a 1st- or 2nd-flip Landmine, or retries a mismatch without losing your turn.
- **Block Start Over** — Slam **BLOCK IT!** during the 10-second Start Over window (requires `1+` Prize Badges). Only drops from Challenges while Start Over is still active on the board.

### Party-Friendly UX Touches
- **Two-tap mobile protection:** On phones (`/play/[code]`), tap once to highlight/aim a tile and tap again (or tap **Flip #X!**) to confirm—no accidental fat-finger flips.
- **Optional 3D FX toggle:** GPU-composited CSS 3D card flips, match pop, shuffle wiggle, and landmine shake—toggleable on the fly (`✨ 3D FX: On / Off`) and automatically respects `prefers-reduced-motion`.
- **Auto-reconnect:** Normal phone browsers save session tokens in `localStorage` so screen locks, refreshes, and app switches reconnect straight back to your seat.

---

## Architecture

- **Stack:** SvelteKit 2 + Svelte 5 (runes, JSDoc strict type-checking), Tailwind CSS v4, Google Cloud Firestore / Firebase Web SDK, `@sveltejs/adapter-node` (Google Distroless Node 24 non-root container for Cloud Run), Vitest.
- **Read-Only Browsers / Server-Authoritative Writes:** Browsers subscribe read-only to `games/{code}` via Firestore `onSnapshot`. All mutations run through SvelteKit `+server.js` endpoints using `firebase-admin` transactions.
- **Anti-Peek Board Isolation:** Unflipped tile identities and hashed session tokens live in `gameSecrets/{code}`, which is completely blocked from browser reads and writes in [`firestore.rules`](./firestore.rules).
- **Pure Game Engine:** All game rules live in [`src/lib/game/engine.js`](./src/lib/game/engine.js) with zero UI or database coupling, making rules easy to test and simulate.

See [`SPEC.md`](./SPEC.md) for the full technical and rules specification.

---

## Local Quickstart (Emulator-Only, No Cloud Account Needed)

### Prerequisites
- **Node.js `>= 24.12`**
- **Java 21+** (for the Firebase Firestore emulator)
- **Firebase CLI** (`npm install -g firebase-tools`)

### Run Locally
```bash
git clone https://github.com/techsistance-ken/flipmatchroyale.git
cd flipmatchroyale
cp .env.example .env
npm install
```

Open **two terminal tabs**:

```bash
# Terminal 1 — Start Firebase Emulators (Emulator UI at http://127.0.0.1:4000)
npm run emulators

# Terminal 2 — Start SvelteKit Dev Server (http://localhost:5173)
npm run dev -- --host
```

Open `http://localhost:5173` on your laptop/TV to host a game, then join from extra tabs (or from phones on your LAN / Tailscale—Vite automatically proxies Firestore emulator traffic through port `5173` so phones only need access to one port).

### Verification Commands
```bash
npm run check                        # svelte-kit sync + svelte-check (JSDoc strict)
npx vitest run --project server      # Theme Pack + 38-tile game engine unit tests
npm run build                        # Production SvelteKit Node build (build/index.js)
curl http://localhost:5173/api/health
```

---

## Create Your Own Theme Pack (With Any LLM!)

Themes are pure JSON files under `src/lib/themes/packs/` registered in [`src/lib/themes/index.js`](./src/lib/themes/index.js). No engine changes are needed—just drop in a new JSON pack and register it.

Want to build a custom pack for **Halloween, Birthday, Office Party, Trivia Night, Movie Night, or Family Reunion**? Copy and paste the prompt below into **Claude, Gemini, ChatGPT**, or any coding agent right inside this repo:

````text
I want to add a new JSON Theme Pack to this Flip Match Royale repo.

Theme idea: [DESCRIBE YOUR THEME HERE — e.g., "Retro 90s Arcade", "Spooky Halloween Chaos", "Office Holiday Party", "Kids Birthday Bash"]
Theme ID (kebab-case): [e.g., retro-arcade-2026]
Audience / vibe: [e.g., family-friendly all ages / adult party / coworkers]

Please follow these exact steps:
1. Read `src/lib/themes/packs/holiday-2026.json` and `src/lib/themes/index.js` first to match the exact schema and validation rules.
2. Create `src/lib/themes/packs/<theme-id>.json` with:
   - `id`, `name`, `subtitle`, `version` ("1.0.0")
   - `ui`: custom themed labels (`inventoryLabel`, `inventoryIcon`, `prizeBadgeSingular`, `prizeBadgePlural`, `prizeBadgeIcon`, `tileBackIcon`, `blockWindowTitle`, `blockWindowCta`) and high-contrast dark-mode `themeTokens` (`bgFrom`, `bgVia`, `bgTo`, `surface`, `surfaceBorder`, `accentPrimary`, `accentSecondary`, `accentGold`, `tileBackFrom`, `tileBackTo`, `tileBackBorder`)
   - `prizePairs`: exactly 12 unique items (`id`, `label`, distinct `icon` emoji, `accent` hex color)
   - `challenges`: 6 fun, quick (<20s) live in-room party prompts (`id`, `icon`, `title`, `prompt`) that the Host can easily judge Success or Fail
   - `landmines`: 6 themed chaos tiles (`id`, `icon`, `effect`, `title`, `description`) where `effect` MUST be one of the 4 supported engine codes:
     - `PASS_PRIZE_RIGHT`
     - `TRADE_WITH_LEADER`
     - `SHUFFLE_4_UNFLIPPED`
     - `LOSE_NEXT_TURN`
     (Suggested balanced mix: 2x PASS_PRIZE_RIGHT, 2x SHUFFLE_4_UNFLIPPED, 1x TRADE_WITH_LEADER, 1x LOSE_NEXT_TURN)
   - `startOver`: themed copy for both the hard reset (`icon`, `title`, `subtitle`, `resetDescription`) and the <=3-pairs Mystery Prize conversion (`mysteryPrizeIcon`, `mysteryPrizeTitle`, `mysteryPrizeDescription`)
   - `powerUps`: all 4 required keys (`extra_turn`, `steal_prize`, `mulligan`, `block_start_over`), each with `icon`, `name`, `shortName`, and `description` matching the core rules
3. Import and register the new pack in `REGISTRY` inside `src/lib/themes/index.js`.
4. Run `npm run check` and `npx vitest run --project server` to verify the new theme pack passes `validateThemePack()` and strict type-checking with zero errors.
````

---

## Project Structure

```text
├── firestore.rules                # Public read on games/*; server-only deny on gameSecrets/*
├── SPEC.md                        # Full game design & technical specification
└── src/
    ├── lib/
    │   ├── client/gameApi.js      # Browser API wrappers, localStorage sessions, onSnapshot
    │   ├── components/            # QrCode.svelte, TileBoard.svelte (with optional 3D FX)
    │   ├── firebase/client.js     # Browser Firebase SDK + local emulator / Vite proxy routing
    │   ├── game/                  # Pure 38-tile engine (engine.js, types.js, engine.spec.js)
    │   ├── server/                # firebaseAdmin.js + transactional Firestore gameStore.js
    │   └── themes/                # Theme loader, validator, and JSON Theme Packs
    └── routes/
        ├── +page.svelte           # Landing page (Host new room or Join by code)
        ├── host/[code]/           # Full-screen Host TV Display (QR lobby, board, overlays)
        ├── play/[code]/           # Mobile Player Controller (2-tap board, Stocking, BLOCK IT!)
        └── api/                   # /api/health + /api/games/* server-only mutation routes
```

---

## License

MIT — see [`LICENSE`](./LICENSE).
