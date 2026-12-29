# @absolutejs/commerce-operations-procurement

Build cXML orders and X12 documents for procurement integrations.

## Installation

```sh
bun add @absolutejs/commerce-operations-procurement
```

```ts
import { buildCxmlOrderRequest } from '@absolutejs/commerce-operations-procurement';
```

Supply credentials and trusted endpoints from server configuration. Use a test environment before sending live orders or messages.

Licensed under BUSL-1.1. See [LICENSE](LICENSE).

## Recover a receipt

Version 0.2 requires HTTPS endpoints, a stable printable ASCII idempotency key (1 to 200 characters without spaces), a nonblank document and reference, and a response with an external ID and supported status. Redirects are disabled. Configure the partner to deduplicate the POST by the Idempotency-Key header. Preserve the exact original document, including the cXML timestamp.

Configure a same-origin `statusUrl` only for a partner implementing this read contract. Call `adapter.inspect(originalDocument)` after a timeout. It sends a GET with the same idempotency header and no body. The partner must return `idempotencyKey`, `reference`, `kind`, `digest`, `externalId` and `status`. Compute the digest from the partner's retained document using `procurementDigest`. It is lowercase SHA-256 over UTF-8 JSON of the ordered array of kind, content type, reference, key and payload. Disable intermediary caching.

Only a matched receipt with accepted status confirms acceptance. Persist that receipt under the original key. A pending, failed, unavailable, unsupported or conflicting result requires review and never triggers retransmission. Keep documents, receipts and credentials on the server.

## Health

transmit failures are `ProcurementRequestError`s carrying the HTTP `status`, the start of the answer, and `commerceFailure`; a body that isn't JSON or doesn't confirm the submission is `invalid`. `inspect()` still answers `unavailable` when it can't ask the vendor, and now says why (`failure`, `reason`), so recovery that keeps finding the vendor unavailable can tell a refused key from an outage.

## cXML order totals

Starting with 0.2.4, the order total is the sum of quantity times decimal unit price for each line. The calculation preserves decimal precision without currency rounding. It excludes any tax or shipping amounts outside the supplied lines. Pass positive finite quantities and decimal price strings without grouping separators.

Persist the original serialized payload for recovery. Regenerating an earlier order with a corrected total changes its receipt digest. Inspect an outstanding submission using its original document before deciding whether another order is necessary.
