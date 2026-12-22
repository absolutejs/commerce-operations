# @absolutejs/commerce-operations-promostandards

Read inventory, submit purchase orders and query media with PromoStandards.

## Installation

```sh
bun add @absolutejs/commerce-operations-promostandards
```

```ts
import { createPromoStandardsAdapter } from '@absolutejs/commerce-operations-promostandards';
```

Supply credentials and trusted endpoints from server configuration. Use a test environment before sending live orders or messages.

Licensed under BUSL-1.1. See [LICENSE](LICENSE).

## Health

distributors answer most refusals with HTTP 200, so every answer is read for one: a SOAP `Fault`, an `ErrorMessage`, or a `ServiceMessage` with severity Error (code 160, "no results found", is a real empty answer). Codes 100, 104 and 105 and wording about the password read as `credentials`. An answer without the service's response element (a login page, a proxy error) is `invalid`, as are a quantity that can't be read and rows that are all unreadable, so none of them look like "none in stock", "no photos" or "no prices". Failures are `PromoStandardsError`s with `status`, `code` and `commerceFailure`.
