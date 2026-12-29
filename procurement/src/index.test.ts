import { expect, test } from 'bun:test';
import { buildCxmlOrderRequest, buildX12 } from './index.js';

test('builds escaped cXML order requests', () => {
	const xml = buildCxmlOrderRequest({
		buyerCookie: 'buyer',
		currency: 'USD',
		deliverTo: 'Design & Marketing',
		items: [
			{
				description: 'Logo <shirt>',
				quantity: 2,
				supplierPartId: 'SKU-1',
				unitPrice: '12.50'
			}
		],
		orderId: 'PO-1',
		sharedSecret: 'secret',
		supplierDomain: '123',
		timestamp: '2026-07-14T12:00:00.000Z'
	});
	expect(xml).toContain('Design &amp; Marketing');
	expect(xml).toContain('Logo &lt;shirt&gt;');
});

test('builds partner-mapped X12 segments safely', () => {
	expect(
		buildX12([
			['ST', '850', '0001'],
			['BEG', '00', 'NE', 'PO-1']
		])
	).toBe('ST*850*0001~BEG*00*NE*PO-1~');
});

const order = (...lines: [number, string][]) =>
	buildCxmlOrderRequest({
		buyerCookie: 'buyer',
		currency: 'USD',
		deliverTo: 'Shop',
		items: lines.map(([quantity, unitPrice]) => ({
			description: 'Book',
			quantity,
			supplierPartId: 'SKU',
			unitPrice
		})),
		orderId: 'test',
		sharedSecret: 'fixture',
		supplierDomain: 'supplier'
	});

test('cXML totals sum line extensions exactly across decimal scales', () => {
	for (const [expected, ...lines] of [
		['25.00', [2, '12.50']],
		['0.30', [1, '0.10'], [1, '0.20']],
		['10.125', [2, '5'], [0.5, '0.25']],
		['0.0000001', [1e-7, '1']],
		['18014398509481986.02', [2, '9007199254740993.01']],
		['-1.00', [1, '-2.00'], [1, '1']],
		['0.00', [1, '0.00']]
	] as [string, ...[number, string][]][]) {
		expect(order(...lines)).toContain(
			`<Total><Money currency="USD">${expected}</Money></Total>`
		);
	}
});

test('rejects invalid order amounts before emitting a document', () => {
	for (const price of ['', 'N/A', '1.0.1', '1,000', '1e99'])
		expect(() => order([1, price])).toThrow('decimal');
	for (const quantity of [0, -1, Infinity, NaN])
		expect(() => order([quantity, '1'])).toThrow('quantity');
});
