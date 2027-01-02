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
  ssactivewear: "createSsActivewearClient",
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
assert.equal(names.size, 8);
console.log("Validated eight public entry points and discovery contracts");
const { validateGtin } = await import("../barcodes/dist/index.js");
const operations = await import("../operations/dist/index.js");
assert.equal(operations.validateGtin, validateGtin);

const printers = JSON.parse(readFileSync("barcodes/manifest.json", "utf8"));
assert.equal(printers.slots.printer.configPath, "$self");
for (const dir of ["browser", "zpl"]) {
  const pkg = JSON.parse(readFileSync(dir + "/package.json", "utf8"));
  const { manifest } = await import("../" + dir + "/manifest.mjs");
  const [rule] = pkg.absolutejs.doctorWiring.self;
  const [impl] = manifest.implements;
  assert.equal(impl.factory, rule.name);
  assert.equal(impl.contract, printers.slots.printer.contract);
  assert(printers.slots.printer.known.includes(pkg.name));
  assert.equal(impl.from, pkg.name);
  assert.deepEqual(rule.optionalCallbacks, ["transport"]);
}
