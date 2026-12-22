# @absolutejs/commerce-operations

Connect supplier, accounting, delivery and notification services to commerce workflows.

## Installation

```sh
bun add @absolutejs/commerce-operations
```

```ts
import { createHttpSupplierAdapter } from '@absolutejs/commerce-operations';
```

Supply credentials and trusted endpoints from server configuration. Use a test environment before sending live orders or messages.

Licensed under BUSL-1.1. See [LICENSE](LICENSE).

## Health

the HTTP adapters (`createHttpSupplierAdapter` and the webhook adapters) time out after 30 s (`timeoutMs`), and every failure is a `ProviderRequestError` with the HTTP `status`, the start of the answer, and `commerceFailure` (`credentials`, `allowance`, `busy`, `timeout`, `down`, `rejected`, `invalid`), which `@absolutejs/commerce/health` reads. Answers are checked against the contract: a body that isn't JSON, an error body, or an inventory record without a number available is `invalid`, never a result. A vendor's own `status: 'failed'` for one item is still a result, not an outage.
