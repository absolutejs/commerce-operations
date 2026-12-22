import type {
	BarcodePrinterAdapter,
	BarcodeSymbology,
	PrintRequest
} from '@absolutejs/commerce-barcodes';

export type ZplTransport = (
	zpl: string,
	request: PrintRequest
) => Promise<{ externalId?: string }>;

export type ZplAdapterInput = {
	dpi?: number;
	id?: string;
	transport?: ZplTransport;
};

const escapeZpl = (value: string) =>
	value.replaceAll('^', ' ').replaceAll('~', ' ').replaceAll('_', ' ');

const commandFor = (symbology: BarcodeSymbology) => {
	if (symbology === 'upca') return '^BUN,75,Y,N,Y';
	if (symbology === 'ean13') return '^BEN,75,Y,N';
	if (symbology === 'ean8') return '^B8N,75,Y,N';
	if (symbology === 'itf14') return '^B2N,75,Y,N,N';
	if (symbology === 'gs1-128') return '^BCN,75,Y,N,N,D';
	if (symbology === 'qr') return '^BQN,2,6';
	if (symbology === 'datamatrix' || symbology === 'gs1-datamatrix')
		return '^BXN,6,200';

	return '^BCN,75,Y,N,N';
};

const MAX_FIELDS = 3;

export const createZplPrintAdapter = (
	input: ZplAdapterInput = {}
): BarcodePrinterAdapter => ({
	contentType: 'application/zpl',
	id: input.id ?? 'zpl',
	print: async (request) => {
		const zpl = renderZplLabel(request, input.dpi);
		const result = input.transport ? await input.transport(zpl, request) : {};

		return {
			externalId: result.externalId,
			metadata: {
				manual: !input.transport,
				// The label has room for three detail lines; say what was left off.
				...(request.document.fields.length > MAX_FIELDS && {
					fieldsOmitted: request.document.fields.length - MAX_FIELDS
				})
			},
			status: input.transport ? 'printed' : 'accepted'
		};
	},
	render: (request) => renderZplLabel(request, input.dpi)
});
export const renderZplLabel = (request: PrintRequest, dpi = 203) => {
	const { document } = request;
	const width = Math.round(document.widthInches * dpi);
	const height = Math.round(document.heightInches * dpi);
	const fields = document.fields
		.slice(0, MAX_FIELDS)
		.map(
			(field, index) =>
				`^FO30,${290 + index * 28}^A0N,22,22^FD${escapeZpl(field.label ? `${field.label}: ${field.value}` : field.value)}^FS`
		)
		.join('');
	const copies = Number.isFinite(request.copies)
		? Math.max(1, Math.floor(request.copies))
		: 1;

	return `^XA^PW${width}^LL${height}^FO30,22^A0N,30,30^FD${escapeZpl(document.title)}^FS^FO30,65${commandFor(document.barcode.symbology)}^FD${escapeZpl(document.barcode.value)}^FS${fields}^PQ${copies},0,1,N^XZ`;
};
