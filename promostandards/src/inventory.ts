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
import { block, blocks, decodeEntities, escapeXml, text } from './xml.js';
import { PromoStandardsError, promoStandardsFault } from './errors.js';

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

const filterArray = (
	tag: string,
	values: string[] | undefined,
	item: string
) =>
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

/** Quantity blocks carry the number in a nested `<value>`; some suppliers put
 *  it straight in the element. Both are read the same way. */
const quantity = (xml: string | null) => {
	if (!xml) return 0;
	const raw = text(xml, 'value') ?? decodeEntities(xml);
	const parsed = Number.parseFloat(raw);
	// A quantity that is there but can't be read is not zero stock.
	if (!Number.isFinite(parsed))
		throw new PromoStandardsError(
			`PromoStandards inventory: a quantity reads "${raw.slice(0, 40)}", not a number`,
			{ failure: 'invalid' }
		);

	return Math.max(0, Math.round(parsed));
};

const truthy = (value: string | null) =>
	value !== null && /^(true|yes|1)$/iu.test(value.trim());

/** The distributor's own error text, when it refused the call. Suppliers
 *  answer a bad password with a SOAP fault, not an HTTP error. */
export const inventoryFault = (xml: string) =>
	promoStandardsFault(xml)?.message ?? null;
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
export const parseInventoryLevels = (xml: string): PromoStandardsStockLevel[] =>
	[
		// 2.0.0 names a row PartInventory; 1.x called it
		// ProductVariationInventory, and some distributors still answer so.
		...blocks(xml, 'PartInventory'),
		...blocks(xml, 'ProductVariationInventory')
	].flatMap((variation) => {
		const partId = text(variation, 'partId');
		if (!partId) return [];
		const warehouses = blocks(variation, 'InventoryLocation').map(
			(location) => ({
				available: quantity(block(location, 'inventoryLocationQuantity')),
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
					: warehouses.reduce((total, house) => total + house.available, 0),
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
