import { describe, expect, test } from "bun:test";
import { createSsActivewearClient, SsActivewearError } from "./index";

const STYLE = {
  baseCategory: "T-Shirts",
  brandName: "Gildan",
  description: "<ul><li>Cotton</li></ul>",
  partNumber: "00760",
  styleID: 39,
  styleImage: "Images/Style/39_fm.jpg",
  styleName: "2000",
  title: "Ultra Cotton™ T-Shirt",
};
const PRODUCT = {
  color1: "#FFFFFF",
  colorBackImage: "",
  colorFamily: "White",
  colorFrontImage: "Images/Color/17130_f_fm.jpg",
  colorName: "White",
  colorSideImage: "",
  customerPrice: 2.72,
  mapPrice: 0,
  qty: 5000,
  sizeName: "M",
  sizeOrder: "B3",
  sku: "B00760004",
  styleID: 39,
  unitWeight: 0.4208,
};

const clientFor = (answers: Response[], sleeps: number[] = []) => {
  const asked: Array<{ headers: Headers; url: string }> = [];
  const client = createSsActivewearClient({
    accountNumber: "12345",
    apiKey: "synthetic-key",
    fetch: async (url, init) => {
      asked.push({ headers: new Headers(init.headers), url });
      const answer = answers.shift();
      if (!answer) throw new Error("asked too often");

      return answer;
    },
    sleep: async (milliseconds) => {
      sleeps.push(milliseconds);
    },
  });

  return { asked, client };
};
const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) =>
      error instanceof SsActivewearError ? error.commerceFailure : "other",
  );

describe("S&S Activewear", () => {
  test("reads styles with the large photo", async () => {
    const { asked, client } = clientFor([Response.json([STYLE])]);
    const [style] = await client.styles();
    expect(style).toMatchObject({
      brand: "Gildan",
      partNumber: "00760",
      photo: "https://www.ssactivewear.com/Images/Style/39_fl.jpg",
      styleId: 39,
      styleName: "2000",
    });
    expect(asked[0]?.headers.get("authorization")).toBe(
      `Basic ${btoa("12345:synthetic-key")}`,
    );
    expect(asked[0]?.url).not.toContain("synthetic-key");
  });
  test("reads products: cents, grams, and no advertised floor when it is zero", async () => {
    const { asked, client } = clientFor([Response.json([PRODUCT])]);
    const [product] = await client.products({ styleIds: [39, 40] });
    expect(product).toMatchObject({
      backPhoto: null,
      colorHex: "#ffffff",
      costCents: 272,
      mapCents: null,
      quantity: 5000,
      weightGrams: 191,
    });
    expect(asked[0]?.url).toContain("styleid=39,40&fields=");
  });
  test("tells a sale price from what it usually costs", async () => {
    const rows = [
      { ...PRODUCT, piecePrice: 3.12, salePrice: 2.72 },
      { ...PRODUCT, customerPrice: 2.9, piecePrice: 3.12, salePrice: 3.0 },
    ];
    const { client } = clientFor([Response.json(rows)]);
    const found = await client.products({ styleIds: [39] });
    expect(found.map(({ regularCostCents }) => regularCostCents)).toEqual([
      312, 290,
    ]);
  });
  test("asks nothing for no styles", async () => {
    const { client } = clientFor([]);
    expect(await client.products({ partNumbers: [] })).toEqual([]);
  });
  test("a refused key is a credentials failure, never an empty range", async () => {
    const { client } = clientFor([
      new Response('{"message":"denied"}', { status: 401 }),
    ]);
    expect(await failureOf(client.styles())).toBe("credentials");
  });
  test("styles S&S no longer carries are an empty answer", async () => {
    const { client } = clientFor([
      new Response(
        '{"errors":[{"message":"Requested item(s) were not found or have been discontinued."}]}',
        { status: 404 },
      ),
    ]);
    expect(await client.products({ styleIds: [1] })).toEqual([]);
  });
  test("waits out the minute when the calls are nearly used", async () => {
    const sleeps: number[] = [];
    const { client } = clientFor(
      [
        Response.json([STYLE], { headers: { "x-rate-limit-remaining": "1" } }),
        Response.json([STYLE]),
      ],
      sleeps,
    );
    await client.styles();
    await client.styles();
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThan(50_000);
  });
  test("tries again after being told to slow down, then says so", async () => {
    const busy = () => new Response("slow down", { status: 429 });
    const { client } = clientFor([busy(), Response.json([STYLE])]);
    expect(await client.styles()).toHaveLength(1);
    const stuck = clientFor([busy(), busy(), busy()]);
    expect(await failureOf(stuck.client.styles())).toBe("busy");
  });
  test("answers it cannot read are failures", async () => {
    expect(
      await failureOf(clientFor([new Response("<html>")]).client.styles()),
    ).toBe("invalid");
    expect(
      await failureOf(clientFor([Response.json({})]).client.styles()),
    ).toBe("invalid");
    expect(
      await failureOf(
        clientFor([Response.json([{ other: 1 }])]).client.styles(),
      ),
    ).toBe("invalid");
  });
  test("a count that cannot be read drops the row instead of saying none", async () => {
    const { client } = clientFor([
      Response.json([PRODUCT, { ...PRODUCT, qty: "many", sku: "B2" }]),
    ]);
    expect(await client.products({ styleIds: [39] })).toHaveLength(1);
  });
});
