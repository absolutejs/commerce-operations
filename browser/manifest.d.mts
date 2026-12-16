export declare const manifest: {
  contract: 2;
  identity: {
    name: "@absolutejs/commerce-barcode-adapter-browser";
    category: string;
    tagline: string;
    description: string;
    docsUrl: string;
  };
  discovery: { intents: string[]; keywords: string[] };
  integration: { mode: "adapter" };
  implements: {
    title: string;
    contract: "commerce/barcode-printer";
    factory: string;
    from: string;
    wiring: { code: string; imports: { from: string; names: string[] }[] };
  }[];
  settings: { type: "object"; properties: Record<string, never> };
  wiring: [];
  requires: { peers: { name: string; range: string }[] };
};
