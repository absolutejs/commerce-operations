import { expect, test } from 'bun:test';
import { createZplPrintAdapter, renderZplLabel } from './index.js';

test('renders safe ZPL with copies and dimensions', () => {
	const zpl = renderZplLabel({
		copies: 3,
		document: {
			barcode: {
				humanReadable: 'UNIT-1',
				symbology: 'code128',
				value: 'UNIT-1'
			},
			fields: [{ value: '^unsafe~' }],
			heightInches: 2,
			id: 'unit-1',
			template: 'unit',
			templateVersion: 1,
			title: 'Unit',
			widthInches: 4
		},
		idempotencyKey: 'print-1'
	});
	expect(zpl).toContain('^PW812');
	expect(zpl).toContain('^PQ3');
	expect(zpl).not.toContain('^unsafe~');
});

test('uses Zebra UCC/EAN mode for GS1-128', () => {
	const zpl = renderZplLabel({
		copies: 1,
		document: {
			barcode: {
				humanReadable: '(00)006141411234567892',
				symbology: 'gs1-128',
				value: '(00)006141411234567892'
			},
			fields: [],
			heightInches: 6,
			id: 'logistic-1',
			template: 'logistic',
			templateVersion: 1,
			title: 'Carton',
			widthInches: 4
		},
		idempotencyKey: 'print-gs1'
	});
	expect(zpl).toContain('^BCN,75,Y,N,N,D');
});

export {};

test('says how many detail lines did not fit on the label', async () => {
	const result = await createZplPrintAdapter().print({
		copies: 1,
		document: {
			barcode: { humanReadable: 'U', symbology: 'code128', value: 'U' },
			fields: ['a', 'b', 'c', 'd', 'e'].map((value) => ({ value })),
			heightInches: 2,
			id: 'label-3',
			template: 'unit',
			templateVersion: 1,
			title: 'Unit',
			widthInches: 4
		},
		idempotencyKey: 'print-3'
	});
	expect(result.metadata).toMatchObject({ fieldsOmitted: 2 });
});
