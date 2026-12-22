# @absolutejs/commerce-barcode-adapter-browser

Render label sheets as printable HTML with SVG barcodes.

## Installation

```sh
bun add @absolutejs/commerce-barcode-adapter-browser @absolutejs/commerce-barcodes @absolutejs/commerce-barcodes-bwip
```

```ts
import { createBrowserPrintAdapter } from '@absolutejs/commerce-barcode-adapter-browser';
```

The default adapter renders a label. Supply a transport callback to deliver it. Keep printer addresses and credentials in the application that owns the transport.

Licensed under BUSL-1.1. See [LICENSE](LICENSE).

## Health

nothing to watch. It renders labels; a transport the app passes in does the printing and reports its own failures. Zero copies still renders one label.
