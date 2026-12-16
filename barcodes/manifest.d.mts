export declare const manifest: {
  contract: 2;
  identity: {
    name: "@absolutejs/commerce-barcodes";
    category: string;
    tagline: string;
    description: string;
    docsUrl: string;
  };
  discovery: { intents: string[]; keywords: string[] };
  integration: { mode: "code-first"; description: string };
  settings: { type: "object"; properties: Record<string, never> };
  wiring: [];
  slots: {
    printer: {
      contract: "commerce/barcode-printer";
      configPath: string;
      description: string;
      known: string[];
      required: boolean;
    };
  };
};
