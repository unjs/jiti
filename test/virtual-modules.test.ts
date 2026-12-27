import { describe, it, expect } from "vitest";
import { createJiti } from "../lib/jiti.mjs";

describe("virtualModules", () => {
  const virtualMod = {
    default: "hello",
    foo: 42,
  };

  it("sync require returns virtual module", () => {
    const jiti = createJiti(import.meta.url, {
      virtualModules: {
        "my-virtual-mod": virtualMod,
      },
    });
    const result = jiti("my-virtual-mod");
    expect(result).toMatchObject({ default: "hello", foo: 42 });
  });

  it("async import returns virtual module", async () => {
    const jiti = createJiti(import.meta.url, {
      virtualModules: {
        "my-virtual-mod": virtualMod,
      },
    });
    const result = await jiti.import("my-virtual-mod");
    expect(result).toMatchObject({ default: "hello", foo: 42 });
  });

  it("virtual module can shadow a builtin", async () => {
    const mockFs = { marker: "virtual-fs" };
    const jiti = createJiti(import.meta.url, {
      virtualModules: { "node:fs": mockFs, fs: mockFs },
    });
    expect(jiti("node:fs")).toMatchObject({ marker: "virtual-fs" });
    expect(jiti("fs")).toMatchObject({ marker: "virtual-fs" });
    expect(await jiti.import("node:fs")).toMatchObject({
      marker: "virtual-fs",
    });
  });

  it("does not match Object.prototype keys", () => {
    const jiti = createJiti(import.meta.url, {
      virtualModules: {},
    });
    expect(() => jiti("toString")).toThrow();
    expect(() => jiti("constructor")).toThrow();
    expect(() => jiti("hasOwnProperty")).toThrow();
  });

  it("alias pointing at a virtual module resolves to it", () => {
    const jiti = createJiti(import.meta.url, {
      alias: { "#virt": "my-virtual-mod" },
      virtualModules: { "my-virtual-mod": virtualMod },
    });
    expect(jiti("#virt")).toMatchObject({ default: "hello", foo: 42 });
  });

  it("falls through to normal resolution when not in virtualModules", () => {
    const jiti = createJiti(import.meta.url, {
      virtualModules: {},
    });
    // node:path should resolve normally
    const result = jiti("node:path");
    expect(result.join).toBeDefined();
  });
});
