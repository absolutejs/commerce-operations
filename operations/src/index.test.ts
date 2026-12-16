import { describe, expect, test } from 'bun:test';
import {
	applyContractPrice,
	commissionCents,
	configurationKey,
	nextShopFloorState,
	normalizeBarcode,
	normalizeIdentifier,
	reservationExpiresAt,
	validateGtin,
	validateTenders
} from './index.js';

describe('commerce operations contracts', () => {
	test('validates split tenders and calculates cash change', () => {
		expect(
			validateTenders(2_500, [
				{ amountCents: 1_000, kind: 'card' },
				{ amountCents: 2_000, kind: 'cash' }
			])
		).toEqual({ changeCents: 500, tenderedCents: 3_000 });
		expect(() =>
			validateTenders(2_500, [{ amountCents: 2_000, kind: 'card' }])
		).toThrow('Transaction is underpaid');
	});

	test('uses the most specific eligible contract rule', () => {
		const price = applyContractPrice(
			10_000,
			48,
			{ brand: 'Independent', category: 'hoodies', productId: 'IND4000' },
			[
				{ adjustmentBps: -500, minimumQuantity: 12 },
				{
					adjustmentBps: -800,
					brand: 'Independent',
					minimumQuantity: 24
				},
				{
					adjustmentBps: -1_200,
					minimumQuantity: 48,
					productId: 'IND4000'
				}
			]
		);
		expect(price).toBe(8_800);
	});

	test('normalizes barcodes and rejects unusable scans', () => {
		expect(normalizeBarcode(' 12 34 56 ')).toBe('123456');
		expect(() => normalizeBarcode('x')).toThrow('Barcode is too short');
	});

	test('applies expiration and commission policies deterministically', () => {
		const created = new Date('2026-07-14T12:00:00.000Z');
		expect(
			reservationExpiresAt(created, 'deposit', {
				depositMinutes: 60,
				quoteMinutes: 30,
				retailMinutes: 10
			}).toISOString()
		).toBe('2026-07-14T13:00:00.000Z');
		expect(
			commissionCents(
				{ grossMarginCents: 4_000, netRevenueCents: 10_000 },
				{ rateBps: 1_000, revenueBasis: 'gross-margin' }
			)
		).toBe(400);
	});

	test('normalizes typed identifiers and validates GTIN check digits', () => {
		expect(normalizeIdentifier('supplier-sku', ' ss 100 blk ')).toBe(
			'SS-100-BLK'
		);
		expect(normalizeIdentifier('upc', '0 12345-67890 5')).toBe(
			'012345678905'
		);
		expect(validateGtin('012345678905')).toBe(true);
		expect(validateGtin('012345678904')).toBe(false);
	});

	test('creates stable finished-configuration identities', async () => {
		const first = await configurationKey({
			artworkRevision: 3,
			blankVariantId: 'variant-black-large',
			designId: 'logo',
			personalization: { department: 'Sales', name: 'Alex' },
			placementRevision: 2
		});
		const reordered = await configurationKey({
			artworkRevision: 3,
			blankVariantId: 'variant-black-large',
			designId: 'logo',
			personalization: { department: 'Sales', name: 'Alex' },
			placementRevision: 2
		});
		expect(first).toBe(reordered);
		expect(first).toStartWith('cfg_');
	});

	test('guards shop-floor transitions', () => {
		expect(nextShopFloorState('awaiting-receipt', 'receive')).toBe(
			'staged'
		);
		expect(nextShopFloorState('production-complete', 'qc')).toBe(
			'qc-approved'
		);
		expect(nextShopFloorState('production-ready', 'ship')).toBeNull();
	});
});
