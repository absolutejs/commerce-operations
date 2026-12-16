export type BarcodeSymbology =
	| 'code128'
	| 'datamatrix'
	| 'ean13'
	| 'ean8'
	| 'gs1-128'
	| 'gs1-datamatrix'
	| 'itf14'
	| 'qr'
	| 'upca';

export type BarcodeIdentifierKind =
	| 'digital-link'
	| 'ean'
	| 'gs1-elements'
	| 'gtin'
	| 'internal'
	| 'lot'
	| 'serial'
	| 'supplier'
	| 'upc';

export type BarcodeSelectionInput = {
	identifierKind: BarcodeIdentifierKind;
	packagingLevel?: 'case' | 'item' | 'logistic-unit';
	prefer2d?: boolean;
	value: string;
};

export type BarcodeSpec = {
	humanReadable: string;
	symbology: BarcodeSymbology;
	value: string;
};

export type Gs1ApplicationIdentifier =
	| '00'
	| '01'
	| '02'
	| '10'
	| '11'
	| '13'
	| '15'
	| '17'
	| '20'
	| '21'
	| '22'
	| '30'
	| '37'
	| '240'
	| '241';

export type Gs1Element = {
	ai: Gs1ApplicationIdentifier;
	value: string;
};

export type LabelField = {
	label?: string;
	value: string;
};

type ApplicationIdentifierRule = {
	fixed?: number;
	maximum: number;
	numeric: boolean;
};

type Gs1ParseStep = {
	element: Gs1Element;
	nextOffset: number;
};

export type LabelDocument = {
	barcode: BarcodeSpec;
	fields: LabelField[];
	heightInches: number;
	id: string;
	template: string;
	templateVersion: number;
	title: string;
	widthInches: number;
};

export type PrintRequest = {
	copies: number;
	document: LabelDocument;
	idempotencyKey: string;
	printer?: string;
};

export type PrintResult = {
	externalId?: string;
	metadata?: Record<string, unknown>;
	status: 'accepted' | 'failed' | 'printed';
};

export type BarcodePrinterAdapter = {
	id: string;
	contentType: string;
	print(request: PrintRequest): Promise<PrintResult>;
	render(request: PrintRequest): string;
};

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);
const GS1_SEPARATOR = '\u001d';
const AIM_PREFIX = /^\][A-Za-z][0-9]/u;
const VARIABLE_AIS = new Set<Gs1ApplicationIdentifier>([
	'10',
	'21',
	'22',
	'30',
	'37',
	'240',
	'241'
]);
const AI_RULES: Record<Gs1ApplicationIdentifier, ApplicationIdentifierRule> = {
	'00': { fixed: 18, maximum: 18, numeric: true },
	'01': { fixed: 14, maximum: 14, numeric: true },
	'02': { fixed: 14, maximum: 14, numeric: true },
	'10': { maximum: 20, numeric: false },
	'11': { fixed: 6, maximum: 6, numeric: true },
	'13': { fixed: 6, maximum: 6, numeric: true },
	'15': { fixed: 6, maximum: 6, numeric: true },
	'17': { fixed: 6, maximum: 6, numeric: true },
	'20': { fixed: 2, maximum: 2, numeric: true },
	'21': { maximum: 20, numeric: false },
	'22': { maximum: 20, numeric: false },
	'30': { maximum: 8, numeric: true },
	'37': { maximum: 8, numeric: true },
	'240': { maximum: 30, numeric: false },
	'241': { maximum: 30, numeric: false }
};

export const calculateGs1CheckDigit = (valueWithoutCheck: string) => {
	if (!/^\d+$/u.test(valueWithoutCheck))
		throw new Error('GS1 check digits require numeric input');
	const sum = [...valueWithoutCheck]
		.reverse()
		.reduce(
			(total, digit, index) =>
				total + Number(digit) * (index % 2 === 0 ? 3 : 1),
			0
		);

	return String((10 - (sum % 10)) % 10);
};
export const normalizeScan = (value: string) =>
	value
		.trim()
		.replace(AIM_PREFIX, '')
		.replace(/<GS>|\{GS\}/giu, GS1_SEPARATOR);
export const validateGtin = (value: string) => {
	const digits = value.replace(/[^0-9]/gu, '');
	if (!GTIN_LENGTHS.has(digits.length)) return false;
	return calculateGs1CheckDigit(digits.slice(0, -1)) === digits.at(-1);
};

const validateElement = (element: Gs1Element) => {
	const rule = AI_RULES[element.ai];
	if (!element.value || element.value.length > rule.maximum)
		throw new Error(`Invalid length for GS1 AI ${element.ai}`);
	if (rule.fixed && element.value.length !== rule.fixed)
		throw new Error(
			`GS1 AI ${element.ai} requires ${rule.fixed} characters`
		);
	if (rule.numeric && !/^\d+$/u.test(element.value))
		throw new Error(`GS1 AI ${element.ai} requires numeric data`);
	if (element.ai === '00' && !validateSscc(element.value))
		throw new Error('GS1 AI 00 has an invalid SSCC check digit');
	if (
		(element.ai === '01' || element.ai === '02') &&
		!validateGtin(element.value)
	)
		throw new Error(`GS1 AI ${element.ai} has an invalid check digit`);
};

export const buildGs1ElementString = (elements: Gs1Element[]) => {
	if (elements.length === 0)
		throw new Error('At least one GS1 element is required');
	for (const element of elements) validateElement(element);

	return {
		elementString: elements
			.map(
				(element, index) =>
					`${element.ai}${element.value}${VARIABLE_AIS.has(element.ai) && index < elements.length - 1 ? GS1_SEPARATOR : ''}`
			)
			.join(''),
		humanReadable: elements
			.map((element) => `(${element.ai})${element.value}`)
			.join('')
	};
};
export const createSscc = (companyPrefix: string, serialReference: string) => {
	const body = `${companyPrefix}${serialReference}`.replace(/\D/gu, '');
	if (body.length !== 17)
		throw new Error(
			'SSCC company prefix plus serial reference must total 17 digits'
		);

	return `${body}${calculateGs1CheckDigit(body)}`;
};
const parseGs1Step = (
	normalized: string,
	initialOffset: number
): Gs1ParseStep => {
	const offset =
		normalized[initialOffset] === GS1_SEPARATOR
			? initialOffset + 1
			: initialOffset;
	const threeDigit = normalized.slice(offset, offset + 3);
	const twoDigit = normalized.slice(offset, offset + 2);
	const candidate = threeDigit in AI_RULES ? threeDigit : twoDigit;
	if (!(candidate in AI_RULES))
		throw new Error(`Unsupported GS1 data at offset ${offset}`);
	const applicationIdentifier = candidate as Gs1ApplicationIdentifier;
	const valueOffset = offset + applicationIdentifier.length;
	const rule = AI_RULES[applicationIdentifier];
	if (rule.fixed)
		return {
			element: {
				ai: applicationIdentifier,
				value: normalized.slice(valueOffset, valueOffset + rule.fixed)
			},
			nextOffset: valueOffset + rule.fixed
		};
	const separator = normalized.indexOf(GS1_SEPARATOR, valueOffset);
	const end = separator === -1 ? normalized.length : separator;

	return {
		element: {
			ai: applicationIdentifier,
			value: normalized.slice(valueOffset, end)
		},
		nextOffset: end + (separator === -1 ? 0 : 1)
	};
};

export const parseGs1ElementString = (input: string) => {
	const normalized = normalizeScan(input);
	const elements: Gs1Element[] = [];
	let offset = 0;
	while (offset < normalized.length) {
		const step = parseGs1Step(normalized, offset);
		validateElement(step.element);
		elements.push(step.element);
		offset = step.nextOffset;
	}
	if (elements.length === 0) throw new Error('No GS1 elements found');

	return elements;
};
export const parseGs1HumanReadable = (input: string) => {
	const matches = [...input.matchAll(/\((\d{2,3})\)([^()]*)/gu)];
	if (matches.length === 0)
		throw new Error('No GS1 Application Identifiers found');
	const elements = matches.map((match) => ({
		ai: match[1] as Gs1ApplicationIdentifier,
		value: match[2] ?? ''
	}));
	for (const element of elements) {
		if (!(element.ai in AI_RULES))
			throw new Error(`Unsupported GS1 AI ${element.ai}`);
		validateElement(element);
	}

	return elements;
};
export const scanLookupCandidates = (input: string) => {
	const normalized = normalizeScan(input);
	try {
		const elements = parseGs1ElementString(normalized);
		const preferred = ['21', '10', '01', '00']
			.map(
				(applicationIdentifier) =>
					elements.find(
						(element) => element.ai === applicationIdentifier
					)?.value
			)
			.filter((value): value is string => Boolean(value));

		return [...new Set([...preferred, normalized])];
	} catch {
		return [normalized];
	}
};
export const selectBarcodeSpec = (
	input: BarcodeSelectionInput
): BarcodeSpec => {
	const value = input.value.trim();
	if (!value) throw new Error('Barcode value is required');
	if (input.identifierKind === 'digital-link')
		return { humanReadable: value, symbology: 'qr', value };
	if (input.identifierKind === 'gs1-elements') {
		const elements = parseGs1HumanReadable(value);
		const built = buildGs1ElementString(elements);

		return {
			humanReadable: built.humanReadable,
			symbology: input.prefer2d ? 'gs1-datamatrix' : 'gs1-128',
			value: built.humanReadable
		};
	}
	if (input.identifierKind === 'upc') {
		if (!validateGtin(value) || value.replace(/\D/gu, '').length !== 12)
			throw new Error('UPC-A requires a valid 12-digit GTIN');

		return { humanReadable: value, symbology: 'upca', value };
	}
	if (input.identifierKind === 'ean') {
		const digits = value.replace(/\D/gu, '');
		if (!validateGtin(digits) || ![8, 13].includes(digits.length))
			throw new Error('EAN requires a valid 8- or 13-digit GTIN');

		return {
			humanReadable: digits,
			symbology: digits.length === 8 ? 'ean8' : 'ean13',
			value: digits
		};
	}
	if (input.identifierKind === 'gtin') {
		const digits = value.replace(/\D/gu, '');
		if (!validateGtin(digits))
			throw new Error('GTIN check digit is invalid');
		if (digits.length === 12)
			return { humanReadable: digits, symbology: 'upca', value: digits };
		if (digits.length === 13)
			return { humanReadable: digits, symbology: 'ean13', value: digits };
		if (digits.length === 8)
			return { humanReadable: digits, symbology: 'ean8', value: digits };

		return {
			humanReadable: digits,
			symbology: input.packagingLevel === 'case' ? 'itf14' : 'gs1-128',
			value: input.packagingLevel === 'case' ? digits : `(01)${digits}`
		};
	}

	return { humanReadable: value, symbology: 'code128', value };
};
export const validateSscc = (value: string) => {
	const digits = value.replace(/\D/gu, '');
	if (digits.length !== 18) return false;

	return calculateGs1CheckDigit(digits.slice(0, -1)) === digits.at(-1);
};
