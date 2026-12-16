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

export const createHttpProcurementAdapter = (
	input: HttpProcurementAdapterInput
): ProcurementAdapter => ({
	id: input.id,
	transmit: async (document) => {
		const response = await fetch(input.url, {
			body: JSON.stringify(document),
			headers: {
				'content-type': 'application/json',
				...(input.token
					? { authorization: `Bearer ${input.token}` }
					: {})
			},
			method: 'POST'
		});
		if (!response.ok)
			throw new Error(
				`Procurement request failed with HTTP ${response.status}`
			);

		return (await response.json()) as ProcurementResult;
	}
});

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
			segment
				.map((element) => String(element).replace(/[~*]/gu, ''))
				.join('*')
		)
		.join('~')}~`;
};
