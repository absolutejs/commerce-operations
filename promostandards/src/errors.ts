// What a PromoStandards failure means. Distributors answer most refusals with
// HTTP 200 and a SOAP fault or a ServiceMessage, so the answer itself is read:
// a refused password must not look like "the distributor has none of these".

import { block, blocks, text } from './xml.js';

/** What a failure means, as `@absolutejs/commerce/health` reads it from
 *  `commerceFailure`. `credentials` lasts until someone fixes the account. */
export type PromoStandardsFailureKind =
	'busy' | 'credentials' | 'down' | 'invalid' | 'rejected' | 'timeout';

const MAX_BODY_IN_MESSAGE = 500;

/** A PromoStandards call that failed: its HTTP status when there was one, the
 *  distributor's ServiceMessage code when it sent one, the start of the
 *  answer, and what it means (`commerceFailure`). */
export class PromoStandardsError extends Error {
	readonly body?: string;
	readonly code?: string;
	readonly commerceFailure: PromoStandardsFailureKind;
	readonly status?: number;

	constructor(
		message: string,
		facts: {
			body?: string;
			cause?: unknown;
			code?: string;
			failure: PromoStandardsFailureKind;
			status?: number;
		}
	) {
		super(message, { cause: facts.cause });
		this.name = 'PromoStandardsError';
		this.body = facts.body?.slice(0, MAX_BODY_IN_MESSAGE);
		this.code = facts.code;
		this.commerceFailure = facts.failure;
		this.status = facts.status;
	}
}

/* The standard's ServiceMessage codes that say what went wrong. 160 is "no
 * results found", a real empty answer, so it is not a refusal at all. */
const SERVICE_CODES: Readonly<Record<string, PromoStandardsFailureKind>> = {
	'100': 'credentials',
	'104': 'credentials',
	'105': 'credentials',
	'110': 'down',
	'999': 'down'
};
export const NO_RESULTS_CODE = '160';

const CREDENTIAL_WORDS =
	/authenticat|credential|password|not authori[sz]ed|unauthori[sz]ed|access denied|invalid (?:user|login|account|customer)/iu;
const BUSY_WORDS = /too many|rate limit|throttl|try again later/iu;

const failureForWords = (words: string): PromoStandardsFailureKind => {
	if (CREDENTIAL_WORDS.test(words)) return 'credentials';
	if (BUSY_WORDS.test(words)) return 'busy';

	return 'rejected';
};

/** The kind of failure an HTTP status means; a SOAP fault's words decide when
 *  they name the password, since some servers answer it with 500. */
export const failureForStatus = (
	status: number,
	words = ''
): PromoStandardsFailureKind => {
	if (status === 401 || status === 403 || CREDENTIAL_WORDS.test(words))
		return 'credentials';
	if (status === 429) return 'busy';
	if (status === 408 || status === 504) return 'timeout';
	if (status >= 500) return 'down';

	return 'rejected';
};

/** The refusal in an answer, if it holds one: a SOAP Fault, an ErrorMessage,
 *  or a ServiceMessage whose severity is Error. Information and warnings that
 *  ride along with data are not refusals; neither is "no results found". */
export const promoStandardsFault = (xml: string) => {
	const fault = block(xml, 'Fault') ?? block(xml, 'ErrorMessage');
	if (fault) {
		const message =
			text(fault, 'faultstring') ??
			text(fault, 'description') ??
			text(fault, 'message') ??
			'The distributor refused the request.';
		const code = text(fault, 'code') ?? undefined;

		return {
			code,
			failure:
				(code ? SERVICE_CODES[code] : undefined) ?? failureForWords(message),
			message
		};
	}
	for (const entry of blocks(xml, 'ServiceMessage')) {
		const code = text(entry, 'code') ?? undefined;
		const severity = text(entry, 'severity')?.toLowerCase() ?? 'error';
		if (code === NO_RESULTS_CODE || severity !== 'error') continue;
		const message =
			text(entry, 'description') ??
			text(entry, 'message') ??
			'The distributor refused the request.';

		return {
			code,
			failure:
				(code ? SERVICE_CODES[code] : undefined) ?? failureForWords(message),
			message
		};
	}

	return null;
};

/** Throws when the answer is a refusal, or isn't the service's answer at all
 *  (an HTML login page, a proxy's error page). */
export const requireAnswer = (
	xml: string,
	service: string,
	responseElement: string
) => {
	const fault = promoStandardsFault(xml);
	if (fault)
		throw new PromoStandardsError(
			`PromoStandards ${service}: ${fault.message}`,
			{
				body: xml,
				code: fault.code,
				failure: fault.failure
			}
		);
	if (!block(xml, responseElement))
		throw new PromoStandardsError(
			`PromoStandards ${service}: the answer has no ${responseElement}`,
			{ body: xml, failure: 'invalid' }
		);
};

/** Rows were there but none could be read: an answer in a shape this adapter
 *  doesn't understand, not an empty catalogue. */
export const unreadableRows = (service: string, rows: number, xml: string) =>
	new PromoStandardsError(
		`PromoStandards ${service}: none of the ${rows} rows could be read`,
		{ body: xml, failure: 'invalid' }
	);
