# @absolutejs/commerce-barcode-adapter-zpl

Render shipping labels for Zebra printers using ZPL.

## Installation

```sh
bun add @absolutejs/commerce-barcode-adapter-zpl @absolutejs/commerce-barcodes
```

```ts
import { createZplPrintAdapter } from '@absolutejs/commerce-barcode-adapter-zpl';
```

The default adapter renders a label. Supply a transport callback to deliver it. Keep printer addresses and credentials in the application that owns the transport.

Licensed under BUSL-1.1. See [LICENSE](LICENSE).

## Health

nothing to watch. It renders ZPL; a transport the app passes in does the printing and reports its own failures. The label has room for three detail lines, and the print result says how many were left off (`metadata.fieldsOmitted`).
