# @absolutejs/commerce-operations-ssactivewear

Read the S&S Activewear catalog: styles, colors, sizes, photos, stock and the prices an account pays.

## Installation

```sh
bun add @absolutejs/commerce-operations-ssactivewear
```

```ts
import { createSsActivewearClient } from '@absolutejs/commerce-operations-ssactivewear';

const ss = createSsActivewearClient({ accountNumber, apiKey });
const styles = await ss.styles();
const products = await ss.products({ styleIds: styles.slice(0, 40).map(({ styleId }) => styleId) });
```

The account number and API key come from *My Account* on ssactivewear.com. Keep them on the server. `costCents` is what the account pays: never send it to a shopper.

S&S allows 60 calls a minute. The client reads how many are left and waits for the next minute before it runs out.

## Failures

Failures are `SsActivewearError`s with `status` and `commerceFailure` (`credentials`, `busy`, `timeout`, `down`, `invalid` or `rejected`). Styles S&S no longer carries are an empty answer, not a failure. A row whose count can't be read is left out, so it never reads as "none in stock".

Licensed under Apache-2.0. See [LICENSE](LICENSE).
