import { expect, test } from 'bun:test';
import { renderBarcodeSvg } from './index.js';

test('renders retail and GS1 barcode SVGs', () => {
	const upc = renderBarcodeSvg({
		humanReadable: '036000291452',
		symbology: 'upca',
		value: '036000291452'
	});
	const gs1 = renderBarcodeSvg({
		humanReadable: '(01)09506000134352(10)LOT42',
		symbology: 'gs1-128',
		value: '(01)09506000134352(10)LOT42'
	});
	expect(upc).toContain('<svg');
	expect(gs1).toContain('<svg');
});

export {};
