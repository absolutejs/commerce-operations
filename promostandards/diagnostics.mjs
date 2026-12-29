// Package-owned offline checks. Only static call metadata is inspected.
const targets = [
  {
    from: "@absolutejs/commerce-operations-promostandards",
    name: "createPromoStandardsAdapter",
  },
];
function inspect(input, { absent, unknown }) {
  function promoStandards(r) {
    for (const key of ["inventory", "purchaseOrder", "media"]) {
      r.endpoint("transport." + key + "Endpoint");
      r.optionalText("transport.soapAction." + key);
    }
    if (r.get("mapper") !== absent && r.object("mapper")) {
      for (const key of ["Inventory", "PurchaseOrder", "MediaContent"]) {
        const build = "mapper.build" + key + "Envelope",
          parse = "mapper.parse" + key;
        r.callback(build, true);
        r.callback(parse, true);
        if (
          key !== "MediaContent" &&
          [r.get(build), r.get(parse)].filter((v) => v === absent).length === 1
        )
          r.warnings.add("Pair the " + key + " envelope builder and parser");
      }
    }
  }
  promoStandards(input);
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "commerce-operations-promostandards diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspect);
  },
};
