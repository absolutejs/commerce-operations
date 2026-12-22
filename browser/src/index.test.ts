import { expect, test } from 'bun:test';
import { renderBrowserLabel } from './index.js';

test('renders multiple escaped browser labels', () => {
	const html = renderBrowserLabel({
		copies: 2,
		document: {
			barcode: {
				humanReadable: 'UNIT-1',
				symbology: 'code128',
				value: 'UNIT-1'
			},
			fields: [{ label: 'Order', value: '<unsafe>' }],
			heightInches: 2,
			id: 'label-1',
			template: 'unit',
			templateVersion: 1,
			title: 'Unit 1',
			widthInches: 4
		},
		idempotencyKey: 'print-1'
	});
	expect(html).toContain('&lt;unsafe&gt;');
	expect(html.match(/class="label"/gu)).toHaveLength(2);
});

export {};

test('zero copies still renders one label', () => {
	const html = renderBrowserLabel({
		copies: 0,
		document: {
			barcode: { humanReadable: 'U', symbology: 'code128', value: 'U' },
			fields: [],
			heightInches: 2,
			id: 'label-2',
			template: 'unit',
			templateVersion: 1,
			title: 'Unit',
			widthInches: 4
		},
		idempotencyKey: 'print-2'
	});
	expect(html.match(/class="label"/gu)).toHaveLength(1);
});
