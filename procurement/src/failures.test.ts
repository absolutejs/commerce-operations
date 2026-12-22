// Procurement failures keep their status and meaning; an inspection that
// can't reach the vendor still answers "unavailable", but says why.
import { expect, test } from 'bun:test';
import {
	createHttpProcurementAdapter,
	ProcurementRequestError
} from './index.js';

const document = {
	contentType: 'application/json',
	idempotencyKey: 'po-1',
	kind: 'cxml',
	payload: '{}',
	reference: 'PO-1'
} as never;

const adapterAnswering = (answer: () => Response | Promise<Response>) =>
	createHttpProcurementAdapter({
		fetchImpl: (async () => answer()) as never,
		id: 'vendor',
		statusUrl: 'https://vendor.example/status',
		url: 'https://vendor.example/orders'
	} as never);

test('a used-up account keeps its status and reads as allowance', async () => {
	const error = await adapterAnswering(
		() => new Response('no credit', { status: 402 })
	)
		.transmit(document)
		.catch((thrown: unknown) => thrown);
	expect(error).toBeInstanceOf(ProcurementRequestError);
	expect((error as ProcurementRequestError).status).toBe(402);
	expect((error as ProcurementRequestError).commerceFailure).toBe('allowance');
});

test('an answer that is not JSON is invalid', async () => {
	const error = await adapterAnswering(() => new Response('<html/>'))
		.transmit(document)
		.catch((thrown: unknown) => thrown);
	expect((error as ProcurementRequestError).commerceFailure).toBe('invalid');
});

test('an unconfirmed submission is invalid', async () => {
	const error = await adapterAnswering(() => Response.json({ ok: true }))
		.transmit(document)
		.catch((thrown: unknown) => thrown);
	expect((error as ProcurementRequestError).commerceFailure).toBe('invalid');
});

test('an inspection that is refused says why', async () => {
	const observation = await adapterAnswering(
		() => new Response('denied', { status: 401 })
	).inspect(document);
	expect(observation).toMatchObject({
		failure: 'credentials',
		state: 'unavailable'
	});
});

test("an inspection that can't reach the vendor says so", async () => {
	const observation = await adapterAnswering(() => {
		throw new TypeError('fetch failed');
	}).inspect(document);
	expect(observation).toMatchObject({ failure: 'down', state: 'unavailable' });
});
