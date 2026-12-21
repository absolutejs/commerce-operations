// PromoStandards Product Pricing and Configuration (PPC 1.0.0) → what a style
// costs the shop, part by part.
//
// The price is the account's own: "Net" asks for what this customer pays, not
// the list price. Parts carry only an id here; join them to `stock()` levels
// on `partId` for their colour and size.

import { block, blocks, escapeXml, text } from './xml.js';

export type PromoStandardsPriceRequest = {
	credentials: { accountId: string; password: string };
	/** Supplier style id, e.g. "PC61". */
	productId: string;
	/** Defaults to USD. */
	currency?: string;
	/** Shipping point the price applies from. Defaults to "1". */
	fobId?: string;
	/** "Net" (what the account pays, default), "List" or "Customer". */
	priceType?: 'Customer' | 'List' | 'Net';
	/** PPC wsVersion string. */
	wsVersion?: string;
};

export type PromoStandardsPartPrice = {
	partId: string;
	/** Smallest order the price applies to. */
	minQuantity: number;
	/** In the currency's smallest unit. */
	priceCents: number;
};

const PPC = 'http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/';

/** SOAP envelope for `getConfigurationAndPricing`. */
export const buildPricingEnvelope = (input: PromoStandardsPriceRequest) =>
	`<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="${PPC}" xmlns:shar="${PPC}SharedObjects/">
  <soapenv:Header/>
  <soapenv:Body>
    <ns:GetConfigurationAndPricingRequest>
      <shar:wsVersion>${escapeXml(input.wsVersion ?? '1.0.0')}</shar:wsVersion>
      <shar:id>${escapeXml(input.credentials.accountId)}</shar:id>
      <shar:password>${escapeXml(input.credentials.password)}</shar:password>
      <shar:productId>${escapeXml(input.productId)}</shar:productId>
      <shar:currency>${escapeXml(input.currency ?? 'USD')}</shar:currency>
      <shar:fobId>${escapeXml(input.fobId ?? '1')}</shar:fobId>
      <shar:priceType>${escapeXml(input.priceType ?? 'Net')}</shar:priceType>
      <shar:localizationCountry>US</shar:localizationCountry>
      <shar:localizationLanguage>en</shar:localizationLanguage>
      <shar:configurationType>Blank</shar:configurationType>
    </ns:GetConfigurationAndPricingRequest>
  </soapenv:Body>
</soapenv:Envelope>`;

/** The distributor's own words, when it refused the call. */
export const pricingFault = (xml: string) => {
	const fault = block(xml, 'Fault') ?? block(xml, 'ErrorMessage');
	if (!fault) return null;

	return (
		text(fault, 'faultstring') ??
		text(fault, 'description') ??
		'The distributor refused the request.'
	);
};

/** One row per part and quantity break. */
export const parsePartPrices = (xml: string): PromoStandardsPartPrice[] =>
	blocks(xml, 'Part').flatMap((part) => {
		const partId = text(part, 'partId');
		if (!partId) return [];

		return blocks(part, 'PartPrice').flatMap((entry) => {
			const price = Number.parseFloat(text(entry, 'price') ?? '');
			const minimum = Number.parseInt(
				text(entry, 'minQuantity') ?? '1',
				10
			);

			return Number.isFinite(price)
				? [
						{
							minQuantity: Number.isFinite(minimum) ? minimum : 1,
							partId,
							priceCents: Math.round(price * 100)
						}
					]
				: [];
		});
	});
