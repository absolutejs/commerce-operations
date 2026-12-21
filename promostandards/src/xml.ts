// Minimal reading of the flat, namespaced XML every PromoStandards service
// answers with, shared by the services that need it.

export const escapeXml = (value: string) =>
	value
		.replace(/&/gu, '&amp;')
		.replace(/</gu, '&lt;')
		.replace(/>/gu, '&gt;')
		.replace(/"/gu, '&quot;');

export const decodeEntities = (value: string) =>
	value
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
		.replace(/&lt;/gu, '<')
		.replace(/&gt;/gu, '>')
		.replace(/&quot;/gu, '"')
		.replace(/&#39;|&apos;/gu, "'")
		.replace(/&amp;/gu, '&')
		.trim();

/** All blocks named `tag` (namespace-agnostic) inside `xml`. */
export const blocks = (xml: string, tag: string) => {
	const out: string[] = [];
	const open = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>`, 'gu');
	for (const match of xml.matchAll(open)) {
		const start = match.index ?? 0;
		const close = new RegExp(`</(?:[\\w-]+:)?${tag}>`, 'gu');
		close.lastIndex = start + match[0].length;
		const end = close.exec(xml);
		if (!end) break;
		out.push(xml.slice(start + match[0].length, end.index));
	}

	return out;
};

export const block = (xml: string, tag: string) => blocks(xml, tag)[0] ?? null;

/** First text value for `tag` (namespace-agnostic). */
export const text = (xml: string, tag: string) => {
	const match = new RegExp(
		`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`,
		'u'
	).exec(xml);

	return match ? decodeEntities(match[1] ?? '') : null;
};
