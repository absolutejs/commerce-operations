// S&S Activewear's own catalog service (https://api.ssactivewear.com/v2). Their
// PromoStandards endpoints answer one style at a time; this one lists the whole
// range, with photos, colors, stock and the price the account pays.

export type SsActivewearFailureKind =
  "busy" | "credentials" | "down" | "invalid" | "rejected" | "timeout";

const MAX_BODY_IN_MESSAGE = 500;

/** A call S&S refused or never answered. `commerceFailure` is what it means,
 *  as `@absolutejs/commerce/health` reads it. */
export class SsActivewearError extends Error {
  readonly body?: string;
  readonly commerceFailure: SsActivewearFailureKind;
  readonly status?: number;

  constructor(
    message: string,
    facts: {
      body?: string;
      cause?: unknown;
      failure: SsActivewearFailureKind;
      status?: number;
    },
  ) {
    super(message, { cause: facts.cause });
    this.name = "SsActivewearError";
    this.body = facts.body?.slice(0, MAX_BODY_IN_MESSAGE);
    this.commerceFailure = facts.failure;
    this.status = facts.status;
  }
}

export type SsStyle = {
  baseCategory: string;
  brand: string;
  /** HTML, as S&S writes it. */
  description: string;
  /** S&S's own number for the style, without the letter its parts carry. */
  partNumber: string;
  photo: string | null;
  styleId: number;
  /** The mill's number: "5000", "3001". Two brands can share one. */
  styleName: string;
  title: string;
};

export type SsProduct = {
  backPhoto: string | null;
  /** What the account pays for one, today. */
  costCents: number | null;
  colorFamily: string;
  colorHex: string | null;
  colorName: string;
  frontPhoto: string | null;
  /** The lowest price the brand lets a shop advertise. */
  mapCents: number | null;
  quantity: number;
  /** What it costs when nothing is on sale. Set shop prices from this. */
  regularCostCents: number | null;
  sidePhoto: string | null;
  size: string;
  sizeOrder: string;
  sku: string;
  styleId: number;
  weightGrams: number | null;
};

export type SsActivewearClientInput = {
  accountNumber: string;
  apiKey: string;
  baseUrl?: string;
  fetch?: (input: string, init: RequestInit) => Promise<Response>;
  /** Waits out the rate limit. Replace it in tests. */
  sleep?: (milliseconds: number) => Promise<void>;
  timeoutMs?: number;
};

const BASE_URL = "https://api.ssactivewear.com/v2";
const PHOTO_BASE = "https://cdn.ssactivewear.com/";
const DEFAULT_TIMEOUT_MS = 60_000;
/** S&S allows 60 calls a minute and says how many are left. */
const WINDOW_MS = 60_000;
const CALLS_TO_SPARE = 2;
const BUSY_RETRIES = 2;
const CENTS = 100;
const GRAMS_PER_POUND = 453.592;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY = 429;

const STYLE_FIELDS = [
  "StyleID",
  "PartNumber",
  "BrandName",
  "StyleName",
  "Title",
  "Description",
  "BaseCategory",
  "StyleImage",
];
const PRODUCT_FIELDS = [
  "Sku",
  "StyleID",
  "ColorName",
  "ColorFamily",
  "Color1",
  "ColorFrontImage",
  "ColorSideImage",
  "ColorBackImage",
  "SizeName",
  "SizeOrder",
  "UnitWeight",
  "MapPrice",
  "PiecePrice",
  "SalePrice",
  "CustomerPrice",
  "Qty",
];

const failureFor = (status: number): SsActivewearFailureKind => {
  if (status === 401 || status === 403) return "credentials";
  if (status === HTTP_TOO_MANY) return "busy";
  if (status === 408 || status === 504) return "timeout";

  return status >= 500 ? "down" : "rejected";
};

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** S&S spells a field one way in its docs and another in its answers. */
const field = (row: Row, name: string) =>
  row[name] ??
  Object.entries(row).find(
    ([key]) => key.toLowerCase() === name.toLowerCase(),
  )?.[1];
const textOf = (row: Row, name: string) => {
  const value = field(row, name);

  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
};
const numberOf = (row: Row, name: string) => {
  const value = textOf(row, name);
  const parsed = value === "" ? Number.NaN : Number(value);

  return Number.isFinite(parsed) ? parsed : null;
};
const centsOf = (row: Row, name: string) => {
  const value = numberOf(row, name);

  return value !== null && value > 0 ? Math.round(value * CENTS) : null;
};
const hexOf = (row: Row) => {
  const value = textOf(row, "color1").replace(/^#/u, "");

  return /^[\da-f]{6}$/iu.test(value) ? `#${value.toLowerCase()}` : null;
};

/** S&S hands out the medium photo's path; the large one differs by a letter. */
const photoOf = (row: Row, name: string) => {
  const path = textOf(row, name).replace(/^\/+/u, "");

  return path
    ? `${PHOTO_BASE}${path.replace(/_f[sm](\.\w+)$/u, "_fl$1")}`
    : null;
};

const styleFrom = (row: Row): SsStyle | null => {
  const styleId = numberOf(row, "styleID");
  const styleName = textOf(row, "styleName");
  const partNumber = textOf(row, "partNumber");
  if (styleId === null || !styleName || !partNumber) return null;

  return {
    baseCategory: textOf(row, "baseCategory"),
    brand: textOf(row, "brandName"),
    description: textOf(row, "description"),
    partNumber,
    photo: photoOf(row, "styleImage"),
    styleId,
    styleName,
    title: textOf(row, "title"),
  };
};

const regularCostOf = (row: Row) => {
  const cost = centsOf(row, "customerPrice");
  const piece = centsOf(row, "piecePrice");
  const isOnSale = cost !== null && cost === centsOf(row, "salePrice");

  return isOnSale && piece !== null ? Math.max(cost, piece) : cost;
};

const productFrom = (row: Row): SsProduct | null => {
  const styleId = numberOf(row, "styleID");
  const sku = textOf(row, "sku");
  const colorName = textOf(row, "colorName");
  const size = textOf(row, "sizeName");
  const quantity = numberOf(row, "qty");
  // A count that can't be read is not "none in stock".
  if (styleId === null || !sku || !colorName || !size || quantity === null)
    return null;
  const pounds = numberOf(row, "unitWeight");

  return {
    backPhoto: photoOf(row, "colorBackImage"),
    colorFamily: textOf(row, "colorFamily"),
    colorHex: hexOf(row),
    colorName,
    costCents: centsOf(row, "customerPrice"),
    frontPhoto: photoOf(row, "colorFrontImage"),
    mapCents: centsOf(row, "mapPrice"),
    quantity,
    regularCostCents: regularCostOf(row),
    sidePhoto: photoOf(row, "colorSideImage"),
    size,
    sizeOrder: textOf(row, "sizeOrder"),
    sku,
    styleId,
    weightGrams: pounds ? Math.round(pounds * GRAMS_PER_POUND) : null,
  };
};

const readRows = <Value>(
  what: string,
  answer: unknown,
  read: (row: Row) => Value | null,
) => {
  if (!Array.isArray(answer))
    throw new SsActivewearError(`S&S ${what}: the answer is not a list`, {
      body: JSON.stringify(answer),
      failure: "invalid",
    });
  const values = answer.flatMap((entry) => {
    const value = isRow(entry) ? read(entry) : null;

    return value === null ? [] : [value];
  });
  if (answer.length > 0 && values.length === 0)
    throw new SsActivewearError(
      `S&S ${what}: none of the ${answer.length} rows could be read`,
      { body: JSON.stringify(answer[0]), failure: "invalid" },
    );

  return values;
};

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const isTimeout = (error: unknown) =>
  error instanceof Error && error.name === "TimeoutError";

export const createSsActivewearClient = (input: SsActivewearClientInput) => {
  const base = (input.baseUrl ?? BASE_URL).replace(/\/+$/u, "");
  const send = input.fetch ?? fetch;
  const sleep = input.sleep ?? wait;
  const authorization = `Basic ${btoa(`${input.accountNumber}:${input.apiKey}`)}`;
  /** Set when the minute's calls are nearly used; the next call waits. */
  let resumeAt = 0;

  const once = async (path: string, what: string) => {
    const pause = resumeAt - Date.now();
    if (pause > 0) await sleep(pause);
    const response = await send(`${base}${path}`, {
      headers: { accept: "application/json", authorization },
      signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    }).catch((cause: unknown) => {
      throw new SsActivewearError(
        isTimeout(cause)
          ? `S&S ${what}: no answer in time`
          : `S&S ${what}: could not be reached`,
        { cause, failure: isTimeout(cause) ? "timeout" : "down" },
      );
    });
    const left = response.headers.get("x-rate-limit-remaining");
    const isSpent =
      response.status === HTTP_TOO_MANY ||
      (left !== null && Number(left) <= CALLS_TO_SPARE);
    resumeAt = isSpent ? Date.now() + WINDOW_MS : 0;

    return response;
  };

  const ask = async (path: string, what: string): Promise<unknown> => {
    let response = await once(path, what);
    for (
      let retry = 0;
      response.status === HTTP_TOO_MANY && retry < BUSY_RETRIES;
      retry += 1
    )
      response = await once(path, what);
    const body = await response.text().catch((cause: unknown) => {
      throw new SsActivewearError(`S&S ${what}: the answer was cut short`, {
        cause,
        failure: isTimeout(cause) ? "timeout" : "down",
      });
    });
    // S&S answers 404 when none of what was asked for is carried any more.
    if (
      response.status === HTTP_NOT_FOUND &&
      /not found|discontinued/iu.test(body)
    )
      return [];
    if (!response.ok)
      throw new SsActivewearError(
        `S&S ${what}: refused with ${response.status}`,
        {
          body,
          failure: failureFor(response.status),
          status: response.status,
        },
      );
    try {
      return JSON.parse(body);
    } catch (cause) {
      throw new SsActivewearError(`S&S ${what}: the answer is not JSON`, {
        body,
        cause,
        failure: "invalid",
      });
    }
  };

  return {
    /** Every color and size of the styles named, by S&S style id or by part
     *  number. Ask for a few dozen styles at a time. */
    products: async (
      wanted: { partNumbers: string[] } | { styleIds: number[] },
    ) => {
      const [name, values] =
        "styleIds" in wanted
          ? ["styleid", wanted.styleIds.map(String)]
          : ["partnumber", wanted.partNumbers];
      if (values.length === 0) return [];
      const list = values.map((value) => encodeURIComponent(value)).join(",");

      return readRows(
        "products",
        await ask(
          `/products/?${name}=${list}&fields=${PRODUCT_FIELDS.join(",")}`,
          "products",
        ),
        productFrom,
      );
    },
    /** The whole range, one entry per style. */
    styles: async () =>
      readRows(
        "styles",
        await ask(`/styles/?fields=${STYLE_FIELDS.join(",")}`, "styles"),
        styleFrom,
      ),
  };
};

export type SsActivewearClient = ReturnType<typeof createSsActivewearClient>;
