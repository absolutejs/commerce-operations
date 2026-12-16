import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateManifest,
  manifestToAgentCatalogEntry,
} from "@absolutejs/manifest";

const examples = {
  barcodes: "validateGtin",
  operations: "createHttpSupplierAdapter",
  procurement: "buildCxmlOrderRequest",
  bwip: "renderBarcodeSvg",
  promostandards: "createPromoStandardsAdapter",
  browser: "createBrowserPrintAdapter",
  zpl: "createZplPrintAdapter",
};
const names = new Set();
for (const [dir, example] of Object.entries(examples)) {
  const pkg = JSON.parse(readFileSync(dir + "/package.json", "utf8"));
  const data = JSON.parse(readFileSync(dir + "/manifest.json", "utf8"));
  assert.equal(data.identity.name, pkg.name);
  assert.equal(pkg.absolutejs.manifestContract, data.contract);
  assert.equal(validateManifest(data).ok, true);
  assert.equal(manifestToAgentCatalogEntry(data).tools.length, 0);
  const { manifest } = await import("../" + dir + "/manifest.mjs");
  assert.deepEqual(manifest, data);
  const api = await import("../" + dir + "/dist/index.js");
  assert.equal(typeof api[example], "function", example);
  for (const impl of manifest.implements ?? []) {
    assert.equal(impl.contract, "commerce/barcode-printer");
    assert.equal(typeof api[impl.factory]().render, "function");
  }
  names.add(pkg.name);
}
assert.equal(names.size, 7);
console.log("Validated seven public entry points and discovery contracts");
const { validateGtin } = await import("../barcodes/dist/index.js");
const operations = await import("../operations/dist/index.js");
assert.equal(operations.validateGtin, validateGtin);
