// The generic HTTP adapters check the vendor's answer against the contract
// and say what a failure means, so a refused key, an outage or an error body
// is never read as a result.
import { afterAll, expect, test } from 'bun:test';
import {
	createHttpSupplierAdapter,
	createWebhookNotificationAdapter,
	ProviderRequestError
} from './index.js';

let answer: () => Response | Promise<Response> = () => new Response('{}');
const server = Bun.serve({ fetch: () => answer(), port: 0 });
afterAll(() => server.stop(true));
const base = `http://127.0.0.1:${server.port}`;

const supplier = createHttpSupplierAdapter({
	baseUrl: base,
	id: 's',
	timeoutMs: 200
});
const notifier = createWebhookNotificationAdapter({
	id: 'n',
	url: `${base}/hook`
});

const failureOf = async (run: () => Promise<unknown>) => {
	const error = await run().then(
		() => undefined,
		(thrown: unknown) => thrown
	);
	expect(error).toBeInstanceOf(ProviderRequestError);

	return error as ProviderRequestError;
};

test('a refused key keeps its status and reads as credentials', async () => {
	answer = () => new Response('bad token', { status: 401 });
	const failure = await failureOf(() => supplier.inventory({}));
	expect(failure.status).toBe(401);
	expect(failure.commerceFailure).toBe('credentials');
	expect(failure.message).toContain('bad token');
});

test('statuses map to what they mean', async () => {
	for (const [status, kind] of [
		[402, 'allowance'],
		[429, 'busy'],
		[503, 'down'],
		[422, 'rejected']
	] as const) {
		answer = () => new Response('', { status });
		expect(
			(await failureOf(() => supplier.inventory({}))).commerceFailure
		).toBe(kind);
	}
});

test('an answer that is not JSON is invalid', async () => {
	answer = () => new Response('<html>maintenance</html>');
	expect((await failureOf(() => supplier.inventory({}))).commerceFailure).toBe(
		'invalid'
	);
});

test('an error body is not an inventory page', async () => {
	answer = () => Response.json({ error: 'no such account' });
	expect((await failureOf(() => supplier.inventory({}))).commerceFailure).toBe(
		'invalid'
	);
});

test('an inventory record without a number available is invalid', async () => {
	answer = () =>
		Response.json({
			hasMore: false,
			records: [{ available: 'lots', sku: 'A', variantId: 'v' }]
		});
	expect((await failureOf(() => supplier.inventory({}))).commerceFailure).toBe(
		'invalid'
	);
});

test('an empty object is not a result', async () => {
	answer = () => Response.json({});
	expect(
		(await failureOf(() => notifier.send({} as never))).commerceFailure
	).toBe('invalid');
});

test("a good answer passes, including a vendor's own refusal of one item", async () => {
	answer = () => Response.json({ externalId: 'N-1', status: 'failed' });
	expect(await notifier.send({} as never)).toEqual({
		externalId: 'N-1',
		status: 'failed'
	});
	answer = () =>
		Response.json({
			hasMore: false,
			records: [{ available: 3, sku: 'A', variantId: 'v' }]
		});
	expect((await supplier.inventory({})).records).toHaveLength(1);
});

test('a vendor that never answers times out instead of hanging', async () => {
	answer = () => new Promise(() => undefined);
	expect((await failureOf(() => supplier.inventory({}))).commerceFailure).toBe(
		'timeout'
	);
});
