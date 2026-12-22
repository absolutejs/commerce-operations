import type {
	BarcodePrinterAdapter,
	PrintRequest
} from '@absolutejs/commerce-barcodes';
import { renderBarcodeSvg } from '@absolutejs/commerce-barcodes-bwip';

export type BrowserPrintTransport = (
	html: string,
	request: PrintRequest
) => Promise<void>;

export type BrowserPrintAdapterInput = {
	id?: string;
	transport?: BrowserPrintTransport;
};

const escapeHtml = (value: string) =>
	value.replace(
		/[&<>"']/g,
		(character) =>
			({
				"'": '&#039;',
				'"': '&quot;',
				'&': '&amp;',
				'<': '&lt;',
				'>': '&gt;'
			})[character] ?? character
	);

export const createBrowserPrintAdapter = (
	input: BrowserPrintAdapterInput = {}
): BarcodePrinterAdapter => ({
	contentType: 'text/html; charset=utf-8',
	id: input.id ?? 'browser-print',
	render: renderBrowserLabel,
	print: async (request) => {
		const html = renderBrowserLabel(request);
		if (input.transport) await input.transport(html, request);

		return {
			metadata: { manual: !input.transport },
			status: input.transport ? 'printed' : 'accepted'
		};
	}
});
export const renderBrowserLabel = (request: PrintRequest) => {
	const { document } = request;
	const details = document.fields
		.map(
			(field) =>
				`<div>${field.label ? `<strong>${escapeHtml(field.label)}:</strong> ` : ''}${escapeHtml(field.value)}</div>`
		)
		.join('');
	// At least one label: an empty sheet would still report "printed".
	const copies = Number.isFinite(request.copies)
		? Math.max(1, Math.floor(request.copies))
		: 1;
	const labels = Array.from(
		{ length: copies },
		() => `<main class="label">
<div class="template">${escapeHtml(document.template)} · v${document.templateVersion}</div>
<h1>${escapeHtml(document.title)}</h1>
<div class="barcode">${renderBarcodeSvg(document.barcode)}</div>
<div class="details">${details}</div>
</main>`
	).join('');

	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(document.title)} label</title><style>
@page { margin: 0; size: ${document.widthInches}in ${document.heightInches}in; }
* { box-sizing: border-box; }
body { margin: 0; background: #eee; font: 12px/1.25 Arial, sans-serif; }
.toolbar { padding: 10px; text-align: center; }
.label { width: ${document.widthInches}in; height: ${document.heightInches}in; page-break-after: always; padding: .14in .18in; background: white; overflow: hidden; }
.template { font-size: 9px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
h1 { margin: 2px 0 4px; font-size: 17px; line-height: 1.1; }
.barcode { height: .8in; display: flex; align-items: center; }
.barcode svg { width: 100%; height: 100%; }
.details { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; }
@media print { body { background: white; } .toolbar { display: none; } .label { margin: 0; } }
</style></head><body><div class="toolbar"><button onclick="window.print()">Print ${request.copies} label${request.copies === 1 ? '' : 's'}</button></div>${labels}</body></html>`;
};
