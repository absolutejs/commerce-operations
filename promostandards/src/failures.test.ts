// Distributors answer most refusals with HTTP 200, so every answer is read
// for one; a refused password or a login page must never look like "none in
// stock", "no photos" or "no prices".
import { afterAll, expect, test } from 'bun:test';
import { createPromoStandardsAdapter, PromoStandardsError } from './index.js';

let answer: () => Response = () => new Response('');
const server = Bun.serve({ fetch: () => answer(), port: 0 });
afterAll(() => server.stop(true));
const endpoint = `http://127.0.0.1:${server.port}/`;

const adapter = createPromoStandardsAdapter({
	credentials: { accountId: 'account', password: 'secret' },
	id: 'test',
	transport: {
		inventoryEndpoint: endpoint,
		mediaEndpoint: endpoint,
		pricingEndpoint: endpoint,
		purchaseOrderEndpoint: endpoint
	}
});

const envelope = (body: string) =>
	`<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body>${body}</S:Body></S:Envelope>`;
const inventory = (inner: string) =>
	envelope(
		`<ns2:GetInventoryLevelsResponse xmlns:ns2="x"><Inventory><productId>PC61</productId>${inner}</Inventory></ns2:GetInventoryLevelsResponse>`
	);
const part = (id: string, quantity: string) =>
	`<PartInventory><partId>${id}</partId><quantityAvailable><Quantity><uom>EA</uom><value>${quantity}</value></Quantity></quantityAvailable></PartInventory>`;

const failureOf = async (run: () => Promise<unknown>) => {
	const error = await run().then(
		() => undefined,
		(thrown: unknown) => thrown
	);
	expect(error).toBeInstanceOf(PromoStandardsError);

	return error as PromoStandardsError;
};

const stock = () => adapter.stock({ productId: 'PC61' });

test('a login page answered with 200 is invalid, not empty stock', async () => {
	answer = () => new Response('<html><body>Please sign in</body></html>');
	expect((await failureOf(stock)).commerceFailure).toBe('invalid');
});

test('a ServiceMessage refusing the password is credentials', async () => {
	answer = () =>
		new Response(
			inventory(
				'<ServiceMessageArray><ServiceMessage><code>105</code><description>Authentication Credentials failed</description><severity>Error</severity></ServiceMessage></ServiceMessageArray>'
			)
		);
	const failure = await failureOf(stock);
	expect(failure.commerceFailure).toBe('credentials');
	expect(failure.code).toBe('105');
});

test('no results found (160) is a real empty answer', async () => {
	answer = () =>
		new Response(
			inventory(
				'<ServiceMessageArray><ServiceMessage><code>160</code><description>No Results Found</description><severity>Error</severity></ServiceMessage></ServiceMessageArray>'
			)
		);
	expect(await stock()).toEqual([]);
});

test('an informational message riding along with data is not a refusal', async () => {
	answer = () =>
		new Response(
			inventory(
				`<PartInventoryArray>${part('118032', '12')}</PartInventoryArray><ServiceMessageArray><ServiceMessage><code>200</code><description>Partial data</description><severity>Information</severity></ServiceMessage></ServiceMessageArray>`
			)
		);
	expect((await stock()).map((level) => level.available)).toEqual([12]);
});

test("a quantity that can't be read is invalid, not zero", async () => {
	answer = () =>
		new Response(
			inventory(
				`<PartInventoryArray>${part('118032', 'N/A')}</PartInventoryArray>`
			)
		);
	expect((await failureOf(stock)).commerceFailure).toBe('invalid');
});

test('rows that are all unreadable are invalid, not an empty catalogue', async () => {
	answer = () =>
		new Response(
			inventory(
				'<PartInventoryArray><PartInventory><partColor>White</partColor></PartInventory></PartInventoryArray>'
			)
		);
	expect((await failureOf(stock)).commerceFailure).toBe('invalid');
});

test('media: a refusal is an error, not a style with no photos', async () => {
	answer = () =>
		new Response(
			envelope(
				'<GetMediaContentResponse><ErrorMessage><code>105</code><description>Authentication Credentials failed</description></ErrorMessage></GetMediaContentResponse>'
			)
		);
	expect(
		(await failureOf(() => adapter.media({ productId: 'PC61' })))
			.commerceFailure
	).toBe('credentials');
});

test("prices: parts whose prices can't be read are invalid", async () => {
	answer = () =>
		new Response(
			envelope(
				'<GetConfigurationAndPricingResponse><PartArray><Part><partId>1</partId><PartPriceArray><PartPrice><price>call us</price></PartPrice></PartPriceArray></Part></PartArray></GetConfigurationAndPricingResponse>'
			)
		);
	expect(
		(
			await failureOf(() =>
				adapter.prices({ currency: 'USD', productId: 'PC61' } as never)
			)
		).commerceFailure
	).toBe('invalid');
});

test('a 500 whose fault names the password is credentials, with its status', async () => {
	answer = () =>
		new Response(
			envelope(
				'<S:Fault><faultcode>S:Server</faultcode><faultstring>Authentication failed for user</faultstring></S:Fault>'
			),
			{ status: 500 }
		);
	const failure = await failureOf(stock);
	expect(failure.commerceFailure).toBe('credentials');
	expect(failure.status).toBe(500);
});

test('a distributor that is down or unreachable reads so', async () => {
	answer = () => new Response('Service Unavailable', { status: 503 });
	expect((await failureOf(stock)).commerceFailure).toBe('down');
	// A server that has just stopped: nothing listens on its port.
	const gone = Bun.serve({ fetch: () => new Response(''), port: 0 });
	const closed = `http://127.0.0.1:${gone.port}/`;
	gone.stop(true);
	const offline = createPromoStandardsAdapter({
		credentials: { accountId: 'a', password: 'p' },
		id: 'offline',
		transport: { inventoryEndpoint: closed, purchaseOrderEndpoint: closed }
	});
	expect(
		(await failureOf(() => offline.stock({ productId: 'PC61' })))
			.commerceFailure
	).toBe('down');
});
