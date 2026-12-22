export type ProviderResult = {
	externalId: string;
	metadata?: Record<string, unknown>;
	status: 'accepted' | 'failed' | 'pending';
};

export type SupplierInventoryRecord = {
	available: number;
	backorderDate?: string | null;
	costCents?: number | null;
	currency?: string;
	discontinued?: boolean;
	sku: string;
	supplierSku?: string | null;
	variantId: string;
};

export type SupplierInventoryPage = {
	cursor?: string | null;
	hasMore: boolean;
	records: SupplierInventoryRecord[];
};

export type SupplierInventoryInput = {
	cursor?: string | null;
	limit?: number;
};

export type SupplierPurchaseOrderLine = {
	description: string;
	quantity: number;
	sku: string;
	supplierSku?: string | null;
	unitCostCents?: number | null;
};

export type SupplierPurchaseOrder = {
	currency: string;
	expectedAt?: string | null;
	lines: SupplierPurchaseOrderLine[];
	number: string;
	shipTo?: Record<string, string | null>;
};

export type SupplierOperationsAdapter = {
	id: string;
	inventory(input: SupplierInventoryInput): Promise<SupplierInventoryPage>;
	transmitPurchaseOrder(order: SupplierPurchaseOrder): Promise<ProviderResult>;
};

export type AccountingDocument = {
	currency: string;
	customerEmail?: string | null;
	externalId: string;
	kind: 'credit' | 'invoice' | 'payment' | 'refund' | 'supplier-bill';
	lines: AccountingDocumentLine[];
	occurredAt: string;
	reference?: string | null;
};

export type AccountingDocumentLine = {
	account?: string;
	amountCents: number;
	description: string;
	taxCents?: number;
};

export type AccountingAdapter = {
	id: string;
	post(document: AccountingDocument): Promise<ProviderResult>;
};

export type NotificationMessage = {
	body: string;
	channel: 'email' | 'push' | 'sms';
	idempotencyKey: string;
	metadata?: Record<string, unknown>;
	recipient: string;
	subject?: string;
};

export type NotificationAdapter = {
	id: string;
	send(message: NotificationMessage): Promise<ProviderResult>;
};

export type DeliveryStop = {
	address: Record<string, string | null>;
	contact?: string | null;
	orderReference: string;
	sequence: number;
};

export type LocalDeliveryAdapter = {
	id: string;
	dispatch(input: LocalDeliveryInput): Promise<ProviderResult>;
};

export type LocalDeliveryInput = {
	driver?: string | null;
	routeId: string;
	serviceDate: string;
	stops: DeliveryStop[];
};

type HttpJsonInput = {
	body?: unknown;
	method?: string;
	timeoutMs?: number;
	token?: string;
};
type HttpSupplierAdapterInput = {
	baseUrl: string;
	id: string;
	/** How long a request may take before it fails. Default 30 s. */
	timeoutMs?: number;
	token?: string;
};
type WebhookAdapterInput = {
	id: string;
	/** How long a request may take before it fails. Default 30 s. */
	timeoutMs?: number;
	token?: string;
	url: string;
};

/** What a provider failure means, as `@absolutejs/commerce/health` reads it.
 *  `allowance` and `credentials` last until someone fixes the account. */
export type CommerceFailureKind =
	| 'allowance'
	| 'busy'
	| 'credentials'
	| 'down'
	| 'error'
	| 'invalid'
	| 'rejected'
	| 'timeout';

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_BODY_IN_MESSAGE = 300;

/** The kind of failure an HTTP status means. */
export const commerceFailureForStatus = (
	status: number
): CommerceFailureKind => {
	if (status === 401 || status === 403) return 'credentials';
	if (status === 402) return 'allowance';
	if (status === 429) return 'busy';
	if (status === 408 || status === 504) return 'timeout';
	if (status >= 500) return 'down';
	if (status >= 400) return 'rejected';

	return 'error';
};

/** A provider call that failed: its HTTP status when there was one, the start
 *  of its answer, and what the failure means (`commerceFailure`). */
export class ProviderRequestError extends Error {
	readonly body?: string;
	readonly commerceFailure: CommerceFailureKind;
	readonly status?: number;

	constructor(
		message: string,
		facts: {
			body?: string;
			cause?: unknown;
			failure: CommerceFailureKind;
			status?: number;
		}
	) {
		super(message, { cause: facts.cause });
		this.name = 'ProviderRequestError';
		this.body = facts.body;
		this.commerceFailure = facts.failure;
		this.status = facts.status;
	}
}

const requestFailure = (url: string, error: unknown) => {
	const name = error instanceof Error ? error.name : '';
	const timedOut = name === 'TimeoutError';

	return new ProviderRequestError(
		timedOut
			? `Provider request to ${new URL(url).host} timed out`
			: `Provider request to ${new URL(url).host} failed: ${
					error instanceof Error ? error.message : String(error)
				}`,
		{ cause: error, failure: timedOut ? 'timeout' : 'down' }
	);
};

const invalidAnswer = (url: string, why: string, body?: string) =>
	new ProviderRequestError(
		`Provider at ${new URL(url).host} answered with ${why}`,
		{ body: body?.slice(0, MAX_BODY_IN_MESSAGE), failure: 'invalid' }
	);

const httpJson = async (url: string, input: HttpJsonInput) => {
	const response = await fetch(url, {
		body: input.body === undefined ? undefined : JSON.stringify(input.body),
		headers: {
			accept: 'application/json',
			...(input.body === undefined
				? {}
				: { 'content-type': 'application/json' }),
			...(input.token ? { authorization: `Bearer ${input.token}` } : {})
		},
		method: input.method ?? (input.body === undefined ? 'GET' : 'POST'),
		signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS)
	}).catch((error: unknown) => {
		throw requestFailure(url, error);
	});
	const text = await response.text().catch((error: unknown) => {
		throw requestFailure(url, error);
	});
	if (!response.ok)
		throw new ProviderRequestError(
			`Provider request failed with HTTP ${response.status}${
				text ? `: ${text.slice(0, MAX_BODY_IN_MESSAGE)}` : ''
			}`,
			{
				body: text.slice(0, MAX_BODY_IN_MESSAGE),
				failure: commerceFailureForStatus(response.status),
				status: response.status
			}
		);
	try {
		const parsed: unknown = JSON.parse(text);

		return parsed;
	} catch {
		throw invalidAnswer(url, 'a body that is not JSON', text);
	}
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const RESULT_STATUSES: readonly unknown[] = ['accepted', 'failed', 'pending'];

/* A provider's answer is checked against the contract, so an error body or an
 * empty object is a failure, not a result with nothing in it. */
const providerResult = async (url: string, input: HttpJsonInput) => {
	const answer = await httpJson(url, input);
	if (
		!isRecord(answer) ||
		typeof answer.externalId !== 'string' ||
		!RESULT_STATUSES.includes(answer.status)
	)
		throw invalidAnswer(
			url,
			'something other than a result (externalId and status)',
			JSON.stringify(answer)
		);
	if (answer.metadata !== undefined && !isRecord(answer.metadata))
		throw invalidAnswer(url, 'result metadata that is not an object');

	// The checks above are the contract's fields.
	return answer as ProviderResult;
};

const isInventoryRecord = (value: unknown) =>
	isRecord(value) &&
	typeof value.sku === 'string' &&
	typeof value.variantId === 'string' &&
	typeof value.available === 'number' &&
	Number.isFinite(value.available);

const inventoryPage = async (url: string, input: HttpJsonInput) => {
	const answer = await httpJson(url, input);
	if (
		!isRecord(answer) ||
		!Array.isArray(answer.records) ||
		typeof answer.hasMore !== 'boolean'
	)
		throw invalidAnswer(
			url,
			'something other than an inventory page (records and hasMore)',
			JSON.stringify(answer)
		);
	const unreadable = answer.records.findIndex(
		(record) => !isInventoryRecord(record)
	);
	if (unreadable >= 0)
		throw invalidAnswer(
			url,
			`inventory record ${unreadable} without a sku, variantId and a number available`,
			JSON.stringify(answer.records[unreadable])
		);

	// The checks above are the contract's fields.
	return answer as SupplierInventoryPage;
};

export const createHttpSupplierAdapter = (
	input: HttpSupplierAdapterInput
): SupplierOperationsAdapter => ({
	id: input.id,
	inventory: ({ cursor, limit }) => {
		const url = new URL('/inventory', input.baseUrl);
		if (cursor) url.searchParams.set('cursor', cursor);
		if (limit) url.searchParams.set('limit', String(limit));

		return inventoryPage(url.toString(), {
			timeoutMs: input.timeoutMs,
			token: input.token
		});
	},
	transmitPurchaseOrder: (order) =>
		providerResult(new URL('/purchase-orders', input.baseUrl).toString(), {
			body: order,
			timeoutMs: input.timeoutMs,
			token: input.token
		})
});

export const createWebhookAccountingAdapter = (
	input: WebhookAdapterInput
): AccountingAdapter => ({
	id: input.id,
	post: (document) =>
		providerResult(input.url, {
			body: document,
			timeoutMs: input.timeoutMs,
			token: input.token
		})
});

export const createWebhookDeliveryAdapter = (
	input: WebhookAdapterInput
): LocalDeliveryAdapter => ({
	id: input.id,
	dispatch: (route) =>
		providerResult(input.url, {
			body: route,
			timeoutMs: input.timeoutMs,
			token: input.token
		})
});

export const createWebhookNotificationAdapter = (
	input: WebhookAdapterInput
): NotificationAdapter => ({
	id: input.id,
	send: (message) =>
		providerResult(input.url, {
			body: message,
			timeoutMs: input.timeoutMs,
			token: input.token
		})
});

export type Tender = {
	amountCents: number;
	kind: 'card' | 'cash' | 'check' | 'credit' | 'external';
	reference?: string | null;
};

export const validateTenders = (totalCents: number, tenders: Tender[]) => {
	if (!Number.isInteger(totalCents) || totalCents < 0)
		throw new Error('Transaction total must be a positive integer');
	if (tenders.length === 0) throw new Error('At least one tender is required');
	if (
		tenders.some(
			(tender) =>
				!Number.isInteger(tender.amountCents) || tender.amountCents <= 0
		)
	)
		throw new Error('Every tender amount must be a positive integer');
	const tendered = tenders.reduce((sum, tender) => sum + tender.amountCents, 0);
	if (tendered < totalCents) throw new Error('Transaction is underpaid');

	return { changeCents: tendered - totalCents, tenderedCents: tendered };
};

export type BarcodeIntent =
	'consume' | 'pack' | 'produce' | 'qc' | 'receive' | 'ship' | 'start';

export type IdentifierType =
	| 'customer-sku'
	| 'ean'
	| 'gtin'
	| 'internal-sku'
	| 'manufacturer-color'
	| 'manufacturer-size'
	| 'manufacturer-style'
	| 'mpn'
	| 'supplier-sku'
	| 'upc';

export const normalizeIdentifier = (type: IdentifierType, value: string) => {
	const trimmed = value.trim();
	if (!trimmed) throw new Error('Identifier is required');
	if (type === 'gtin' || type === 'upc' || type === 'ean')
		return trimmed.replace(/[^0-9]/gu, '');

	return trimmed.toUpperCase().replace(/\s+/gu, '-');
};

export { validateGtin } from '@absolutejs/commerce-barcodes';

export type ConfigurationIdentity = {
	artworkRevision: number;
	blankVariantId: string;
	designId: string;
	personalization?: Record<string, string>;
	placementRevision: number;
};

const stableValue = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(stableValue);
	if (value && typeof value === 'object')
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>)
				.sort(([left], [right]) => left.localeCompare(right))
				.map(([key, entry]) => [key, stableValue(entry)])
		);

	return value;
};

export const configurationKey = async (identity: ConfigurationIdentity) => {
	const serialized = JSON.stringify(stableValue(identity));
	const digest = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(serialized)
	);

	return `cfg_${[...new Uint8Array(digest)]
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('')}`;
};

export type ShopFloorState =
	| 'awaiting-receipt'
	| 'packed'
	| 'production-complete'
	| 'production-ready'
	| 'qc-approved'
	| 'shipped'
	| 'staged';

const SHOP_FLOOR_TRANSITIONS: Record<
	BarcodeIntent,
	Partial<Record<ShopFloorState, ShopFloorState>>
> = {
	consume: { staged: 'production-ready' },
	pack: { 'qc-approved': 'packed' },
	produce: { 'production-ready': 'production-complete' },
	qc: { 'production-complete': 'qc-approved' },
	receive: { 'awaiting-receipt': 'staged' },
	ship: { packed: 'shipped' },
	start: { staged: 'production-ready' }
};

export const nextShopFloorState = (
	state: ShopFloorState,
	intent: BarcodeIntent
) => SHOP_FLOOR_TRANSITIONS[intent][state] ?? null;

export type CorporateOrderReference = {
	approverEmail?: string;
	campaignCode?: string;
	costCenter?: string;
	customerPo?: string;
	customerProductNumber?: string;
	departmentCode?: string;
	locationCode?: string;
	projectCode?: string;
};

export const normalizeBarcode = (value: string) => {
	const normalized = value.trim().replace(/\s+/gu, '').slice(0, 255);
	if (normalized.length < 3) throw new Error('Barcode is too short');

	return normalized;
};

export type ReservationExpiryPolicy = {
	depositMinutes: number;
	quoteMinutes: number;
	retailMinutes: number;
};

type ReservationKind = 'deposit' | 'quote' | 'retail';

export const reservationExpiresAt = (
	createdAt: Date,
	kind: ReservationKind,
	policy: ReservationExpiryPolicy
) => {
	const minutes: Record<ReservationKind, number> = {
		deposit: policy.depositMinutes,
		quote: policy.quoteMinutes,
		retail: policy.retailMinutes
	};

	return new Date(createdAt.getTime() + minutes[kind] * 60_000);
};

export type PriceRule = {
	adjustmentBps: number;
	brand?: string | null;
	category?: string | null;
	minimumQuantity?: number;
	productId?: string | null;
};

export type PriceContext = {
	brand?: string | null;
	category?: string | null;
	productId?: string | null;
};

export const applyContractPrice = (
	baseCents: number,
	quantity: number,
	context: PriceContext,
	rules: PriceRule[]
) => {
	const matching = rules.filter(
		(rule) =>
			quantity >= (rule.minimumQuantity ?? 1) &&
			(!rule.brand || rule.brand === context.brand) &&
			(!rule.category || rule.category === context.category) &&
			(!rule.productId || rule.productId === context.productId)
	);
	const specificity = (rule: PriceRule) =>
		Number(Boolean(rule.productId)) * 4 +
		Number(Boolean(rule.brand)) * 2 +
		Number(Boolean(rule.category));
	const best = matching
		.sort(
			(left, right) =>
				specificity(right) - specificity(left) ||
				left.adjustmentBps - right.adjustmentBps
		)
		.at(0);

	return best
		? Math.max(0, Math.round(baseCents * (1 + best.adjustmentBps / 10_000)))
		: baseCents;
};

export type CommissionRule = {
	rateBps: number;
	revenueBasis: 'gross-margin' | 'net-revenue';
};

export type CommissionInput = {
	grossMarginCents: number;
	netRevenueCents: number;
};

export const commissionCents = (input: CommissionInput, rule: CommissionRule) =>
	Math.max(
		0,
		Math.round(
			(rule.revenueBasis === 'gross-margin'
				? input.grossMarginCents
				: input.netRevenueCents) *
				(rule.rateBps / 10_000)
		)
	);
