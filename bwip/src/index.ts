import type {
	BarcodeSpec,
	BarcodeSymbology
} from '@absolutejs/commerce-barcodes';
import { toSVG } from 'bwip-js/node';

export type SvgRenderOptions = {
	backgroundColor?: string;
	heightMillimeters?: number;
	includeText?: boolean;
	scale?: number;
	textSize?: number;
};

const BWIP_SYMBOLOGIES: Record<BarcodeSymbology, string> = {
	code128: 'code128',
	datamatrix: 'datamatrix',
	ean8: 'ean8',
	ean13: 'ean13',
	'gs1-128': 'gs1-128',
	'gs1-datamatrix': 'gs1datamatrix',
	itf14: 'itf14',
	qr: 'qrcode',
	upca: 'upca'
};

export const renderBarcodeSvg = (
	spec: BarcodeSpec,
	options: SvgRenderOptions = {}
) =>
	toSVG({
		backgroundcolor: options.backgroundColor ?? 'FFFFFF',
		bcid: BWIP_SYMBOLOGIES[spec.symbology],
		height: options.heightMillimeters ?? 12,
		includetext:
			options.includeText ??
			!['datamatrix', 'gs1-datamatrix', 'qr'].includes(spec.symbology),
		paddingheight: 2,
		paddingwidth: 2,
		scale: options.scale ?? 2,
		text: spec.value,
		textsize: options.textSize ?? 9
	});
