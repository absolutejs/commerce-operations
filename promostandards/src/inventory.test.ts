import { expect, test } from 'bun:test';
import {
	buildInventoryLevelsEnvelope,
	inventoryFault,
	inventoryPageFrom,
	parseInventoryLevels
} from './inventory.js';
import { createPromoStandardsAdapter } from './index.js';

// A getInventoryLevels response in the shape distributors actually send:
// one ProductVariationInventory per colour × size, quantity in a nested
// <value>, and a per-warehouse breakdown underneath.
const LEVELS_XML = `<?xml version="1.0"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
 <soap:Body>
  <ns:GetInventoryLevelsResponse xmlns:ns="http://www.promostandards.org/WSDL/Inventory/2.0.0/">
   <Inventory>
    <productId>PC61</productId>
    <ProductVariationInventoryArray>
     <ProductVariationInventory>
      <partId>PC61-WHITE-L</partId>
      <partColor>White</partColor>
      <labelSize>L</labelSize>
      <partDescription>Port &amp; Company Core Tee</partDescription>
      <quantityAvailable><value>904</value></quantityAvailable>
      <InventoryLocationArray>
       <InventoryLocation>
        <inventoryLocationId>NJ</inventoryLocationId>
        <inventoryLocationName>Robbinsville</inventoryLocationName>
        <postalCode>08691</postalCode>
        <inventoryLocationQuantity><value>612</value></inventoryLocationQuantity>
       </InventoryLocation>
       <InventoryLocation>
        <inventoryLocationId>GA</inventoryLocationId>
        <inventoryLocationName>Atlanta</inventoryLocationName>
        <inventoryLocationQuantity><value>292</value></inventoryLocationQuantity>
       </InventoryLocation>
      </InventoryLocationArray>
     </ProductVariationInventory>
     <ProductVariationInventory>
      <partId>PC61-NAVY-XL</partId>
      <partColor>Navy</partColor>
      <labelSize>XL</labelSize>
      <isDiscontinued>true</isDiscontinued>
      <expectedInventoryDate>2026-09-14</expectedInventoryDate>
      <InventoryLocationArray>
       <InventoryLocation>
        <inventoryLocationId>NJ</inventoryLocationId>
        <inventoryLocationQuantity><value>0</value></inventoryLocationQuantity>
       </InventoryLocation>
      </InventoryLocationArray>
     </ProductVariationInventory>
    </ProductVariationInventoryArray>
   </Inventory>
  </ns:GetInventoryLevelsResponse>
 </soap:Body>
</soap:Envelope>`;

const FAULT_XML = `<?xml version="1.0"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
 <soap:Body>
  <soap:Fault>
   <faultcode>soap:Server</faultcode>
   <faultstring>Authentication failed for id 12345</faultstring>
  </soap:Fault>
 </soap:Body>
</soap:Envelope>`;

test('reads a colour × size row per part, with warehouses', () => {
	const levels = parseInventoryLevels(LEVELS_XML);
	expect(levels).toHaveLength(2);
	const [white, navy] = levels;
	expect(white?.partId).toBe('PC61-WHITE-L');
	expect(white?.color).toBe('White');
	expect(white?.size).toBe('L');
	expect(white?.description).toBe('Port & Company Core Tee');
	expect(white?.available).toBe(904);
	expect(white?.warehouses).toHaveLength(2);
	expect(white?.warehouses[0]).toEqual({
		available: 612,
		id: 'NJ',
		name: 'Robbinsville',
		postalCode: '08691'
	});
	expect(navy?.discontinued).toBe(true);
	expect(navy?.backorderDate).toBe('2026-09-14');
});

test('adds the warehouses up when the supplier states no total', () => {
	const [, navy] = parseInventoryLevels(LEVELS_XML);
	expect(navy?.available).toBe(0);
	const summed = parseInventoryLevels(
		LEVELS_XML.replace('<quantityAvailable><value>904</value></quantityAvailable>', '')
	);
	expect(summed[0]?.available).toBe(904);
});

test('asks about one style, with the filters the shop narrowed by', () => {
	const envelope = buildInventoryLevelsEnvelope({
		colors: ['White'],
		credentials: { accountId: 'acct', password: 'pw & more' },
		productId: 'PC61',
		sizes: ['L', 'XL']
	});
	expect(envelope).toContain('<shar:productId>PC61</shar:productId>');
	expect(envelope).toContain('<shar:wsVersion>2.0.0</shar:wsVersion>');
	expect(envelope).toContain('<shar:password>pw &amp; more</shar:password>');
	expect(envelope).toContain('<shar:labelSize>XL</shar:labelSize>');
	expect(envelope).toContain('<shar:partColor>White</shar:partColor>');
	expect(envelope).not.toContain('partIdArray');
});

test('a refused call reads as an error, not as empty shelves', () => {
	expect(parseInventoryLevels(FAULT_XML)).toHaveLength(0);
	expect(inventoryFault(FAULT_XML)).toBe('Authentication failed for id 12345');
	expect(inventoryFault(LEVELS_XML)).toBeNull();
});

test('stock() speaks the standard with no vendor mapper at all', async () => {
	const previousFetch = globalThis.fetch;
	let sent = '';
	globalThis.fetch = Object.assign(async (_url: RequestInfo | URL, init?: RequestInit) => {
		sent = String(init?.body);

		return new Response(LEVELS_XML);
	}, { preconnect: previousFetch.preconnect });
	try {
		const adapter = createPromoStandardsAdapter({
			credentials: { accountId: 'acct', password: 'secret' },
			id: 'distributor',
			transport: {
				inventoryEndpoint: 'https://example.test/inventory',
				purchaseOrderEndpoint: 'https://example.test/po'
			}
		});
		const levels = await adapter.stock({ productId: 'PC61' });
		expect(sent).toContain('GetInventoryLevelsRequest');
		expect(levels[0]?.available).toBe(904);
		expect(inventoryPageFrom(levels).records[0]).toEqual({
			available: 904,
			backorderDate: null,
			discontinued: false,
			sku: 'PC61-WHITE-L',
			supplierSku: 'PC61-WHITE-L',
			variantId: 'PC61-WHITE-L'
		});
	} finally {
		globalThis.fetch = previousFetch;
	}
});

test('a bad password throws instead of reporting an empty warehouse', async () => {
	const previousFetch = globalThis.fetch;
	globalThis.fetch = Object.assign(async () =>
		new Response(FAULT_XML), { preconnect: previousFetch.preconnect });
	try {
		const adapter = createPromoStandardsAdapter({
			credentials: { accountId: 'acct', password: 'wrong' },
			id: 'distributor',
			transport: {
				inventoryEndpoint: 'https://example.test/inventory',
				purchaseOrderEndpoint: 'https://example.test/po'
			}
		});
		await expect(adapter.stock({ productId: 'PC61' })).rejects.toThrow(
			/Authentication failed/u
		);
	} finally {
		globalThis.fetch = previousFetch;
	}
});

test('reads the 2.0.0 PartInventory rows SanMar sends', () => {
	const xml = `<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body><ns2:GetInventoryLevelsResponse xmlns="http://www.promostandards.org/WSDL/Inventory/2.0.0/SharedObjects/" xmlns:ns2="http://www.promostandards.org/WSDL/Inventory/2.0.0/"><Inventory><productId>PC61</productId><PartInventoryArray><PartInventory><partId>118032</partId><mainPart>false</mainPart><partColor>White</partColor><labelSize>S</labelSize><partDescription>Port &amp; Co Essential Tee</partDescription><quantityAvailable><Quantity><uom>EA</uom><value>25047</value></Quantity></quantityAvailable><InventoryLocationArray><InventoryLocation><inventoryLocationId>1</inventoryLocationId><inventoryLocationName>Seattle</inventoryLocationName><postalCode>98027</postalCode><inventoryLocationQuantity><Quantity><uom>EA</uom><value>3000</value></Quantity></inventoryLocationQuantity></InventoryLocation></InventoryLocationArray></PartInventory><PartInventory><partId>118033</partId><partColor>White</partColor><labelSize>M</labelSize><quantityAvailable><Quantity><uom>EA</uom><value>12</value></Quantity></quantityAvailable></PartInventory></PartInventoryArray></Inventory></ns2:GetInventoryLevelsResponse></S:Body></S:Envelope>`;
	const levels = parseInventoryLevels(xml);
	expect(levels.map((level) => [level.partId, level.size, level.available])).toEqual([
		['118032', 'S', 25047],
		['118033', 'M', 12]
	]);
	expect(levels[0]?.warehouses).toHaveLength(1);
});
