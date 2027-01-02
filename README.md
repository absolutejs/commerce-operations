# AbsoluteJS Commerce Operations

Install only the packages your application uses. The two printer adapters
implement the same label contract. Rendering a label does not send it to
a device unless the application supplies a transport. The HTML renderer uses
the Node entry of bwip-js and produces a document for the browser.

| Package | Purpose |
| --- | --- |
| [@absolutejs/commerce-barcodes](barcodes) | Validate GTINs, parse GS1 scans and define label and printer contracts |
| [@absolutejs/commerce-operations](operations) | Connect supplier, accounting, delivery and notification services to commerce workflows |
| [@absolutejs/commerce-operations-procurement](procurement) | Build cXML orders and X12 documents for procurement integrations |
| [@absolutejs/commerce-barcodes-bwip](bwip) | Render a barcode specification to SVG with bwip-js |
| [@absolutejs/commerce-operations-promostandards](promostandards) | Read inventory, submit purchase orders and query media with PromoStandards |
| [@absolutejs/commerce-operations-ssactivewear](ssactivewear) | Read the S&S Activewear catalog, stock and account prices |
| [@absolutejs/commerce-barcode-adapter-browser](browser) | Render label sheets as printable HTML with SVG barcodes |
| [@absolutejs/commerce-barcode-adapter-zpl](zpl) | Render shipping labels for Zebra printers using ZPL |

## Development

Run `bun install --frozen-lockfile` and `bun run check:package`. The root builds
the contracts before their adapters. Tests use fixtures and local transports.
Run `bun run build` before using the workspace packages from source.

## Discovery

Every public package exports `./manifest` and `./manifest.json`. The catalogs
describe the available integrations. They expose no executable agent tools.

## License

Each package includes its license. `ssactivewear` is Apache-2.0; the others are BUSL-1.1 with a change date.
