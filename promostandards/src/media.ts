// PromoStandards Media Content (MED 1.1.0) → catalog product media.
//
// Suppliers (SanMar, S&S, alphabroder, …) publish per-color product photos
// through `getMediaContent`. Each MediaContent carries one or more ClassType
// entries ("Front", "Back", "Left Side", "Right Side", "Blank Image", …)
// plus the color/part it depicts. This maps that into the commerce
// `ProductMedia` shape the customizer resolves by color × view, marking the
// assets as supplier-provided, verified and licensed for reseller display.

export type PromoStandardsMediaView = 'front' | 'back' | 'left' | 'right';

export type PromoStandardsMediaCredentials = {
	accountId: string;
	password: string;
};

export type PromoStandardsMediaRequest = {
	credentials: PromoStandardsMediaCredentials;
	/** Supplier product (style) id, e.g. "PC61". */
	productId: string;
	/** Optional supplier part id (color/size SKU) to narrow the result. */
	partId?: string | null;
	/** MED 1.1.0 wsVersion string. */
	wsVersion?: string;
	/** Optional culture, e.g. "en-US". */
	cultureName?: string;
	/** Optional MediaContent classType filter (e.g. 1006 for front). */
	classType?: number | null;
};

export type PromoStandardsMediaItem = {
	url: string;
	productId: string;
	partId: string | null;
	color: string | null;
	view: PromoStandardsMediaView | null;
	classTypes: string[];
	description: string | null;
	/** True when a ClassType marks it as decorated (not a blank). */
	decorated: boolean;
};

export type SupplierProductMedia = {
	kind: 'image';
	url: string;
	alt?: string;
	view?: PromoStandardsMediaView;
	color?: string;
	position?: number;
	source: 'supplier';
	sourceId: string | null;
	verified: boolean;
	licensed: boolean;
	revision?: string | null;
};

const escapeXml = (value: string) =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

/** SOAP envelope for `getMediaContent` (Media Content service 1.1.0). */
export const buildMediaContentEnvelope = (
	input: PromoStandardsMediaRequest
) => `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="http://www.promostandards.org/WSDL/MediaService/1.0.0/" xmlns:shar="http://www.promostandards.org/WSDL/MediaService/1.0.0/SharedObjects/">
  <soapenv:Header/>
  <soapenv:Body>
    <ns:GetMediaContentRequest>
      <shar:wsVersion>${escapeXml(input.wsVersion ?? '1.1.0')}</shar:wsVersion>
      <shar:id>${escapeXml(input.credentials.accountId)}</shar:id>
      <shar:password>${escapeXml(input.credentials.password)}</shar:password>
      <shar:cultureName>${escapeXml(input.cultureName ?? 'en-US')}</shar:cultureName>
      <shar:mediaType>Image</shar:mediaType>
      <shar:productId>${escapeXml(input.productId)}</shar:productId>${
			input.partId
				? `\n      <shar:partId>${escapeXml(input.partId)}</shar:partId>`
				: ''
		}${
			input.classType !== undefined && input.classType !== null
				? `\n      <shar:classType>${input.classType}</shar:classType>`
				: ''
		}
    </ns:GetMediaContentRequest>
  </soapenv:Body>
</soapenv:Envelope>`;

// --- minimal XML reading (the MED response is flat and namespaced) ---

const decodeEntities = (value: string) =>
	value
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&amp;/g, '&')
		.trim();

/** All top-level blocks named `tag` (namespace-agnostic) inside `xml`. */
const blocks = (xml: string, tag: string) => {
	const out: string[] = [];
	const open = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>`, 'g');
	for (const match of xml.matchAll(open)) {
		const start = match.index ?? 0;
		const close = new RegExp(`</(?:[\\w-]+:)?${tag}>`, 'g');
		close.lastIndex = start + match[0].length;
		const end = close.exec(xml);
		if (!end) break;
		out.push(xml.slice(start + match[0].length, end.index));
	}

	return out;
};

/** First direct text value for `tag` (namespace-agnostic). */
const text = (xml: string, tag: string) => {
	const match = new RegExp(
		`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`
	).exec(xml);

	return match ? decodeEntities(match[1] ?? '') : null;
};

/** Map PromoStandards ClassType names to a catalog view. */
export const classTypeToView = (
	names: string[]
): PromoStandardsMediaView | null => {
	const joined = names.map((name) => name.toLowerCase()).join(' | ');
	if (/\bfront\b/.test(joined)) return 'front';
	if (/\bback\b|\brear\b/.test(joined)) return 'back';
	if (/\bleft\b/.test(joined)) return 'left';
	if (/\bright\b/.test(joined)) return 'right';
	// A plain "Side" with no hand stated: treat as the left profile, the
	// conventional wearer's-left product shot.
	if (/\bside\b/.test(joined)) return 'left';

	return null;
};

const isDecorated = (names: string[]) =>
	names.some((name) =>
		/decorat|imprint|logo|swatch|lifestyle|model/i.test(name)
	);

/** Parse a `getMediaContent` response into media items. */
export const parseMediaContent = (xml: string): PromoStandardsMediaItem[] =>
	blocks(xml, 'MediaContent').flatMap((item) => {
		const url = text(item, 'url');
		if (!url) return [];
		const classTypes = blocks(item, 'ClassType')
			.map((entry) => text(entry, 'classTypeName') ?? '')
			.filter(Boolean);

		return [
			{
				classTypes,
				color: text(item, 'color'),
				decorated: isDecorated(classTypes),
				description: text(item, 'description'),
				partId: text(item, 'partId'),
				productId: text(item, 'productId') ?? '',
				url,
				view: classTypeToView(classTypes)
			}
		];
	});

/** Keep only blank product shots with a known angle, deduped by color × view,
 *  shaped for the commerce catalog. */
export const toProductMedia = (
	items: PromoStandardsMediaItem[],
	options: { sourceId: string; revision?: string | null }
): SupplierProductMedia[] => {
	const seen = new Set<string>();
	const media: SupplierProductMedia[] = [];
	items.forEach((item) => {
		if (!item.view || item.decorated) return;
		const key = `${(item.color ?? '').toLowerCase()}|${item.view}`;
		if (seen.has(key)) return;
		seen.add(key);
		media.push({
			alt:
				item.description ??
				`${item.color ?? 'Product'} ${item.view} view`,
			...(item.color ? { color: item.color } : {}),
			kind: 'image',
			licensed: true,
			position: media.length,
			revision: options.revision ?? null,
			source: 'supplier',
			sourceId: options.sourceId,
			url: item.url,
			verified: true,
			view: item.view
		});
	});

	return media;
};
