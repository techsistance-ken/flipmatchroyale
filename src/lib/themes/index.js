import holiday2026 from './packs/holiday-2026.json';

/**
 * Supported deterministic landmine effect codes handled by the core engine.
 * @readonly
 */
export const LANDMINE_EFFECTS = /** @type {const} */ ([
	'PASS_PRIZE_RIGHT',
	'TRADE_WITH_LEADER',
	'SHUFFLE_4_UNFLIPPED',
	'LOSE_NEXT_TURN'
]);

/**
 * Supported power-up IDs handled by the core engine.
 * @readonly
 */
export const POWER_UP_TYPES = /** @type {const} */ ([
	'extra_turn',
	'steal_prize',
	'mulligan',
	'block_start_over'
]);

/** @typedef {typeof LANDMINE_EFFECTS[number]} LandmineEffect */
/** @typedef {typeof POWER_UP_TYPES[number]} PowerUpType */

/**
 * @typedef {Object} ThemePack
 * @property {string} id
 * @property {string} name
 * @property {string} [subtitle]
 * @property {string} version
 * @property {{
 *   inventoryLabel: string,
 *   inventoryIcon: string,
 *   prizeBadgeSingular: string,
 *   prizeBadgePlural: string,
 *   prizeBadgeIcon: string,
 *   tileBackIcon: string,
 *   blockWindowTitle: string,
 *   blockWindowCta: string,
 *   themeTokens: Record<string, string>
 * }} ui
 * @property {Array<{ id: string, label: string, icon: string, accent?: string, imageUrl?: string | null }>} prizePairs
 * @property {Array<{ id: string, icon: string, title: string, prompt: string }>} challenges
 * @property {Array<{ id: string, icon: string, effect: LandmineEffect, title: string, description: string }>} landmines
 * @property {{
 *   icon: string,
 *   title: string,
 *   subtitle?: string,
 *   resetDescription: string,
 *   mysteryPrizeIcon: string,
 *   mysteryPrizeTitle: string,
 *   mysteryPrizeDescription: string
 * }} startOver
 * @property {Record<PowerUpType, { icon: string, name: string, shortName: string, description: string }>} powerUps
 */

/** @type {Record<string, ThemePack>} */
const REGISTRY = {
	[holiday2026.id]: /** @type {ThemePack} */ (holiday2026)
};

export const DEFAULT_THEME_PACK_ID = 'holiday-2026';

/**
 * Validates that a JSON theme pack satisfies the 38-tile baseline contract.
 * @param {any} pack
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateThemePack(pack) {
	/** @type {string[]} */
	const errors = [];
	if (!pack || typeof pack !== 'object') {
		return { valid: false, errors: ['Theme pack must be an object'] };
	}
	if (!pack.id || typeof pack.id !== 'string') errors.push('Missing string id');
	if (!pack.name || typeof pack.name !== 'string') errors.push('Missing string name');
	if (!pack.ui || typeof pack.ui !== 'object') errors.push('Missing ui config');
	if (!Array.isArray(pack.prizePairs) || pack.prizePairs.length < 12) {
		errors.push('Theme pack must define at least 12 prizePairs');
	} else {
		const ids = new Set(pack.prizePairs.map((/** @type {any} */ p) => p?.id));
		if (ids.size !== pack.prizePairs.length) errors.push('prizePairs IDs must be unique');
	}
	if (!Array.isArray(pack.challenges) || pack.challenges.length < 6) {
		errors.push('Theme pack must define at least 6 challenges');
	}
	if (!Array.isArray(pack.landmines) || pack.landmines.length < 6) {
		errors.push('Theme pack must define at least 6 landmines');
	} else {
		const allowed = new Set(LANDMINE_EFFECTS);
		for (const mine of pack.landmines) {
			if (!allowed.has(mine?.effect)) {
				errors.push(`Unknown landmine effect: ${mine?.effect}`);
			}
		}
	}
	if (!pack.startOver || typeof pack.startOver.title !== 'string') {
		errors.push('Missing startOver config');
	}
	if (!pack.powerUps || typeof pack.powerUps !== 'object') {
		errors.push('Missing powerUps config');
	} else {
		for (const key of POWER_UP_TYPES) {
			if (!pack.powerUps[key]?.name) {
				errors.push(`Missing powerUps.${key}`);
			}
		}
	}
	return { valid: errors.length === 0, errors };
}

/**
 * Returns a registered theme pack by ID (or throws if unknown).
 * @param {string} id
 * @returns {ThemePack}
 */
export function getThemePack(id) {
	const pack = REGISTRY[id];
	if (!pack) {
		throw new Error(`Unknown theme pack: "${id}"`);
	}
	return pack;
}

/**
 * Lists all registered theme packs for lobby selection.
 * @returns {Array<{ id: string, name: string, subtitle: string, version: string, prizeIcon: string }>}
 */
export function listThemePacks() {
	return Object.values(REGISTRY).map((p) => ({
		id: p.id,
		name: p.name,
		subtitle: p.subtitle ?? '',
		version: p.version,
		prizeIcon: p.ui.prizeBadgeIcon
	}));
}
