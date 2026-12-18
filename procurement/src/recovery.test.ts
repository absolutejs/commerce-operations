import { expect, test } from 'bun:test';
import { createHttpProcurementAdapter, procurementDigest } from './index.js';
test('bind a redacted receipt to the exact transmitted document without retransmitting', async () => {
	const document = {
		kind: 'x12-850',
		contentType: 'application/edi-x12',
		idempotencyKey: 'stable',
		payload: 'PRIVATE_MARKER',
		reference: 'PO-1'
	} as const;
	const receipt = {
		kind: document.kind,
		idempotencyKey: 'stable',
		reference: 'PO-1',
		externalId: 'upstream',
		status: 'accepted',
		digest: await procurementDigest(document),
		metadata: { private: 'PRIVATE_MARKER' }
	};
	let response: unknown = receipt,
		posts = 0;
	const input = {
		id: 'test',
		url: 'https://partner.test/orders',
		statusUrl: 'https://partner.test/status',
		fetchImpl: async (url: string, init: RequestInit) => {
			expect(init.redirect).toBe('error');
			expect(new Headers(init.headers).get('Idempotency-Key')).toBe('stable');
			if (init.method === 'POST') {
				posts++;
				throw Error('lost connection');
			}
			expect(init.method).toBe('GET');
			expect(init.body).toBeUndefined();
			expect(url).toBe('https://partner.test/status');
			return response
				? Response.json(response)
				: new Response(null, { status: 404 });
		}
	};
	const adapter = createHttpProcurementAdapter(input);
	await expect(adapter.transmit(document)).rejects.toThrow();
	expect(await adapter.inspect(document)).toEqual({
		state: 'matched',
		result: { externalId: 'upstream', status: 'accepted' }
	});
	expect((await adapter.inspect({ ...document, payload: 'other' })).state).toBe(
		'conflict'
	);
	for (const patch of [
		{ status: 'unknown' },
		{ externalId: '' },
		{ kind: 'x12-855' },
		{ reference: 'other' },
		{ idempotencyKey: 'other' },
		{ digest: 'bad' }
	]) {
		response = { ...receipt, ...patch };
		expect((await adapter.inspect(document)).state).toBe('conflict');
	}
	response = null;
	expect((await adapter.inspect(document)).state).toBe('unavailable');
	expect(
		(
			await createHttpProcurementAdapter({
				...input,
				statusUrl: undefined
			}).inspect(document)
		).state
	).toBe('unsupported');
	expect(() =>
		createHttpProcurementAdapter({ ...input, statusUrl: 'https://other.test/' })
	).toThrow();
	expect(posts).toBe(1);
});
