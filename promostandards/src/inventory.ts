// PromoStandards Inventory (INV 2.0.0) → stock the shop can act on.
//
// Every apparel distributor a decorator buys from — SanMar, S&S Activewear,
// alphabroder, Augusta — answers the same `getInventoryLevels` call: give it
// a style (productId) and it comes back with a row per part (colour × size),
// each carrying a quantity and, usually, a per-warehouse breakdown. That is
// the whole reason to speak this protocol rather than one vendor's REST API:
// the shop picks its distributor and the credentials are the only difference.
//
// The catalogue-wide `inventory()` sweep in the supplier contract has no
// equivalent here — the standard is per-style by design — so this module
// gives the per-style lookup, and the adapter exposes it as `stock()`.

import type { SupplierInventoryPage } from '@absolutejs/commerce-operations';

export type PromoStandardsInventoryCredentials = {
	accountId: string;
	password: string;
};

export type PromoStandardsInventoryRequest = {
	credentials: PromoStandardsInventoryCredentials;
	/** Supplier style id, e.g. "PC61". */
	productId: string;
	/** Narrow to specific parts (colour × size SKUs). */
	partIds?: string[];
	/** Narrow to specific colours by name, when part ids are unknown. */
	colors?: string[];
	/** Narrow to specific sizes by label, e.g. ["L", "XL"]. */
	sizes?: string[];
	/** INV wsVersion string. */
	wsVersion?: string;
};

export type PromoStandardsWarehouse = {
	id: string | null;
	name: string | null;
	available: number;
	postalCode: string | null;
};

/** One colour × size of a style, as the distributor sees it right now. */
export type PromoStandardsStockLevel = {
	partId: string;
	color: string | null;
	size: string | null;
	description: string | null;
	available: number;
	warehouses: PromoStandardsWarehouse[];
	/** The distributor says it is not coming back. */
	discontinued: boolean;
	/** When the distributor expects to have it again, if it said. */
	backorderDate: string | null;
};

const escapeXml = (value: string) =>
	value
		.replace(/&/gu, '&amp;')
		.replace(/</gu, '&lt;')
		.replace(/>/gu, '&gt;')
		.replace(/"/gu, '&quot;');

const filterArray = (tag: string, values: string[] | undefined, item: string) =>
	values && values.length > 0
		? `\n        <shar:${tag}>${values
				.map(
					(value) =>
						`\n          <shar:${item}>${escapeXml(value)}</shar:${item}>`
				)
				.join('')}\n        </shar:${tag}>`
		: '';

/** SOAP envelope for `getInventoryLevels` (Inventory service 2.0.0). */
export const buildInventoryLevelsEnvelope = (
	input: PromoStandardsInventoryRequest
) => {
	const filters = [
		filterArray('partIdArray', input.partIds, 'partId'),
		filterArray('LabelSizeArray', input.sizes, 'labelSize'),
		filterArray('PartColorArray', input.colors, 'partColor')
	].join('');

	return `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="http://www.promostandards.org/WSDL/Inventory/2.0.0/" xmlns:shar="http://www.promostandards.org/WSDL/Inventory/2.0.0/SharedObjects/">
  <soapenv:Header/>
  <soapenv:Body>
    <ns:GetInventoryLevelsRequest>
      <shar:wsVersion>${escapeXml(input.wsVersion ?? '2.0.0')}</shar:wsVersion>
      <shar:id>${escapeXml(input.credentials.accountId)}</shar:id>
      <shar:password>${escapeXml(input.credentials.password)}</shar:password>
      <shar:productId>${escapeXml(input.productId)}</shar:productId>${
			filters ? `\n      <ns:Filter>${filters}\n      </ns:Filter>` : ''
		}
    </ns:GetInventoryLevelsRequest>
  </soapenv:Body>
</soapenv:Envelope>`;
};

// --- minimal XML reading (the INV response is flat and namespaced) ---

const decodeEntities = (value: string) =>
	value
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
		.replace(/&lt;/gu, '<')
		.replace(/&gt;/gu, '>')
		.replace(/&quot;/gu, '"')
		.replace(/&#39;|&apos;/gu, "'")
		.replace(/&amp;/gu, '&')
		.trim();

/** All blocks named `tag` (namespace-agnostic) inside `xml`. */
const blocks = (xml: string, tag: string) => {
	const out: string[] = [];
	const open = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>`, 'gu');
	for (const match of xml.matchAll(open)) {
		const start = match.index ?? 0;
		const close = new RegExp(`</(?:[\\w-]+:)?${tag}>`, 'gu');
		close.lastIndex = start + match[0].length;
		const end = close.exec(xml);
		if (!end) break;
		out.push(xml.slice(start + match[0].length, end.index));
	}

	return out;
};

/** First text value for `tag` (namespace-agnostic). */
const text = (xml: string, tag: string) => {
	const match = new RegExp(
		`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`,
		'u'
	).exec(xml);

	return match ? decodeEntities(match[1] ?? '') : null;
};

/** Quantity blocks carry the number in a nested `<value>`; some suppliers put
 *  it straight in the element. Both are read the same way. */
const quantity = (xml: string | null) => {
	if (!xml) return 0;
	const raw = text(xml, 'value') ?? decodeEntities(xml);
	const parsed = Number.parseFloat(raw);

	return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
};

const block = (xml: string, tag: string) => blocks(xml, tag)[0] ?? null;

const truthy = (value: string | null) =>
	value !== null && /^(true|yes|1)$/iu.test(value.trim());

/** The distributor's own error text, when it refused the call. Suppliers
 *  answer a bad password with a SOAP fault, not an HTTP error. */
export const inventoryFault = (xml: string) => {
	const fault = block(xml, 'Fault') ?? block(xml, 'ServiceMessageArray');
	if (!fault) return null;

	return (
		text(fault, 'faultstring') ??
		text(fault, 'description') ??
		text(fault, 'message') ??
		'The distributor refused the request.'
	);
};
/** The same levels in the supplier contract's page shape, for code that
 *  speaks `SupplierInventoryPage` rather than PromoStandards. */
export const inventoryPageFrom = (
	levels: PromoStandardsStockLevel[]
): SupplierInventoryPage => ({
	cursor: null,
	hasMore: false,
	records: levels.map((level) => ({
		available: level.available,
		backorderDate: level.backorderDate,
		discontinued: level.discontinued,
		sku: level.partId,
		supplierSku: level.partId,
		variantId: level.partId
	}))
});
/** Parse a `getInventoryLevels` response into one row per colour × size. */
export const parseInventoryLevels = (
	xml: string
): PromoStandardsStockLevel[] =>
	blocks(xml, 'ProductVariationInventory').flatMap((variation) => {
		const partId = text(variation, 'partId');
		if (!partId) return [];
		const warehouses = blocks(variation, 'InventoryLocation').map(
			(location) => ({
				available: quantity(
					block(location, 'inventoryLocationQuantity')
				),
				id: text(location, 'inventoryLocationId'),
				name: text(location, 'inventoryLocationName'),
				postalCode: text(location, 'postalCode')
			})
		);
		const stated = block(variation, 'quantityAvailable');

		return [
			{
				available: stated
					? quantity(stated)
					: warehouses.reduce(
							(total, house) => total + house.available,
							0
						),
				backorderDate: text(variation, 'expectedInventoryDate'),
				color: text(variation, 'partColor'),
				description: text(variation, 'partDescription'),
				discontinued:
					truthy(text(variation, 'isDiscontinued')) ||
					truthy(text(variation, 'discontinued')),
				partId,
				size: text(variation, 'labelSize'),
				warehouses
			}
		];
	});
