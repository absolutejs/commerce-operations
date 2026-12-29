export type ProcurementDocumentKind =
	| 'cxml-order-request'
	| 'cxml-punchout-order-message'
	| 'cxml-punchout-setup-response'
	| 'x12-810'
	| 'x12-850'
	| 'x12-855'
	| 'x12-856';

export type ProcurementDocument = {
	contentType: 'application/edi-x12' | 'text/xml';
	idempotencyKey: string;
	kind: ProcurementDocumentKind;
	payload: string;
	reference: string;
};

export type ProcurementResult = {
	externalId: string;
	metadata?: Record<string, unknown>;
	status: 'accepted' | 'failed' | 'pending';
};

export type ProcurementAdapter = {
	id: string;
	transmit(document: ProcurementDocument): Promise<ProcurementResult>;
};

export type HttpProcurementAdapterInput = {
	id: string;
	token?: string;
	url: string;
	statusUrl?: string;
	fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
};

export type CxmlOrderItem = {
	description: string;
	quantity: number;
	supplierPartId: string;
	unitPrice: string;
};

export type CxmlOrderRequestInput = {
	buyerCookie: string;
	currency: string;
	deliverTo: string;
	deploymentMode?: 'production' | 'test';
	items: CxmlOrderItem[];
	orderId: string;
	sharedSecret: string;
	supplierDomain: string;
	timestamp?: string;
};

/** What a procurement failure means, as `@absolutejs/commerce/health`
 *  reads it from `commerceFailure`. */
export type ProcurementFailureKind =
	| 'allowance'
	| 'busy'
	| 'credentials'
	| 'down'
	| 'invalid'
	| 'rejected'
	| 'timeout';

export type ProcurementObservation =
	| { state: 'matched'; result: ProcurementResult }
	| { state: 'conflict' | 'unsupported' }
	| {
			state: 'unavailable';
			/** Why the vendor couldn't be asked, so a recovery that keeps
			 *  finding it unavailable can tell a refused key from an outage. */
			failure: ProcurementFailureKind;
			reason: string;
	  };

const MAX_BODY_IN_MESSAGE = 300;

const failureForStatus = (status: number): ProcurementFailureKind => {
	if (status === 401 || status === 403) return 'credentials';
	if (status === 402) return 'allowance';
	if (status === 429) return 'busy';
	if (status === 408 || status === 504) return 'timeout';
	if (status >= 500) return 'down';

	return 'rejected';
};

/** A procurement call that failed: its HTTP status when there was one, the
 *  start of the vendor's answer, and what it means (`commerceFailure`). */
export class ProcurementRequestError extends Error {
	readonly body?: string;
	readonly commerceFailure: ProcurementFailureKind;
	readonly status?: number;

	constructor(
		message: string,
		facts: {
			body?: string;
			cause?: unknown;
			failure: ProcurementFailureKind;
			status?: number;
		}
	) {
		super(message, { cause: facts.cause });
		this.name = 'ProcurementRequestError';
		this.body = facts.body;
		this.commerceFailure = facts.failure;
		this.status = facts.status;
	}
}

const unreachable = (error: unknown) =>
	error instanceof ProcurementRequestError
		? error
		: new ProcurementRequestError(
				error instanceof Error && error.name === 'TimeoutError'
					? 'Procurement request timed out'
					: `Procurement request failed: ${
							error instanceof Error ? error.message : String(error)
						}`,
				{
					cause: error,
					failure:
						error instanceof Error && error.name === 'TimeoutError'
							? 'timeout'
							: 'down'
				}
			);

const refused = async (response: Response) => {
	const body = (await response.text().catch(() => '')).slice(
		0,
		MAX_BODY_IN_MESSAGE
	);

	return new ProcurementRequestError(
		`Procurement request failed with HTTP ${response.status}${body ? `: ${body}` : ''}`,
		{
			body,
			failure: failureForStatus(response.status),
			status: response.status
		}
	);
};

const readJson = async (response: Response) => {
	const text = await response.text();
	try {
		const parsed: unknown = JSON.parse(text);

		return parsed;
	} catch (error) {
		throw new ProcurementRequestError(
			'Procurement vendor answered with a body that is not JSON',
			{
				body: text.slice(0, MAX_BODY_IN_MESSAGE),
				cause: error,
				failure: 'invalid'
			}
		);
	}
};

export const procurementDigest = async (document: ProcurementDocument) => {
	const bytes = new TextEncoder().encode(
		JSON.stringify([
			document.kind,
			document.contentType,
			document.reference,
			document.idempotencyKey,
			document.payload
		])
	);
	return Array.from(
		new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
		(b) => b.toString(16).padStart(2, '0')
	).join('');
};

const validIdentity = (text: string) =>
	typeof text === 'string' && /^[!-~]{1,200}$/u.test(text);
const validResult = (
	value: unknown
): value is ProcurementResult & Record<string, unknown> => {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const data = value as ProcurementResult;
	return (
		typeof data.externalId === 'string' &&
		!!data.externalId.trim() &&
		['accepted', 'failed', 'pending'].includes(data.status)
	);
};
export const createHttpProcurementAdapter = (
	input: HttpProcurementAdapterInput
): ProcurementAdapter & {
	inspect(document: ProcurementDocument): Promise<ProcurementObservation>;
} => {
	const url = new URL(input.url);
	const status = input.statusUrl ? new URL(input.statusUrl) : undefined;
	for (const endpoint of [url, status])
		if (
			endpoint &&
			(endpoint.origin !== url.origin ||
				endpoint.protocol !== 'https:' ||
				endpoint.username ||
				endpoint.password ||
				endpoint.hash)
		)
			throw Error('Use trusted same-origin HTTPS procurement endpoints');
	const read = input.fetchImpl ?? fetch;
	const headers = (key: string) => {
		if (!validIdentity(key)) throw Error('Invalid procurement idempotency key');
		return {
			'Idempotency-Key': key,
			...(input.token ? { authorization: 'Bearer ' + input.token } : {})
		};
	};
	return {
		id: input.id,
		async transmit(document) {
			if (!document.reference?.trim() || !document.payload?.trim())
				throw Error('Missing procurement document or reference');
			const sent = headers(document.idempotencyKey);
			const response = await read(url.href, {
				method: 'POST',
				redirect: 'error',
				signal: AbortSignal.timeout(30000),
				headers: { ...sent, 'content-type': 'application/json' },
				body: JSON.stringify(document)
			}).catch((error: unknown) => {
				throw unreachable(error);
			});
			if (!response.ok) throw await refused(response);
			const result = await readJson(response).catch((error: unknown) => {
				throw unreachable(error);
			});
			if (!validResult(result))
				throw new ProcurementRequestError(
					'Unconfirmed procurement submission: the vendor answered without an externalId and status',
					{
						body: JSON.stringify(result).slice(0, MAX_BODY_IN_MESSAGE),
						failure: 'invalid'
					}
				);
			return result;
		},
		async inspect(document) {
			if (!status) return { state: 'unsupported' };
			const snapshot = { ...document };
			if (
				!validIdentity(snapshot.idempotencyKey) ||
				!snapshot.reference?.trim() ||
				!snapshot.payload?.trim()
			)
				return { state: 'conflict' };
			try {
				const response = await read(status.href, {
					method: 'GET',
					cache: 'no-store',
					redirect: 'error',
					signal: AbortSignal.timeout(30000),
					headers: headers(snapshot.idempotencyKey)
				});
				if (!response.ok) throw await refused(response);
				const data = await readJson(response);
				if (
					!validResult(data) ||
					data.idempotencyKey !== snapshot.idempotencyKey ||
					data.reference !== snapshot.reference ||
					data.kind !== snapshot.kind ||
					data.digest !== (await procurementDigest(snapshot))
				)
					return { state: 'conflict' };
				return {
					state: 'matched',
					result: { externalId: data.externalId, status: data.status }
				};
			} catch (error) {
				// Recovery decides what to do; the cause travels with the answer.
				const failure = unreachable(error);
				return {
					failure: failure.commerceFailure,
					reason: failure.message,
					state: 'unavailable'
				};
			}
		}
	};
};

const escapeXml = (value: string) =>
	value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');

// Multiply the decimal text sent on the wire, without introducing binary
// floating-point rounding or assuming a two-decimal currency.
const orderTotal = (items: CxmlOrderItem[]) => {
	let total = 0n;
	let scale = 0;
	for (const { quantity, unitPrice } of items) {
		if (!Number.isFinite(quantity) || quantity <= 0)
			throw new RangeError('Expected a positive finite cXML quantity');
		const price = unitPrice.trim();
		if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(price))
			throw new TypeError('Expected a decimal cXML unit price');

		// String(number) uses exponential notation for very small or large
		// quantities. Its exponent is bounded by the finite number range.
		const [amount, exponent = '0'] = String(quantity).split('e');
		const fraction = (value: string) => value.split('.')[1]?.length ?? 0;
		const lineScale = fraction(price) + fraction(amount) - Number(exponent);
		const line = BigInt(price.replace('.', '')) * BigInt(amount.replace('.', ''));
		if (lineScale > scale) {
			total *= 10n ** BigInt(lineScale - scale);
			scale = lineScale;
		}
		total += line * 10n ** BigInt(scale - lineScale);
	}
	if (!scale) return String(total);
	const digits = String(total < 0n ? -total : total).padStart(scale + 1, '0');
	return (total < 0n ? '-' : '') + digits.slice(0, -scale) + '.' + digits.slice(-scale);
};

export const buildCxmlOrderRequest = (input: CxmlOrderRequestInput) => {
	const total = orderTotal(input.items);
	const timestamp = input.timestamp ?? new Date().toISOString();
	const items = input.items
		.map(
			(item, index) =>
				`<ItemOut quantity="${item.quantity}" lineNumber="${index + 1}"><ItemID><SupplierPartID>${escapeXml(item.supplierPartId)}</SupplierPartID></ItemID><ItemDetail><UnitPrice><Money currency="${escapeXml(input.currency)}">${escapeXml(item.unitPrice)}</Money></UnitPrice><Description xml:lang="en">${escapeXml(item.description)}</Description><UnitOfMeasure>EA</UnitOfMeasure></ItemDetail></ItemOut>`
		)
		.join('');

	return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE cXML SYSTEM "http://xml.cxml.org/schemas/cXML/1.2.063/cXML.dtd"><cXML payloadID="${escapeXml(input.orderId)}" timestamp="${escapeXml(timestamp)}"><Header><From><Credential domain="NetworkID"><Identity>${escapeXml(input.buyerCookie)}</Identity></Credential></From><To><Credential domain="DUNS"><Identity>${escapeXml(input.supplierDomain)}</Identity></Credential></To><Sender><Credential domain="NetworkID"><Identity>${escapeXml(input.buyerCookie)}</Identity><SharedSecret>${escapeXml(input.sharedSecret)}</SharedSecret></Credential><UserAgent>AbsoluteJS Commerce Operations</UserAgent></Sender></Header><Request deploymentMode="${input.deploymentMode ?? 'test'}"><OrderRequest><OrderRequestHeader orderID="${escapeXml(input.orderId)}" orderDate="${escapeXml(timestamp)}" type="new"><Total><Money currency="${escapeXml(input.currency)}">${total}</Money></Total><ShipTo><Address><Name xml:lang="en">${escapeXml(input.deliverTo)}</Name></Address></ShipTo></OrderRequestHeader>${items}</OrderRequest></Request></cXML>`;
};

export const buildX12 = (segments: Array<Array<string | number>>) => {
	if (segments.length === 0)
		throw new Error('At least one X12 segment is required');
	if (segments.some((segment) => !segment[0]))
		throw new Error('Every X12 segment needs an identifier');

	return `${segments
		.map((segment) =>
			segment.map((element) => String(element).replace(/[~*]/gu, '')).join('*')
		)
		.join('~')}~`;
};
