import { expect, test } from 'bun:test';
import { createPromoStandardsAdapter } from './index.js';

test('maps PromoStandards SOAP inventory through a vendor mapper', async () => {
	const previousFetch = globalThis.fetch;
	globalThis.fetch = Object.assign(async () =>
		new Response(
			'<Inventory><Quantity>12</Quantity></Inventory>'
		), { preconnect: previousFetch.preconnect });
	try {
		const adapter = createPromoStandardsAdapter({
			credentials: { accountId: 'account', password: 'secret' },
			id: 'test-promo',
			mapper: {
				buildInventoryEnvelope: () => '<Envelope />',
				buildPurchaseOrderEnvelope: () => '<Envelope />',
				parseInventory: () => ({
					hasMore: false,
					records: [
						{ available: 12, sku: 'SKU', variantId: 'variant' }
					]
				}),
				parsePurchaseOrder: () => ({
					externalId: 'PO-1',
					status: 'accepted'
				})
			},
			transport: {
				inventoryEndpoint: 'https://supplier.example/inventory',
				purchaseOrderEndpoint: 'https://supplier.example/orders'
			}
		});
		expect((await adapter.inventory({})).records[0]?.available).toBe(12);
	} finally {
		globalThis.fetch = previousFetch;
	}
});

test('maps PromoStandards media content into color × view product media', async () => {
	const previousFetch = globalThis.fetch;
	globalThis.fetch = Object.assign(async () =>
		new Response(`<?xml version="1.0"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
 <soapenv:Body><ns:GetMediaContentResponse xmlns:ns="http://www.promostandards.org/WSDL/MediaService/1.0.0/">
  <ns:MediaContentArray>
   <ns:MediaContent><ns:productId>PC61</ns:productId><ns:partId>PC61BLK</ns:partId><ns:url>https://cdn.example/pc61_black_front.jpg</ns:url><ns:mediaType>Image</ns:mediaType><ns:ClassTypeArray><ns:ClassType><ns:classTypeId>1006</ns:classTypeId><ns:classTypeName>Front</ns:classTypeName></ns:ClassType></ns:ClassTypeArray><ns:color>Black</ns:color></ns:MediaContent>
   <ns:MediaContent><ns:productId>PC61</ns:productId><ns:url>https://cdn.example/pc61_black_back.jpg</ns:url><ns:ClassTypeArray><ns:ClassType><ns:classTypeName>Back</ns:classTypeName></ns:ClassType></ns:ClassTypeArray><ns:color>Black</ns:color></ns:MediaContent>
   <ns:MediaContent><ns:productId>PC61</ns:productId><ns:url>https://cdn.example/pc61_black_side.jpg</ns:url><ns:ClassTypeArray><ns:ClassType><ns:classTypeName>Right Side</ns:classTypeName></ns:ClassType></ns:ClassTypeArray><ns:color>Black</ns:color></ns:MediaContent>
   <ns:MediaContent><ns:productId>PC61</ns:productId><ns:url>https://cdn.example/pc61_black_logo.jpg</ns:url><ns:ClassTypeArray><ns:ClassType><ns:classTypeName>Decorated Front</ns:classTypeName></ns:ClassType></ns:ClassTypeArray><ns:color>Black</ns:color></ns:MediaContent>
   <ns:MediaContent><ns:productId>PC61</ns:productId><ns:url>https://cdn.example/pc61_black_front2.jpg</ns:url><ns:ClassTypeArray><ns:ClassType><ns:classTypeName>Front</ns:classTypeName></ns:ClassType></ns:ClassTypeArray><ns:color>Black</ns:color></ns:MediaContent>
  </ns:MediaContentArray>
 </ns:GetMediaContentResponse></soapenv:Body></soapenv:Envelope>`), { preconnect: previousFetch.preconnect });
	try {
		const adapter = createPromoStandardsAdapter({
			credentials: { accountId: 'account', password: 'secret' },
			id: 'sanmar',
			mapper: {
				buildInventoryEnvelope: () => '<Envelope />',
				buildPurchaseOrderEnvelope: () => '<Envelope />',
				parseInventory: () => ({ hasMore: false, records: [] }),
				parsePurchaseOrder: () => ({
					externalId: 'PO-1',
					status: 'accepted'
				})
			},
			transport: {
				inventoryEndpoint: 'https://supplier.example/inventory',
				mediaEndpoint: 'https://supplier.example/media',
				purchaseOrderEndpoint: 'https://supplier.example/orders'
			}
		});
		const media = await adapter.media({ productId: 'PC61' });
		expect(media.map((item) => [item.color, item.view])).toEqual([
			['Black', 'front'],
			['Black', 'back'],
			['Black', 'right']
		]);
		expect(media[0]).toMatchObject({
			kind: 'image',
			licensed: true,
			source: 'supplier',
			sourceId: 'sanmar',
			verified: true
		});
	} finally {
		globalThis.fetch = previousFetch;
	}
});

test('returns no media without a media endpoint', async () => {
	const adapter = createPromoStandardsAdapter({
		credentials: { accountId: 'a', password: 'b' },
		id: 'x',
		mapper: {
			buildInventoryEnvelope: () => '',
			buildPurchaseOrderEnvelope: () => '',
			parseInventory: () => ({ hasMore: false, records: [] }),
			parsePurchaseOrder: () => ({ externalId: 'PO', status: 'accepted' })
		},
		transport: {
			inventoryEndpoint: 'https://x/i',
			purchaseOrderEndpoint: 'https://x/o'
		}
	});
	expect(await adapter.media({ productId: 'PC61' })).toEqual([]);
});
