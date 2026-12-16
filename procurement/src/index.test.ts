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
