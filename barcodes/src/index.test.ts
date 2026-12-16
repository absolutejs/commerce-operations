import { describe, expect, test } from 'bun:test';
import {
	buildGs1ElementString,
	calculateGs1CheckDigit,
	createSscc,
	normalizeScan,
	parseGs1ElementString,
	parseGs1HumanReadable,
	scanLookupCandidates,
	selectBarcodeSpec,
	validateGtin,
	validateSscc
} from './index.js';

describe('commerce barcode contracts', () => {
	test('validates GTINs and selects retail symbologies', () => {
		expect(validateGtin('036000291452')).toBe(true);
		expect(
			selectBarcodeSpec({
				identifierKind: 'upc',
				value: '036000291452'
			}).symbology
		).toBe('upca');
	});

	test('builds and parses GS1 element strings', () => {
		const built = buildGs1ElementString([
			{ ai: '01', value: '09506000134352' },
			{ ai: '10', value: 'LOT42' },
			{ ai: '21', value: 'UNIT7' }
		]);
		expect(built.humanReadable).toBe(
			'(01)09506000134352(10)LOT42(21)UNIT7'
		);
		expect(built.elementString).toContain('\u001d');
		expect(parseGs1HumanReadable(built.humanReadable)).toHaveLength(3);
		expect(parseGs1ElementString(`]C1${built.elementString}`)).toEqual([
			{ ai: '01', value: '09506000134352' },
			{ ai: '10', value: 'LOT42' },
			{ ai: '21', value: 'UNIT7' }
		]);
		expect(scanLookupCandidates(`]C1${built.elementString}`).at(0)).toBe(
			'UNIT7'
		);
	});

	test('normalizes scanner prefixes and creates valid SSCCs', () => {
		expect(normalizeScan(']C10109506000134352<GS>10LOT42')).toContain(
			'\u001d'
		);
		const body = '06141411234567890';
		expect(calculateGs1CheckDigit(body)).toBe('2');
		expect(createSscc('0614141', '1234567890')).toBe(`${body}2`);
		expect(validateSscc(`${body}2`)).toBe(true);
	});
});

export {};
