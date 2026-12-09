import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createJiti } from "../lib/jiti.mjs";

describe("import.meta bare, destructuring, and computed access", () => {
  let dir: string;
  let existsFile: string;
  let existsUrl: string;
  let entryBare: string;
  let entryDestructure: string;
  let entryComputed: string;
  let entryOptional: string;

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "jiti-import-meta-497-")));
    existsFile = join(dir, "exists.js");
    existsUrl = pathToFileURL(existsFile).href;
    writeFileSync(existsFile, "export const ok = true;\n");

    writeFileSync(
      join(dir, "helper.ts"),
      `
export function inspect(meta: ImportMeta) {
  return {
    keys: Object.keys(meta),
    proto: Object.getPrototypeOf(meta),
    url: meta.url,
    dirname: meta.dirname,
    filename: meta.filename,
    resolved: meta.resolve("./exists.js"),
    hasEnv: typeof (meta as any).env === "object" && (meta as any).env !== null,
  };
}
`,
    );

    entryBare = join(dir, "bare.ts");
    writeFileSync(
      entryBare,
      `
import { inspect } from "./helper.ts";
export const sameRef = import.meta === import.meta;
export const result = inspect(import.meta);
export const spread = { ...import.meta };
`,
    );

    entryDestructure = join(dir, "destructure.ts");
    writeFileSync(
      entryDestructure,
      `
const { url, dirname, filename, resolve, env } = import.meta as any;
export const result = {
  url,
  dirname,
  filename,
  resolved: resolve("./exists.js"),
  envVal: env.JITI_IMPORT_META_TEST_VAR,
};
`,
    );

    entryComputed = join(dir, "computed.ts");
    writeFileSync(
      entryComputed,
      `
const url = "resolve";
const key = "url";
export const result = {
  literalResolve: import.meta["resolve"]("./exists.js"),
  literalUrl: import.meta["url"],
  dynamicResolve: (import.meta as any)[url]("./exists.js"),
  dynamicUrl: (import.meta as any)[key],
};
`,
    );

    entryOptional = join(dir, "optional.ts");
    writeFileSync(
      entryOptional,
      `
export const result = {
  url: import.meta?.url,
  resolved: import.meta?.resolve?.("./exists.js"),
  computed: import.meta?.["filename"],
  castUrl: (import.meta as any).url,
};
`,
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function makeJiti() {
    return createJiti(import.meta.url, {
      moduleCache: false,
      fsCache: false,
    });
  }

  for (const mode of ["sync", "async"] as const) {
    describe(mode, () => {
      async function load(file: string): Promise<any> {
        const jiti = makeJiti();
        return mode === "async" ? await jiti.import(file) : jiti(file);
      }

      it("passes bare import.meta to helpers and supports Object.keys", async () => {
        const mod = await load(entryBare);
        expect(mod.sameRef).toBe(true);
        expect(mod.result.proto).toBe(null);
        expect(mod.result.keys).toEqual(
          expect.arrayContaining([
            "url",
            "dirname",
            "filename",
            "resolve",
            "env",
          ]),
        );
        expect(mod.result.url).toBe(pathToFileURL(entryBare).href);
        expect(mod.result.url.startsWith("data:")).toBe(false);
        expect(mod.result.dirname).toBe(dir);
        expect(mod.result.filename).toBe(entryBare);
        expect(mod.result.resolved).toBe(existsUrl);
        expect(mod.result.hasEnv).toBe(true);
        expect(mod.spread.url).toBe(pathToFileURL(entryBare).href);
      });

      it("supports destructuring import.meta", async () => {
        process.env.JITI_IMPORT_META_TEST_VAR = "hello-meta";
        try {
          const mod = await load(entryDestructure);
          expect(mod.result).toEqual({
            url: pathToFileURL(entryDestructure).href,
            dirname: dir,
            filename: entryDestructure,
            resolved: existsUrl,
            envVal: "hello-meta",
          });
        } finally {
          delete process.env.JITI_IMPORT_META_TEST_VAR;
        }
      });

      it("supports computed access on import.meta", async () => {
        const mod = await load(entryComputed);
        expect(mod.result).toEqual({
          literalResolve: existsUrl,
          literalUrl: pathToFileURL(entryComputed).href,
          dynamicResolve: existsUrl,
          dynamicUrl: pathToFileURL(entryComputed).href,
        });
      });

      it("supports optional chaining and TS cast on import.meta", async () => {
        const mod = await load(entryOptional);
        expect(mod.result).toEqual({
          url: pathToFileURL(entryOptional).href,
          resolved: existsUrl,
          computed: entryOptional,
          castUrl: pathToFileURL(entryOptional).href,
        });
      });
    });
  }

  it("keeps static member rewrites zero-overhead without injecting an importMeta object", () => {
    const jiti = makeJiti();
    const code = jiti.transform({
      filename: entryBare,
      source: `
        export const u = import.meta.url;
        export const d = import.meta.dirname;
        export const f = import.meta.filename;
        export const r = import.meta.resolve("./exists.js");
        export const e = import.meta.env;
      `,
      ts: true,
    });
    expect(code).not.toContain("Object.create(null)");
    expect(code).toContain(JSON.stringify(pathToFileURL(entryBare).href));
    expect(code).toContain("jitiESMResolve");
    expect(code).toContain("process.env");
  });

  it("supports transform without filename option for bare import.meta", () => {
    const jiti = makeJiti();
    const code = jiti.transform({
      source: `export const m = import.meta;`,
    });
    expect(code).toContain("Object.create(null)");
    expect(code).toContain("__dirname");
    expect(code).toContain("__filename");
    expect(code).toContain("pathToFileURL(__filename)");
    expect(code).not.toContain("import.meta");
  });
});
