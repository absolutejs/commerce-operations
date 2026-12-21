import { expect, test } from 'bun:test';
import { createPromoStandardsAdapter } from './index.js';
import {
	buildPricingEnvelope,
	parsePartPrices,
	pricingFault
} from './pricing.js';

const PRICES_XML = `<?xml version="1.0" ?><S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body><ns2:GetConfigurationAndPricingResponse xmlns="http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/SharedObjects/" xmlns:ns2="http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/"><ns2:Configuration><ns2:PartArray>
<ns2:Part><partId>240831</partId><ns2:PartPriceArray><ns2:PartPrice><ns2:minQuantity>1</ns2:minQuantity><ns2:price>10.04</ns2:price></ns2:PartPrice><ns2:PartPrice><ns2:minQuantity>72</ns2:minQuantity><ns2:price>9.5</ns2:price></ns2:PartPrice></ns2:PartPriceArray></ns2:Part>
<ns2:Part><partId>240832</partId><ns2:PartPriceArray><ns2:PartPrice><ns2:minQuantity>1</ns2:minQuantity><ns2:price>12</ns2:price></ns2:PartPrice></ns2:PartPriceArray></ns2:Part>
</ns2:PartArray></ns2:Configuration></ns2:GetConfigurationAndPricingResponse></S:Body></S:Envelope>`;
const REFUSED_XML = `<Envelope><Body><GetConfigurationAndPricingResponse><ErrorMessage><code>105</code><description>Authentication Credentials failed</description></ErrorMessage></GetConfigurationAndPricingResponse></Body></Envelope>`;

const credentials = { accountId: 'shop&co', password: 'p<w' };

test('asks for the account’s own price and escapes what it sends', () => {
	const envelope = buildPricingEnvelope({ credentials, productId: 'K500' });
	expect(envelope).toContain('<shar:priceType>Net</shar:priceType>');
	expect(envelope).toContain('<shar:id>shop&amp;co</shar:id>');
	expect(envelope).toContain('<shar:password>p&lt;w</shar:password>');
});

test('reads every part and quantity break in cents', () => {
	expect(parsePartPrices(PRICES_XML)).toEqual([
		{ minQuantity: 1, partId: '240831', priceCents: 1004 },
		{ minQuantity: 72, partId: '240831', priceCents: 950 },
		{ minQuantity: 1, partId: '240832', priceCents: 1200 }
	]);
});

test('a refusal is an error, not a free product', async () => {
	expect(pricingFault(REFUSED_XML)).toBe('Authentication Credentials failed');
	const server = Bun.serve({
		fetch: () => new Response(REFUSED_XML),
		port: 0
	});
	const adapter = createPromoStandardsAdapter({
		credentials,
		id: 'test',
		transport: {
			inventoryEndpoint: '',
			pricingEndpoint: `http://127.0.0.1:${server.port}/`,
			purchaseOrderEndpoint: ''
		}
	});
	await expect(adapter.prices({ productId: 'K500' })).rejects.toThrow(
		'Authentication Credentials failed'
	);
	await server.stop(true);
});

test('without a pricing service there are no prices', async () => {
	const adapter = createPromoStandardsAdapter({
		credentials,
		id: 'test',
		transport: { inventoryEndpoint: '', purchaseOrderEndpoint: '' }
	});
	expect(await adapter.prices({ productId: 'K500' })).toEqual([]);
});
