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

  it("virtual module shadows a builtin", () => {
    const jiti = createJiti(import.meta.url, {
      virtualModules: {
        path: virtualMod,
        "node:fs": virtualMod,
      },
    });
    expect(jiti("path")).toMatchObject({ default: "hello", foo: 42 });
    expect(jiti("node:fs")).toMatchObject({ default: "hello", foo: 42 });
  });

  it("alias target resolves to a virtual module", () => {
    const jiti = createJiti(import.meta.url, {
      alias: { "#virtual": "my-virtual-mod" },
      virtualModules: {
        "my-virtual-mod": virtualMod,
      },
    });
    expect(jiti("#virtual")).toMatchObject({ default: "hello", foo: 42 });
  });

  it("does not resolve Object.prototype keys as virtual modules", () => {
    const jiti = createJiti(import.meta.url, {
      virtualModules: {
        "my-virtual-mod": virtualMod,
      },
    });
    expect(() => jiti("constructor")).toThrow();
    expect(() => jiti("toString")).toThrow();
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
