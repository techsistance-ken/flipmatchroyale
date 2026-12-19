import { describe, expect, it } from 'vitest';
import {
	DEFAULT_THEME_PACK_ID,
	getThemePack,
	listThemePacks,
	validateThemePack
} from './index.js';

describe('Theme Pack System', () => {
	it('loads and validates holiday-2026 ("North Pole Chaos")', () => {
		const pack = getThemePack(DEFAULT_THEME_PACK_ID);
		expect(pack.id).toBe('holiday-2026');
		expect(pack.name).toBe('North Pole Chaos');
		expect(pack.ui.inventoryLabel).toBe('Your Stocking');

		const result = validateThemePack(pack);
		expect(result.valid).toBe(true);
		expect(result.errors).toEqual([]);
	});

	it('lists and validates every registered theme pack', () => {
		const list = listThemePacks();
		expect(list.length).toBeGreaterThanOrEqual(1);
		expect(list.some((p) => p.id === 'holiday-2026')).toBe(true);

		for (const meta of list) {
			const result = validateThemePack(getThemePack(meta.id));
			expect(result.valid, `Theme pack "${meta.id}" failed validation: ${result.errors.join(', ')}`).toBe(true);
		}
	});

	it('rejects invalid theme packs missing required counts or unknown landmine effects', () => {
		const pack = structuredClone(getThemePack('holiday-2026'));
		pack.prizePairs = pack.prizePairs.slice(0, 5);
		pack.landmines[0].effect = /** @type {any} */ ('TELEPORT_TO_MARS');

		const result = validateThemePack(pack);
		expect(result.valid).toBe(false);
		expect(result.errors.some((e) => e.includes('12 prizePairs'))).toBe(true);
		expect(result.errors.some((e) => e.includes('TELEPORT_TO_MARS'))).toBe(true);
	});
});
