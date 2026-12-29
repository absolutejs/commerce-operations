// Package-owned offline checks. Only static call metadata is inspected.
const targets = [
  { from: "@absolutejs/commerce-barcodes", name: "buildGs1ElementString" },
  { from: "@absolutejs/commerce-barcodes", name: "calculateGs1CheckDigit" },
  { from: "@absolutejs/commerce-barcodes", name: "createSscc" },
  { from: "@absolutejs/commerce-barcodes", name: "parseGs1HumanReadable" },
  { from: "@absolutejs/commerce-barcodes", name: "selectBarcodeSpec" },
];
function inspect(input, { absent, unknown }) {
  function barcodes(r, c) {
    const first = c.argumentLiteral(0);
    if (c.name === "calculateGs1CheckDigit")
      return field(r, "$self", (v) => typeof v === "string" && /^\d+$/.test(v));
    if (c.name === "createSscc") {
      const serial = c.argumentLiteral(1);
      check(r, "company prefix", first, string);
      check(r, "serial reference", serial, string);
      if (
        typeof first === "string" &&
        typeof serial === "string" &&
        (first + serial).replace(/\D/g, "").length !== 17
      )
        r.errors.add("Use 17 combined SSCC digits before the check digit");
      return;
    }
    if (c.name === "buildGs1ElementString") {
      const elements = list(r, c, "$self");
      if (elements?.length === 0)
        r.errors.add("Supply at least one GS1 element");
      for (const item of elements ?? [])
        element(r, item.literal("ai"), item.literal("value"));
      return;
    }
    if (c.name === "parseGs1HumanReadable") {
      if (typeof first === "string") human(r, first);
      else field(r, "$self", text);
      return;
    }
    if (!r.object("$self")) return;
    field(
      r,
      "identifierKind",
      choice(
        "digital-link",
        "ean",
        "gs1-elements",
        "gtin",
        "internal",
        "lot",
        "serial",
        "supplier",
        "upc",
      ),
    );
    field(r, "value", text);
    const value = r.get("value"),
      kind = r.get("identifierKind");
    if (typeof value !== "string") return;
    if (kind === "gs1-elements") human(r, value.trim());
    if (kind === "gtin" || kind === "ean" || kind === "upc") {
      const lengths =
        kind === "ean" ? [8, 13] : kind === "upc" ? [12] : [8, 12, 13, 14];
      if (!validCode(value.replace(/\D/g, ""), lengths))
        r.errors.add("Check the digit count and GS1 check digit");
    }
  }
  function field(r, key, valid, optional = false) {
    if (r.structured(key)) r.errors.add("Invalid " + key);
    else check(r, key, r.get(key), valid, optional);
  }
  function check(r, key, v, valid, optional = false) {
    if (v === unknown) r.pending.add(key);
    else if (!(optional && v === absent) && !valid(v))
      r.errors.add("Invalid " + key);
  }
  const string = (v) => typeof v === "string";
  function list(r, c, key) {
    const items = c.members?.(key, "list");
    if (!items) {
      if (
        r.get(key) === unknown &&
        !c.objectLiteral?.(key) &&
        c.callback?.(key) !== true
      )
        r.pending.add(key);
      else r.errors.add("Supply an array for " + key);
    }
    return items;
  }
  function element(r, ai, v) {
    check(r, "GS1 data", v, (x) => typeof x === "string" && x.length > 0);
    if (ai === unknown) {
      r.pending.add("application identifier");
      return;
    }
    if (
      typeof ai !== "string" ||
      ![
        "00",
        "01",
        "02",
        "10",
        "11",
        "13",
        "15",
        "17",
        "20",
        "21",
        "22",
        "30",
        "37",
        "240",
        "241",
      ].includes(ai)
    ) {
      r.errors.add("Unsupported GS1 application identifier");
      return;
    }
    if (typeof v !== "string") return;
    let valid;
    switch (ai) {
      case "00":
        valid = validCode(v, [18]);
        break;
      case "01":
      case "02":
        valid = validCode(v, [14]);
        break;
      case "11":
      case "13":
      case "15":
      case "17":
        valid = /^\d{6}$/.test(v);
        break;
      case "20":
        valid = /^\d{2}$/.test(v);
        break;
      case "30":
      case "37":
        valid = /^\d{1,8}$/.test(v);
        break;
      case "240":
      case "241":
        valid = v.length <= 30;
        break;
      default:
        valid = v.length <= 20;
    }
    if (!valid)
      r.errors.add("Invalid GS1 length, digits or check digit for AI " + ai);
  }
  function validCode(digits, lengths) {
    if (!lengths.includes(digits.length) || !/^[0-9]+$/.test(digits))
      return false;
    let sum = 0;
    for (let i = 0; i < digits.length; i++)
      sum += Number(digits[digits.length - 1 - i]) * (i % 2 ? 3 : 1);
    return sum % 10 === 0;
  }
  function human(r, v) {
    let matched = false;
    for (const m of v.matchAll(/\((\d{2,3})\)([^()]*)/g)) {
      matched = true;
      element(r, m[1], m[2]);
    }
    if (!matched) r.errors.add("Use parenthesized GS1 application identifiers");
  }
  const text = (v) => typeof v === "string" && !!v.trim();
  const choice =
    (...names) =>
    (v) =>
      typeof v === "string" && names.includes(v);
  barcodes(input, input.call);
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "commerce-barcodes diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspect);
  },
};
