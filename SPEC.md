# Flip Match Royale — Game & Technical Specification

> **Project**: `flipmatchroyale`
> **Stack**: SvelteKit 2 + Svelte 5 (runes, JSDoc) · Tailwind CSS v4 · Firebase Firestore/Storage (emulator-only `demo-flipmatchroyale`) · Netlify Adapter · Vitest
> **Status**: Scaffolded & verified locally (`/api/health` OK). No remote GitHub, Netlify, or Firebase resources provisioned yet.

---

## 1. Product Vision & Experience

**Flip Match Royale** is a real-time, browser-based party match game designed for **~6–12 players** in the same room (or on a video call).

- **Two-Screen Party Flow**:
  - **Host Display (Laptop / TV via HDMI or screen share)**: The shared centerpiece. Displays the live 38-tile board, room join QR code & short code, active player indicator, live Prize Badge leaderboard, Action/Challenge prompts, Landmine chaos animations, the 10-second `"BLOCK IT!"` countdown, and Host arbitration controls (e.g., Challenge **Success / Fail**, start game, turn override/kick if someone drops).
  - **Player Controller (Phones)**: Players join by scanning the QR code on the Host Display and entering a display name—**no app install, no accounts, and no login**. Shows whose turn it is, lets the active player pick tiles (or tap their phone controller), displays their Prize Badges and Power-Ups (**"Your Stocking"**), and surfaces reactive prompts (e.g., **Mulligan** prompt, **Steal a Prize** target picker, and the urgent 10-second **"BLOCK IT!"** button).
- **Theme-Agnostic from Day 1**:
  - All copy, terminology, artwork/icons, palette tokens, challenge prompts, and flavor text are loaded from **JSON Theme Packs**.
  - First pack: **`holiday-2026`** (**"North Pole Chaos"**).

---

## 2. Core Game Rules (38-Tile Baseline)

A standard game starts with **38 face-down tiles** shuffled randomly on the board:

| Tile Category | Count | Mechanics |
| :--- | :---: | :--- |
| **Prize Pairs** | **24** (12 pairs) | Match two identical Prize tiles to claim the pair and earn **+1 Prize Badge** (physical prizes are distributed at the end of the game based on badges). |
| **Action / Challenge** | **6** (singletons) | Flipping immediately displays a live party prompt on the Host TV (e.g., *"Finish This Lyric!"*). The Host clicks **Success** or **Fail**. **Success** awards a random Power-Up to the player's Stocking; **Fail** immediately ends the player's turn. |
| **Landmines** | **6** (singletons) | Immediate chaos effects upon flip (unless negated by a **Mulligan**). Examples: *Pass Prize Right*, *Trade with Leader*, *Shuffle 4 Unflipped*, *Lose Next Turn*. |
| **"Start Over" Pair** | **2** (1 pair) | High-stakes endgame/chaos pair whose effect depends on how many Prize Pairs remain unmatched (see §2.1). |
| **Total** | **38** | — |

### 2.1 "Start Over" Pair Rules

The **Start Over** pair behaves differently depending on `remainingPrizePairs` at the moment the second Start Over tile is matched:

1. **More than 3 Prize Pairs remaining (`remainingPrizePairs > 3`) — Reset Trigger + Block Window**:
   - Opens a **10-second reactive `"BLOCK IT!"` window** across the Host TV and all eligible player phones.
   - **Eligibility to Block**: A player must:
     1. Hold at least one **Block Start Over** Power-Up in their Stocking, **AND**
     2. Have **`1+` Prize Badges**.
   - **If Blocked** (first valid server-accepted block within 10s wins):
     - Consumes that player's **Block Start Over** Power-Up.
     - Cancels the hard reset, announces the blocker on the Host TV, removes the Start Over pair from play, and continues the game.
   - **If Unblocked** (10s window expires with no block, or no eligible player holds a Block card):
     - Triggers a **Full Hard Reset**:
       - All non-reset tiles (**12 Prize Pairs + 6 Action/Challenge + 6 Landmines = 36 tiles**) are restored face-down and reshuffled.
       - All players' **Prize Badges** are reset to **`0`**.
       - The **Start Over pair (2 tiles) is permanently removed** from the board for the remainder of the game (board now has 36 active tiles; prevents infinite resets).
       - **Block Start Over** is removed from the Power-Up drop pool (see §3).

2. **3 or fewer Prize Pairs remaining (`remainingPrizePairs <= 3`) — Mystery Prize Conversion**:
   - Does **not** trigger a reset or block window.
   - Converts into a **Mystery Prize**: immediately awards **`+1` bonus Prize Badge** to the player who matched the pair and resolves both tiles.

### 2.2 Action / Challenge Tiles

- Single-tile triggers: flipping an Action/Challenge tile pauses normal matching and displays the challenge card prominently on the Host TV.
- Host arbitrates using two buttons: **Success** or **Fail**.
  - **Success**: Awards 1 random Power-Up from the currently eligible drop pool to the active player's Stocking (inventory) and marks the tile resolved.
  - **Fail**: Marks the tile resolved (or returns per pack/house rule; default: resolved/consumed so challenges don't stall the board) and immediately ends the active player's turn.
- If flipped on **Flip 2** after a Prize or Start Over tile on Flip 1, Flip 1 returns face-down after resolution (unless Mulligan or turn-continuation rule applies—to be finalized in the Turn Engine spec).

### 2.3 Landmines

- Single-tile triggers causing immediate chaos when flipped (on Flip 1 or Flip 2).
- Core deterministic server-side Landmine effect types (skinned per Theme Pack):
  - `PASS_PRIZE_RIGHT`: Active player passes 1 Prize Badge to the next player in turn order (no-op if active player has 0 badges).
  - `TRADE_WITH_LEADER`: Active player swaps Prize Badge counts with the current sole leader (or a randomly/host-chosen tied leader; no-op if active player is already sole leader).
  - `SHUFFLE_4_UNFLIPPED`: Randomly permutes the positions of 4 currently face-down tiles on the board (with animation cues on Host TV).
  - `LOSE_NEXT_TURN`: Marks the active player to skip their next turn.
  - *(Extensible via effect registry for additional pack-defined chaos tiles while keeping 6 total Landmines in the 38-tile baseline.)*
- If the active player holds a **Mulligan**, they are prompted before the Landmine resolves to either **Use Mulligan** (negate the Landmine) or **Accept Chaos**.

### 2.4 Win / Game End Condition

- The game ends when all **12 Prize Pairs** have been matched.
- Host TV transitions to the final **Prize Distribution / Podium** screen summarizing each player's Prize Badges (including any Mystery Prize bonus) so the host can hand out physical prizes.

---

## 3. Power-Ups ("Your Stocking")

Power-Ups are earned by succeeding on **Action / Challenge** tiles and stored in each player's inventory (labeled **"Your Stocking"** in `holiday-2026`).

| Power-Up ID | Default Label (`holiday-2026`) | Timing | Effect & Rules |
| :--- | :--- | :--- | :--- |
| `extra_turn` | **Extra Turn** | Playable on your turn (or auto-queued when triggered) | Grants an additional consecutive turn after the current turn completes. |
| `steal_prize` | **Steal a Prize** | Playable on your turn | Player chooses an opponent with `1+` Prize Badges and steals `1` Prize Badge from them. |
| `mulligan` | **Mulligan** | Reactive during your turn | Either **negates a 1st- or 2nd-flip Landmine** OR **retries a mismatch** (re-hides the mismatched flip(s) and lets the player continue without ending their turn). |
| `block_start_over` | **Block Start Over** | Reactive during 10s `"BLOCK IT!"` window | Cancels a triggered Start Over hard reset. Usable **only if the holder has `1+` Prize Badges**. **Drop Pool Rule**: ONLY eligible to drop while the Start Over pair is still active on the board (i.e., not yet matched/removed and `remainingPrizePairs > 3` or Start Over still active—never drops after Start Over is permanently removed). |

---

## 4. Theme-Agnostic JSON Theme Packs

Theme Packs are pure JSON definitions (with optional static/Storage asset URLs) stored under e.g. `src/lib/themes/<packId>.json` (and loadable by pack ID at game creation).

### 4.1 First Pack: `holiday-2026` ("North Pole Chaos")
- **ID**: `holiday-2026`
- **Display Name**: `North Pole Chaos`
- **Terminology Overrides**:
  - Inventory label: `"Your Stocking"`
  - Badge label: `"Prize Badge"` / `"Prize Badges"`
  - Reset pair label: `"Start Over"` (`"Grinch Reset"` / `"North Pole Meltdown"` flavor)
  - Block CTA: `"BLOCK IT!"`

### 4.2 JSON Theme Pack Schema (Draft Contract)

```json
{
  "id": "holiday-2026",
  "name": "North Pole Chaos",
  "version": "1.0.0",
  "ui": {
    "inventoryLabel": "Your Stocking",
    "prizeBadgeSingular": "Prize Badge",
    "prizeBadgePlural": "Prize Badges",
    "blockWindowCta": "BLOCK IT!",
    "themeTokens": {
      "bgPrimary": "#0b1d1a",
      "accentPrimary": "#e11d48",
      "accentGold": "#f59e0b",
      "cardBackStyle": "festive-plaid"
    }
  },
  "prizePairs": [
    { "id": "prize-01", "label": "Golden Ornament", "icon": "🎄", "imageUrl": null }
  ],
  "challenges": [
    { "id": "chal-01", "title": "Finish This Lyric!", "prompt": "Sing the next line of a classic holiday song." }
  ],
  "landmines": [
    { "id": "mine-01", "effect": "PASS_PRIZE_RIGHT", "title": "Re-Gift Express", "description": "Pass 1 Prize Badge to the player on your right!" }
  ],
  "startOver": {
    "title": "Start Over",
    "resetDescription": "North Pole Chaos! All prizes reset unless someone blocks it!",
    "mysteryPrizeTitle": "Santa's Mystery Bonus",
    "mysteryPrizeDescription": "Too close to the finish! Claim +1 bonus Prize Badge instead."
  },
  "powerUps": {
    "extra_turn": { "name": "Extra Turn", "description": "Take another turn right after this one." },
    "steal_prize": { "name": "Steal a Prize", "description": "Take 1 Prize Badge from another player." },
    "mulligan": { "name": "Mulligan", "description": "Negate a 1st- or 2nd-flip Landmine or retry a mismatch." },
    "block_start_over": { "name": "Block Start Over", "description": "Cancel a Start Over reset (requires 1+ Prize Badges)." }
  }
}
```

Validation rules (enforced via Vitest unit tests):
- Exactly `>= 12` `prizePairs`, `>= 6` `challenges`, `>= 6` `landmines` (sampled or exact 12/6/6 for the 38-tile baseline).
- Every `landmines[].effect` maps to a registered server-side handler.
- All 4 `powerUps` keys (`extra_turn`, `steal_prize`, `mulligan`, `block_start_over`) are defined.

---

## 5. Architecture & Technical Guardrails

### 5.1 Stack & Repo Layout
- **Framework**: SvelteKit 2 + Svelte 5 runes, JavaScript with JSDoc (`jsconfig.json`, verified via `npm run check`).
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`, `@tailwindcss/forms`) in `src/routes/layout.css`.
- **Realtime Database**: Firebase Firestore (`firebase` client SDK + `firebase-admin` server SDK).
- **Deployment Target**: Netlify via `@sveltejs/adapter-netlify` (Node `>=24.12`; `+server.js` endpoints compile to Netlify Functions).
- **Testing**: Vitest (unit tests for pure game engine & theme validation; browser component tests for UI).

### 5.2 Authentication & Security Model (No `--auth`)
- **Zero Friction Join**: No Firebase Auth, no accounts, no sign-in wall.
- **Session Tokens**:
  - Creating a game issues an opaque `hostToken` (stored in the Host browser's `localStorage` or httpOnly cookie).
  - Joining a game by room code + display name issues an opaque `playerToken` (stored in the player's phone browser for seamless page-reload reconnection).
  - Every mutating SvelteKit API route validates the caller's `hostToken` or `playerToken` against server-side secrets before mutating state.
- **Read-Only Browsers / Server-Only Writes**:
  - `firestore.rules` denies all client writes (`allow write: if false`).
  - Clients subscribe to live game state via Firestore `onSnapshot` (`src/lib/firebase/client.js`).
  - All mutations go through SvelteKit server routes (`src/routes/api/.../+server.js`) using `adminDb` (`src/lib/server/firebaseAdmin.js`) inside Firestore transactions (`runTransaction`) to guarantee atomicity and prevent double-flips or race conditions during `"BLOCK IT!"`.
- **Anti-Peek Board Isolation (Critical)**:
  - Because public game documents are readable by browsers via `onSnapshot`, **unflipped tile identities MUST NOT be stored in the public game document**.
  - Store the shuffled secret tile map in a server-only subcollection/collection (e.g., `gameSecrets/{gameId}` or `games/{gameId}/private/board`) and explicitly deny client reads to it in `firestore.rules` (`allow read, write: if false;`), while writing only revealed tile payloads into the public `games/{gameId}` document as tiles are flipped.

### 5.3 High-Level Firestore Data Model (Proposed)

- **`games/{gameId}`** (public-read via `onSnapshot`, server-write only):
  - `code`: 4–6 char uppercase room code
  - `themePackId`: e.g. `"holiday-2026"`
  - `status`: `"lobby" | "playing" | "challenge_pending" | "mulligan_pending" | "block_window" | "finished"`
  - `turnOrder`: `string[]` (ordered `playerId`s)
  - `activePlayerId`: `string | null`
  - `turnPhase`: `"flip_1" | "flip_2" | "resolving"`
  - `selectedTileIndices`: `number[]` (currently face-up indices for this turn)
  - `remainingPrizePairs`: `number` (starts at `12`)
  - `startOverActive`: `boolean` (starts `true`; becomes `false` once removed/converted)
  - `tiles`: Array of 38 public tile objects `{ index, state: "hidden" | "flipped" | "matched" | "removed", kind?: ..., payload?: ... }` *(kind/payload omitted while `"hidden"`)*
  - `players`: Map/array of public player summaries `{ id, name, seatIndex, prizeBadges, stocking: PowerUp[], skipNextTurn, extraTurnsQueued, connected }`
  - `pendingChallenge`: `{ tileIndex, playerId, challengeId, title, prompt } | null`
  - `pendingMulligan`: `{ playerId, reason: "landmine" | "mismatch", tileIndices: number[] } | null`
  - `blockWindow`: `{ triggeredByPlayerId, startsAt, endsAt, status: "open" | "blocked" | "expired", blockedByPlayerId?: string } | null`
  - `eventLog`: Recent feed of announcements/animations for Host TV & phones (`{ id, type, message, at }`)
- **`gameSecrets/{gameId}`** (server-only — `firestore.rules` denies all client read & write):
  - `hostTokenHash`: string
  - `playerTokenHashes`: `{ [playerId]: string }`
  - `board`: Full array of 38 hidden tile definitions (`kind`, `pairId`, `themeItemId`, `effect`)

### 5.4 Planned SvelteKit Server API Surface (Proposed)

- `GET /api/health` — Existing health check (`ok`, Node version, Firebase project & emulator status).
- `POST /api/games` — Host creates a new room with a selected `themePackId`; returns `{ gameId, code, hostToken }`.
- `POST /api/games/[code]/join` — Player joins by display name; returns `{ playerId, playerToken }`.
- `POST /api/games/[code]/start` — Host starts the game (shuffles 38 tiles, sets turn order).
- `POST /api/games/[code]/flip` — Active player (or Host proxy) flips a face-down tile.
- `POST /api/games/[code]/challenge` — Host submits `{ outcome: "success" | "fail" }`.
- `POST /api/games/[code]/powerup` — Player uses `extra_turn`, `steal_prize` (with `targetPlayerId`), `mulligan` (`accept` vs `use`), or `block_start_over`.
- `POST /api/games/[code]/block-window/resolve` — Finalizes an expired 10-second `"BLOCK IT!"` window (idempotent, server-clock checked against `blockWindow.endsAt`, triggered by Host Display when countdown hits 0).
- `POST /api/games/[code]/host` — Host utility actions (skip/advance stuck player, remove disconnected player, rematch).

### 5.5 Planned UI Routes (Proposed)

- `/` — Landing page: **Host a Game** (choose Theme Pack) or **Join a Game** (enter code + name).
- `/host/[code]` — Full-screen TV/Laptop Host Display (QR code lobby, 38-tile grid, leaderboard, challenge modal, landmine toast, 10s `"BLOCK IT!"` overlay, podium).
- `/play/[code]` — Mobile-first Player Controller (join/reconnect flow, turn banner, tile picker, Prize Badges, **"Your Stocking"** power-up drawer, reactive **"BLOCK IT!"** & **Mulligan** prompts).

---

## 6. Local Development & Verification

```bash
# Terminal 1 — Firebase Emulators (UI: http://127.0.0.1:4000, Firestore: 8080, Storage: 9199, Auth: 9099)
npm run emulators

# Terminal 2 — SvelteKit Dev Server (http://localhost:5173)
npm run dev

# Health check
curl http://localhost:5173/api/health
# -> {"ok":true,"node":"v24.22.1","region":null,"firebaseProject":"demo-flipmatchroyale","emulator":true,...}

# Quality checks
npm run check
npm test
npm run build
```

> **Note for Android Laptop / `virtiofs` shared storage**: Shared storage under `/storage/emulated/10` does not support symlinks. When installing new npm packages locally on this device, run with `npm_config_bin_links=false` (and cache redirected to `$HOME/.cache/projects/...`) and regenerate executable shims in `node_modules/.bin/`. Production builds on Linux/Netlify use standard `npm install` with no changes needed.

---

## 7. Suggested Epic / Implementation Roadmap

1. **Epic 1 — Theme Pack System & Pure Game Engine (Unit-Tested)**
   - Define `holiday-2026` ("North Pole Chaos") JSON Theme Pack + validator.
   - Implement pure, deterministic 38-tile board generator, match resolver, landmine handlers, Start Over (>3 vs <=3) logic, and Power-Up drop pool rules with comprehensive Vitest specs.
2. **Epic 2 — Firestore Secret Isolation & Server API Routes**
   - Lock down `gameSecrets/{gameId}` in `firestore.rules`.
   - Build room creation, QR join, token auth, transactional `/flip`, `/challenge`, `/powerup`, and `/block-window/resolve` endpoints against the Firestore emulator.
3. **Epic 3 — Host Display (`/host/[code]`)**
   - TV-optimized responsive layout, QR lobby, 38-tile animated grid, live leaderboard, Challenge Host controls, Landmine callouts, 10s `"BLOCK IT!"` countdown, and end-game Prize Distribution screen.
4. **Epic 4 — Mobile Player Controller (`/play/[code]`)**
   - Zero-friction QR join & reload reconnect, turn controls, **"Your Stocking"** Power-Up tray, Mulligan & Steal target sheets, and urgent reactive **"BLOCK IT!"** button.
5. **Epic 5 — Polish, Party Resilience & Deployment**
   - Host recovery controls (skip disconnected player, undo/reset), sound effects toggle (theme-driven), Vitest browser component tests, and remote GitHub + Netlify + Firebase provisioning.
