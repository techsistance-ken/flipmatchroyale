# Flip Match Royale — Ideas & Future Roadmap

Backlog of post-MVP ideas and enhancements surfaced during live playtesting. Everything here is intentionally deferred so the core Christmas party build stays rock-solid.

---

## 1. Optional Hostless / Self-Run Mode (`hostMode: "hosted" | "self_run"`)
Allow rooms to be created in either **Hosted Mode** (default — dedicated Host at the TV/laptop arbitrates challenges and pacing) or **Self-Run Mode** (great for Fire TV Silk with zero remote fiddling, or phone-only play with no TV at all).

- **Room Captain:** First player who joins the lobby gets `Start Game`, `Skip Turn`, and `Rematch` controls right on their phone while still playing normally.
- **Hands-Free TV:** `/host/[code]` acts purely as a spectator display once opened.
- **Phone-Only Compatibility:** Player phones trigger idempotent `/mismatch/clear` and `/block-window/resolve` timers automatically if no Host TV is open.
- **Two Challenge Resolution Styles:**
  1. **Peer-Judged Challenges** *(works with existing party packs like `holiday-2026`)*: Opponents' phones show **Success / Fail** verdict buttons inside the Challenge modal.
  2. **Auto-Judged Trivia Challenges** *(optional Theme Pack extension)*: Challenges in JSON Theme Packs can optionally include `choices: string[]` and `answerIndex: number` (kept server-side in `gameSecrets/{code}` so nobody can peek). The active player picks an answer on their phone and the server auto-awards the Power-Up on a correct answer.
- **Theme Pack Default:** Packs can declare `"defaultHostMode": "hosted" | "self_run"` while still letting the creator override at room creation.

---

## 2. Parameterized Landmine Rules in JSON Theme Packs
Extend landmine definitions in JSON Theme Packs with an optional declarative `params` object so themes can customize chaos behavior safely without executable code:
- `TRADE_WITH_LEADER`: `params: { "ifAlreadyLeader": "noop" | "swap_with_last" }` (makes hitting it while in 1st place swap with last place!).
- `SHUFFLE_4_UNFLIPPED`: `params: { "count": 4 }` (e.g., scramble 6 or 8 tiles in a high-chaos pack).
- `PASS_PRIZE_RIGHT`: `params: { "direction": "right" | "left", "amount": 1 }`.

---

## 3. Block Start Over Late-Game Drop Pool Refinement
- Tighten `getEligiblePowerUpPool()` in `src/lib/game/engine.js` from `state.startOverActive` to `state.startOverActive && state.remainingPrizePairs > 3` so players never draw an unusable **Block Start Over** card once Start Over has shifted into Mystery Prize mode.

---

## 4. Party-Night Polish & Extra Theme Packs
- **Web Audio Sound Effects:** Lightweight synthesized or theme-driven audio cues (card flip, match chime, landmine alert, 10s `"BLOCK IT!"` countdown alarm) with a Host TV mute toggle.
- **Host Remote Mode:** Let the Host open a companion control link on their phone to click Challenge Success/Fail or Skip Turn without touching the Fire TV remote.
- **Host Player Management:** Optional Host drawer to remove a player who left the party or approve a seat reclaim if someone closed an incognito tab.
- **Additional Built-In Theme Packs:** Add a 2nd theme pack (e.g., `retro-arcade` or `party-trivia` showcasing auto-judged hostless mode) and custom SVG/image artwork via `imageUrl`.
- **CI Optimization:** Add `paths-ignore: ['docs/**', 'README.md', 'SPEC.md']` on the `deploy` job in `.github/workflows/deploy.yml` so docs-only commits don't trigger a redundant Cloud Run container rebuild.
