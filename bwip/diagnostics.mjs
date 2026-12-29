// Package-owned offline checks. Only static call metadata is inspected.
const targets = [
  { from: "@absolutejs/commerce-barcodes-bwip", name: "renderBarcodeSvg" },
];
function inspect(input, { absent, unknown }) {
  function barcode(r) {
    choice(r, "symbology", [
      "code128",
      "datamatrix",
      "ean13",
      "ean8",
      "gs1-128",
      "gs1-datamatrix",
      "itf14",
      "qr",
      "upca",
    ]);
    validate(
      r,
      r.get("humanReadable"),
      "humanReadable text",
      (v) => typeof v === "string",
    );
    for (const k of ["heightMillimeters", "scale", "textSize"])
      if (arg(r, 1, k) !== absent)
        validate(
          r,
          arg(r, 1, k),
          "positive " + k,
          numberIn(Number.MIN_VALUE, Infinity, false),
        );
    if (arg(r, 1, "includeText") !== absent)
      validate(
        r,
        arg(r, 1, "includeText"),
        "boolean includeText",
        (v) => typeof v === "boolean",
      );
  }
  function choice(r, key, values) {
    validate(
      r,
      r.get(key),
      key + " (" + values.join(", ") + ")",
      (v) => typeof v === "string" && values.includes(v),
    );
  }
  function validate(r, v, label, valid) {
    if (v === unknown) r.pending.add(label);
    else if (!valid(v)) r.errors.add("Provide " + label);
  }
  function arg(r, index, key) {
    return r.call.argumentLiteral
      ? r.call.argumentLiteral(index, key)
      : unknown;
  }
  function numberIn(min, max = Number.MAX_SAFE_INTEGER, integer = true) {
    return (v) =>
      typeof v === "number" &&
      Number.isFinite(v) &&
      (!integer || Number.isSafeInteger(v)) &&
      v >= min &&
      v <= max;
  }
  barcode(input);
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "commerce-barcodes-bwip diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspect);
  },
};
