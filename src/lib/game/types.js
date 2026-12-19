/**
 * Shared JSDoc typedefs for Flip Match Royale.
 * @module
 */

/** @typedef {import('$lib/themes/index.js').ThemePack} ThemePack */
/** @typedef {import('$lib/themes/index.js').PowerUpType} PowerUpType */
/** @typedef {import('$lib/themes/index.js').LandmineEffect} LandmineEffect */

/** @typedef {'prize' | 'challenge' | 'landmine' | 'start_over'} TileKind */
/** @typedef {'hidden' | 'flipped' | 'matched' | 'removed'} TileVisibility */
/** @typedef {'lobby' | 'playing' | 'challenge_pending' | 'mulligan_pending' | 'block_window' | 'finished'} GameStatus */
/** @typedef {'flip_1' | 'flip_2' | 'mismatch_reveal'} TurnPhase */

/**
 * Full server-only tile entry stored in `gameSecrets/{gameId}`.
 * Never sent to browsers while the tile is hidden.
 * @typedef {Object} SecretTile
 * @property {number} index
 * @property {TileKind} kind
 * @property {string} id
 * @property {string | null} [pairId]
 * @property {string} label
 * @property {string} icon
 * @property {string | null} [accent]
 * @property {string | null} [prompt]
 * @property {string | null} [description]
 * @property {LandmineEffect | null} [effect]
 */

/**
 * Sanitized public tile stored in `games/{gameId}` and synced via Firestore onSnapshot.
 * `kind` and `payload` MUST remain null whenever `state === 'hidden'`.
 * `'removed'` tiles retain their already-revealed `kind`/`payload` so the board can display them faded/stamped as used.
 * @typedef {Object} PublicTile
 * @property {number} index
 * @property {TileVisibility} state
 * @property {TileKind | null} kind
 * @property {{
 *   id?: string,
 *   pairId?: string | null,
 *   label?: string,
 *   icon?: string,
 *   accent?: string | null,
 *   title?: string,
 *   prompt?: string | null,
 *   description?: string | null,
 *   effect?: LandmineEffect | null,
 *   mysteryPrize?: boolean
 * } | null} payload
 */

/**
 * @typedef {Object} WonPrize
 * @property {string} id
 * @property {string} label
 * @property {string} icon
 */

/**
 * @typedef {Object} PlayerState
 * @property {string} id
 * @property {string} name
 * @property {number} seatIndex
 * @property {number} prizeBadges
 * @property {WonPrize[]} [prizes]
 * @property {PowerUpType[]} stocking
 * @property {boolean} skipNextTurn
 * @property {number} extraTurnsQueued
 * @property {number} joinedAt
 */

/**
 * @typedef {Object} PendingChallenge
 * @property {number} tileIndex
 * @property {number | null} priorFlipIndex
 * @property {string} playerId
 * @property {string} challengeId
 * @property {string} icon
 * @property {string} title
 * @property {string} prompt
 */

/**
 * @typedef {Object} PendingMulligan
 * @property {string} playerId
 * @property {'landmine' | 'mismatch'} reason
 * @property {number[]} tileIndices
 * @property {number | null} landmineIndex
 * @property {number | null} priorFlipIndex
 * @property {string} title
 * @property {string} description
 * @property {string} icon
 */

/**
 * @typedef {Object} BlockWindowState
 * @property {string} triggeredByPlayerId
 * @property {number[]} tileIndices
 * @property {number} startsAt
 * @property {number} endsAt
 * @property {'open' | 'blocked' | 'expired'} status
 * @property {string | null} blockedByPlayerId
 */

/**
 * @typedef {Object} GameEvent
 * @property {string} id
 * @property {string} type
 * @property {string} message
 * @property {string} [icon]
 * @property {string} [cardTitle]
 * @property {string} [cardRule]
 * @property {string} [actorPlayerId]
 * @property {string} [targetPlayerId]
 * @property {boolean} [boardWide]
 * @property {number[]} [affectedTiles]
 * @property {number} at
 */

/**
 * Public game document stored at `games/{gameId}`.
 * @typedef {Object} GameState
 * @property {string} code
 * @property {string} themePackId
 * @property {GameStatus} status
 * @property {number} createdAt
 * @property {number} updatedAt
 * @property {number} roundNumber
 * @property {number} resetCount
 * @property {boolean} startOverActive
 * @property {number} remainingPrizePairs
 * @property {string[]} turnOrder
 * @property {string | null} activePlayerId
 * @property {TurnPhase} turnPhase
 * @property {number[]} selectedTileIndices
 * @property {PublicTile[]} tiles
 * @property {Record<string, PlayerState>} players
 * @property {PendingChallenge | null} pendingChallenge
 * @property {PendingMulligan | null} pendingMulligan
 * @property {BlockWindowState | null} blockWindow
 * @property {GameEvent[]} eventLog
 */

export {};
