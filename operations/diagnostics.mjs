// Package-owned offline checks. Only static call metadata is inspected.
const targets = [
  {
    from: "@absolutejs/commerce-operations",
    name: "createHttpSupplierAdapter",
  },
  {
    from: "@absolutejs/commerce-operations",
    name: "createWebhookAccountingAdapter",
  },
  {
    from: "@absolutejs/commerce-operations",
    name: "createWebhookDeliveryAdapter",
  },
  {
    from: "@absolutejs/commerce-operations",
    name: "createWebhookNotificationAdapter",
  },
];
function inspect(input, { absent, unknown }) {
  function commerceOperations({ api, endpoint, optionalText }) {
    endpoint(api === "createHttpSupplierAdapter" ? "baseUrl" : "url");
    optionalText("token");
  }
  commerceOperations(input);
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "commerce-operations diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspect);
  },
};
