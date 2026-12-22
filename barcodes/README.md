# `@absolutejs/commerce-barcodes`

Render-neutral barcode, GS1, label, scanner, and printer contracts for
AbsoluteJS commerce applications.

## Included

- GTIN and SSCC check-digit validation;
- UPC-A, EAN-8, EAN-13, ITF-14, Code 128, GS1-128, Data Matrix, and QR
  symbology selection;
- GS1 Application Identifier building and parsing for product, lot, serial,
  date, quantity, customer-part, and logistic-unit fields;
- AIM scanner-prefix and group-separator normalization;
- ordered scan lookup candidates for serial, lot, GTIN, and SSCC resolution;
- typed, versioned label documents and printer-adapter contracts.

The package validates identifiers but does not allocate them. Applications must
only use GS1 identifiers issued to or supplied by the responsible brand owner.
Do not manufacture a valid check digit and treat the resulting number as an
allocated GTIN or SSCC.

Rendering lives in `@absolutejs/commerce-barcodes-bwip`. Physical output lives
in the browser and ZPL adapters so printers can change without
changing inventory, production, or fulfillment records.

## Installation

```sh
bun add @absolutejs/commerce-barcodes
```

```ts
import { validateGtin } from '@absolutejs/commerce-barcodes';
```

Licensed under BUSL-1.1. See [LICENSE](LICENSE).

### Check printer setup

Run `absolute doctor --commerce-barcodes` with Doctor 0.15 and the 0.1.1
printer packages. The browser and ZPL adapters are standalone factories.
The optional printer field on a print request names a destination.
Without a transport, print returns accepted for manual handling. Doctor
checks literal IDs, transport arguments and ZPL resolution offline.

## Health

nothing to watch. It is pure GS1 and barcode logic with no I/O.
