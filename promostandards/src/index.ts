import type {
	ProviderResult,
	SupplierInventoryPage,
	SupplierOperationsAdapter,
	SupplierPurchaseOrder
} from '@absolutejs/commerce-operations';
import {
	buildInventoryLevelsEnvelope,
	parseInventoryLevels,
	type PromoStandardsStockLevel
} from './inventory.js';
import {
	buildMediaContentEnvelope,
	parseMediaContent,
	toProductMedia,
	type PromoStandardsMediaItem,
	type PromoStandardsMediaRequest,
	type SupplierProductMedia
} from './media.js';

import {
	buildPricingEnvelope,
	parsePartPrices,
	type PromoStandardsPartPrice,
	type PromoStandardsPriceRequest
} from './pricing.js';

import {
	failureForStatus,
	promoStandardsFault,
	PromoStandardsError,
	requireAnswer,
	unreadableRows
} from './errors.js';
import { blocks } from './xml.js';

export * from './errors.js';
export * from './inventory.js';
export * from './media.js';
export * from './pricing.js';

export type PromoStandardsCredentials = {
	accountId: string;
	password: string;
};

export type PromoStandardsTransport = {
	inventoryEndpoint: string;
	purchaseOrderEndpoint: string;
	/** Media Content service endpoint (getMediaContent). Optional: without it
	 *  the adapter cannot pull product photos. */
	mediaEndpoint?: string;
	/** Pricing and Configuration service endpoint. Optional: without it the
	 *  adapter knows no prices. */
	pricingEndpoint?: string;
	soapAction?: {
		inventory?: string;
		media?: string;
		pricing?: string;
		purchaseOrder?: string;
	};
};

export type PromoStandardsInventoryInput = {
	credentials: PromoStandardsCredentials;
	cursor?: string | null;
	limit?: number;
};

export type PromoStandardsPurchaseOrderInput = {
	credentials: PromoStandardsCredentials;
	order: SupplierPurchaseOrder;
};

export type PromoStandardsAdapterInput = {
	credentials: PromoStandardsCredentials;
	id: string;
	/** Only needed for a distributor that departs from the standard, or to
	 *  add purchase-order transmission — inventory and media work without
	 *  one. */
	mapper?: Partial<PromoStandardsMapper>;
	transport: PromoStandardsTransport;
};

export type PromoStandardsStockInput = {
	/** Supplier style id, e.g. "PC61". */
	productId: string;
	/** Narrow to specific parts, colours or sizes. */
	partIds?: string[];
	colors?: string[];
	sizes?: string[];
};

export type PromoStandardsMapper = {
	buildInventoryEnvelope(input: PromoStandardsInventoryInput): string;
	buildPurchaseOrderEnvelope(input: PromoStandardsPurchaseOrderInput): string;
	parseInventory(xml: string): SupplierInventoryPage;
	parsePurchaseOrder(xml: string): ProviderResult;
	/** Override the standard MED 1.1.0 envelope/parse (rarely needed). */
	buildMediaContentEnvelope?(input: PromoStandardsMediaRequest): string;
	parseMediaContent?(xml: string): PromoStandardsMediaItem[];
};

export type PromoStandardsMediaInput = {
	productId: string;
	partId?: string | null;
	/** Stable revision stamp stored on the media (e.g. sync run id). */
	revision?: string | null;
};

export type PromoStandardsAdapter = SupplierOperationsAdapter & {
	/** What the distributor can ship of one style right now, colour × size.
	 *  This is the standard's own shape of the question — there is no
	 *  catalogue-wide feed to sweep. */
	stock(input: PromoStandardsStockInput): Promise<PromoStandardsStockLevel[]>;
	/** Supplier product photos as catalog media (color × view). Empty when
	 *  no media endpoint is configured. */
	media(input: PromoStandardsMediaInput): Promise<SupplierProductMedia[]>;
	/** What this account pays for each part of one style. Empty when no
	 *  pricing endpoint is configured. */
	prices(
		input: Omit<PromoStandardsPriceRequest, 'credentials'>
	): Promise<PromoStandardsPartPrice[]>;
};

// Popular styles run to megabytes and distributors can take ten seconds or
// more to answer; past this they are down, not slow.
const SOAP_TIMEOUT_MS = 45_000;

const unreachable = (url: string, error: unknown) => {
	const timedOut = error instanceof Error && error.name === 'TimeoutError';

	return new PromoStandardsError(
		timedOut
			? `PromoStandards request to ${new URL(url).host} timed out`
			: `PromoStandards request to ${new URL(url).host} failed: ${
					error instanceof Error ? error.message : String(error)
				}`,
		{ cause: error, failure: timedOut ? 'timeout' : 'down' }
	);
};

const postSoap = async (url: string, body: string, action?: string) => {
	const response = await fetch(url, {
		body,
		headers: {
			'content-type': 'text/xml; charset=utf-8',
			...(action ? { SOAPAction: action } : {})
		},
		method: 'POST',
		signal: AbortSignal.timeout(SOAP_TIMEOUT_MS)
	}).catch((error: unknown) => {
		throw unreachable(url, error);
	});
	const xml = await response.text().catch((error: unknown) => {
		throw unreachable(url, error);
	});
	if (!response.ok) {
		const fault = promoStandardsFault(xml);
		throw new PromoStandardsError(
			`PromoStandards request failed with HTTP ${response.status}: ${
				fault?.message ?? xml.slice(0, 500)
			}`,
			{
				body: xml,
				code: fault?.code,
				failure: failureForStatus(response.status, fault?.message),
				status: response.status
			}
		);
	}

	return xml;
};

export const createPromoStandardsAdapter = (
	input: PromoStandardsAdapterInput
): PromoStandardsAdapter => ({
	id: input.id,
	// The standard has no catalogue-wide inventory feed: `getInventoryLevels`
	// answers about one style. A distributor that offers a bulk feed can
	// supply a mapper; everyone else uses `stock()`.
	inventory: async ({ cursor, limit }) => {
		const { buildInventoryEnvelope, parseInventory } = input.mapper ?? {};
		if (!(buildInventoryEnvelope && parseInventory))
			throw new Error(
				'PromoStandards has no catalogue-wide inventory feed — ask for one style with stock(), or supply an inventory mapper.'
			);

		return parseInventory(
			await postSoap(
				input.transport.inventoryEndpoint,
				buildInventoryEnvelope({
					credentials: input.credentials,
					cursor,
					limit
				}),
				input.transport.soapAction?.inventory
			)
		);
	},
	media: async ({ productId, partId, revision }) => {
		const endpoint = input.transport.mediaEndpoint;
		if (!endpoint) return [];
		const request: PromoStandardsMediaRequest = {
			credentials: input.credentials,
			partId: partId ?? null,
			productId
		};
		const xml = await postSoap(
			endpoint,
			(input.mapper?.buildMediaContentEnvelope ?? buildMediaContentEnvelope)(
				request
			),
			input.transport.soapAction?.media ?? 'getMediaContent'
		);
		// A refused call answers 200 with a fault, which would otherwise read
		// as "this style has no photos".
		requireAnswer(xml, 'media', 'GetMediaContentResponse');
		const items = (input.mapper?.parseMediaContent ?? parseMediaContent)(xml);
		const rows = blocks(xml, 'MediaContent').length;
		if (rows > 0 && items.length === 0)
			throw unreadableRows('media', rows, xml);

		return toProductMedia(items, {
			revision: revision ?? null,
			sourceId: input.id
		});
	},
	prices: async (request) => {
		const endpoint = input.transport.pricingEndpoint;
		if (!endpoint) return [];
		const xml = await postSoap(
			endpoint,
			buildPricingEnvelope({ ...request, credentials: input.credentials }),
			input.transport.soapAction?.pricing ?? 'getConfigurationAndPricing'
		);
		// Refusals come back as HTTP 200, as they do for stock.
		requireAnswer(xml, 'pricing', 'GetConfigurationAndPricingResponse');
		const prices = parsePartPrices(xml);
		const rows = blocks(xml, 'Part').length;
		if (rows > 0 && prices.length === 0)
			throw unreadableRows('pricing', rows, xml);

		return prices;
	},
	stock: async ({ colors, partIds, productId, sizes }) => {
		const xml = await postSoap(
			input.transport.inventoryEndpoint,
			buildInventoryLevelsEnvelope({
				colors,
				credentials: input.credentials,
				partIds,
				productId,
				sizes
			}),
			input.transport.soapAction?.inventory ?? 'getInventoryLevels'
		);
		// A refused call answers HTTP 200 with a fault body; without this it
		// would read as "the distributor has none of these".
		requireAnswer(xml, 'inventory', 'GetInventoryLevelsResponse');
		const levels = parseInventoryLevels(xml);
		const rows =
			blocks(xml, 'PartInventory').length +
			blocks(xml, 'ProductVariationInventory').length;
		if (rows > 0 && levels.length === 0)
			throw unreadableRows('inventory', rows, xml);

		return levels;
	},
	// Sending a real order is the one place a wrong envelope costs money, so
	// it stays explicit: a distributor's own mapper, or nothing.
	transmitPurchaseOrder: async (order) => {
		const { buildPurchaseOrderEnvelope, parsePurchaseOrder } =
			input.mapper ?? {};
		if (!(buildPurchaseOrderEnvelope && parsePurchaseOrder))
			throw new Error(
				'No PromoStandards purchase-order mapper configured for this distributor.'
			);

		return parsePurchaseOrder(
			await postSoap(
				input.transport.purchaseOrderEndpoint,
				buildPurchaseOrderEnvelope({
					credentials: input.credentials,
					order
				}),
				input.transport.soapAction?.purchaseOrder
			)
		);
	}
});
