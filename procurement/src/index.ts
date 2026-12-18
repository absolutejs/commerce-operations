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

export type ProcurementObservation =
	| { state: 'matched'; result: ProcurementResult }
	| { state: 'conflict' | 'unavailable' | 'unsupported' };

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
const validResult = (value: unknown): value is ProcurementResult & Record<string,unknown> => {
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
			const response = await read(url.href, {
				method: 'POST',
				redirect: 'error',
				signal: AbortSignal.timeout(30000),
				headers: {
					...headers(document.idempotencyKey),
					'content-type': 'application/json'
				},
				body: JSON.stringify(document)
			});
			if (!response.ok)
				throw Error('Procurement request failed with HTTP ' + response.status);
			const result: unknown = await response.json();
			if (!validResult(result))
				throw Error('Unconfirmed procurement submission');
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
				if (!response.ok) return { state: 'unavailable' };
				const data = (await response.json()) as Record<string, unknown>;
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
			} catch {
				return { state: 'unavailable' };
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

export const buildCxmlOrderRequest = (input: CxmlOrderRequestInput) => {
	const timestamp = input.timestamp ?? new Date().toISOString();
	const items = input.items
		.map(
			(item, index) =>
				`<ItemOut quantity="${item.quantity}" lineNumber="${index + 1}"><ItemID><SupplierPartID>${escapeXml(item.supplierPartId)}</SupplierPartID></ItemID><ItemDetail><UnitPrice><Money currency="${escapeXml(input.currency)}">${escapeXml(item.unitPrice)}</Money></UnitPrice><Description xml:lang="en">${escapeXml(item.description)}</Description><UnitOfMeasure>EA</UnitOfMeasure></ItemDetail></ItemOut>`
		)
		.join('');

	return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE cXML SYSTEM "http://xml.cxml.org/schemas/cXML/1.2.063/cXML.dtd"><cXML payloadID="${escapeXml(input.orderId)}" timestamp="${escapeXml(timestamp)}"><Header><From><Credential domain="NetworkID"><Identity>${escapeXml(input.buyerCookie)}</Identity></Credential></From><To><Credential domain="DUNS"><Identity>${escapeXml(input.supplierDomain)}</Identity></Credential></To><Sender><Credential domain="NetworkID"><Identity>${escapeXml(input.buyerCookie)}</Identity><SharedSecret>${escapeXml(input.sharedSecret)}</SharedSecret></Credential><UserAgent>AbsoluteJS Commerce Operations</UserAgent></Sender></Header><Request deploymentMode="${input.deploymentMode ?? 'test'}"><OrderRequest><OrderRequestHeader orderID="${escapeXml(input.orderId)}" orderDate="${escapeXml(timestamp)}" type="new"><Total><Money currency="${escapeXml(input.currency)}">0</Money></Total><ShipTo><Address><Name xml:lang="en">${escapeXml(input.deliverTo)}</Name></Address></ShipTo></OrderRequestHeader>${items}</OrderRequest></Request></cXML>`;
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
