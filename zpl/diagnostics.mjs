// Package-owned offline checks. Only static call metadata is inspected.
const targets = [
  {
    from: "@absolutejs/commerce-barcode-adapter-zpl",
    name: "createZplPrintAdapter",
    methods: ["render", "print"],
  },
  { from: "@absolutejs/commerce-barcode-adapter-zpl", name: "renderZplLabel" },
];
function inspect(input, { absent, unknown }) {
  function zpl(r, c) {
    if (c.name === "createZplPrintAdapter" && !c.method) {
      adapter(r, c);
      const dpi = r.get("dpi");
      if (dpi === unknown) r.pending.add("dpi");
      else if (dpi !== absent && !positive(dpi))
        r.warnings.add("Set a positive printer DPI");
      return;
    }
    const fields = label(r, c);
    const dpi = c.method ? c.receiverLiteral("dpi") : c.argumentLiteral(1);
    check(r, "printer DPI", dpi, positive, true);
    for (const key of ["widthInches", "heightInches"]) {
      const inches = r.get("document." + key);
      if (
        typeof inches === "number" &&
        (typeof dpi === "number" || dpi === absent) &&
        !integer()(Math.round(inches * (dpi === absent ? 203 : dpi)))
      )
        r.errors.add("Use dimensions that produce positive whole printer dots");
    }
    if (fields && fields.length > 3)
      r.warnings.add("ZPL renders only the first three detail fields");
    const value = r.get("document.barcode.value");
    if (typeof value === "string" && /[~^_]/.test(value))
      r.warnings.add(
        "ZPL replaces caret, tilde and underscore with spaces in barcode data",
      );
  }
  function adapter(r, c) {
    if (r.get("$self") === absent) return;
    if (!r.object("$self")) return;
    field(r, "id", text, true);
    r.callback("transport", true);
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
  const text = (v) => typeof v === "string" && !!v.trim();
  const positive = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  function label(r, c) {
    if (!r.object("$self")) return;
    r.text("idempotencyKey");
    field(r, "copies", integer());
    field(r, "printer", text, true);
    if (!r.object("document")) return;
    for (const k of ["id", "template", "title"]) r.text("document." + k);
    field(r, "document.templateVersion", integer());
    for (const k of ["widthInches", "heightInches"])
      field(r, "document." + k, positive);
    const fields = list(r, c, "document.fields");
    for (const item of fields ?? []) {
      check(r, "label field", item.literal("label"), string, true);
      check(r, "field value", item.literal("value"), string);
    }
    if (r.object("document.barcode")) {
      const key = "document.barcode.";
      field(
        r,
        key + "symbology",
        choice(
          "code128",
          "datamatrix",
          "ean13",
          "ean8",
          "gs1-128",
          "gs1-datamatrix",
          "itf14",
          "qr",
          "upca",
        ),
      );
      field(r, key + "humanReadable", string);
      field(r, key + "value", text);
      const sym = r.get(key + "symbology"),
        value = r.get(key + "value");
      const lengths = new Map([
        ["upca", 12],
        ["ean8", 8],
        ["ean13", 13],
        ["itf14", 14],
      ]);
      const length = typeof sym === "string" ? lengths.get(sym) : undefined;
      if (length && typeof value === "string" && !validCode(value, [length]))
        r.errors.add(
          "Use the complete numeric identifier with its check digit",
        );
    }
    return fields;
  }
  const integer =
    (min = 1, max = Number.MAX_SAFE_INTEGER) =>
    (v) =>
      typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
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
  const string = (v) => typeof v === "string";
  const choice =
    (...names) =>
    (v) =>
      typeof v === "string" && names.includes(v);
  function validCode(digits, lengths) {
    if (!lengths.includes(digits.length) || !/^[0-9]+$/.test(digits))
      return false;
    let sum = 0;
    for (let i = 0; i < digits.length; i++)
      sum += Number(digits[digits.length - 1 - i]) * (i % 2 ? 3 : 1);
    return sum % 10 === 0;
  }
  zpl(input, input.call);
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "commerce-barcode-adapter-zpl diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspect);
  },
};
