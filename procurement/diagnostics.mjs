// Review literal wiring only. Never generate, send or display a document.
const from = "@absolutejs/commerce-operations-procurement";
const targets = [
  {
    from,
    name: "createHttpProcurementAdapter",
    methods: ["inspect", "transmit"],
  },
  { from, name: "procurementDigest" },
  { from, name: "buildCxmlOrderRequest" },
  { from, name: "buildX12" },
];
const kinds = [
  "cxml-order-request",
  "cxml-punchout-order-message",
  "cxml-punchout-setup-response",
  "x12-810",
  "x12-850",
  "x12-855",
  "x12-856",
];
const text = (v) => typeof v === "string" && v.trim().length > 0;
function inspectCommerceOperationsProcurement(r, { absent, unknown }) {
  const { call, errors, pending, warnings, get, prod } = r;
  function check(v, label, valid) {
    if (v === unknown) pending.add(label);
    else if (!valid(v)) errors.add("Check " + label);
  }
  function endpoint(key) {
    const value = get(key);
    if (key === "statusUrl" && value === absent) return;
    r.text(key);
    if (!text(value)) return;
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password || url.hash)
        throw Error();
      return url.origin;
    } catch {
      errors.add("Use HTTPS without credentials or fragments for " + key);
    }
  }
  function list(key, label) {
    const items = call.members(key, "list");
    if (!items && get(key) === unknown && !r.structured(key))
      pending.add(label);
    else if (!items?.length)
      errors.add("Provide a nonempty " + label + " array");
    return items ?? [];
  }
  if (call.method || call.name === "procurementDigest") {
    if (
      call.method === "inspect" &&
      call.receiverLiteral("statusUrl") === absent
    )
      warnings.add(
        "Configure statusUrl for recovery. Inspection will return unsupported",
      );
    r.text("reference");
    r.text("payload");
    check(
      get("idempotencyKey"),
      "idempotencyKey (1 to 200 printable ASCII characters without spaces)",
      (v) => typeof v === "string" && /^[!-~]{1,200}$/.test(v),
    );
    const kind = get("kind");
    check(kind, "procurement kind", (v) => kinds.includes(v));
    check(
      get("contentType"),
      "contentType",
      (v) => v === "text/xml" || v === "application/edi-x12",
    );
    if (
      kinds.includes(kind) &&
      typeof get("contentType") === "string" &&
      get("contentType") !==
        (kind.startsWith("x12-") ? "application/edi-x12" : "text/xml")
    )
      errors.add("Match contentType to document kind");
    return;
  }
  if (call.name === "createHttpProcurementAdapter") {
    r.text("id");
    r.optionalText("token");
    r.callback("fetchImpl", true);
    const origin = endpoint("url"),
      status = endpoint("statusUrl");
    if (origin && status && origin !== status)
      errors.add("Keep statusUrl on the submission origin");
    if (prod && text(get("token")))
      warnings.add("Load the procurement token from server configuration");
    return;
  }
  if (call.name === "buildX12") {
    for (const segment of list("$self", "segments")) {
      const values = segment.list("$self");
      if (!values) {
        if (segment.literal("$self") === unknown && !segment.object("$self"))
          pending.add("X12 segment");
        else errors.add("Provide each X12 segment as an array");
        continue;
      }
      check(values[0], "X12 segment identifier", (v) =>
        Number.isFinite(v) ? v !== 0 : text(v) && text(v.replace(/[~*]/g, "")),
      );
      for (const value of values) {
        check(
          value,
          "X12 element",
          (v) => typeof v === "string" || Number.isFinite(v),
        );
        if (typeof value === "string" && /[~*]/.test(value))
          warnings.add("X12 strips embedded element and segment delimiters");
      }
    }
    return;
  }
  for (const k of [
    "buyerCookie",
    "currency",
    "deliverTo",
    "orderId",
    "sharedSecret",
    "supplierDomain",
  ])
    r.text(k);
  r.optionalText("timestamp");
  const mode = get("deploymentMode");
  if (mode !== absent)
    check(mode, "deploymentMode", (v) => v === "production" || v === "test");
  if (prod && (mode === absent || mode === "test"))
    warnings.add("Confirm test deploymentMode before routing an order");
  if (prod && text(get("sharedSecret")))
    warnings.add("Load sharedSecret from server configuration");
  for (const item of list("items", "items")) {
    for (const k of ["description", "supplierPartId", "unitPrice"])
      check(item.literal(k), "item " + k, text);
    check(
      item.literal("quantity"),
      "item quantity",
      (v) => Number.isFinite(v) && v > 0,
    );
    const price = item.literal("unitPrice");
    if (prod && text(price) && Number(price) > 0)
      warnings.add(
        "The cXML builder writes a zero order total. Verify totals before submission",
      );
  }
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "commerce-operations-procurement diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspectCommerceOperationsProcurement);
  },
};
