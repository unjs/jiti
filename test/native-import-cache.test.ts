import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "pathe";
import { pathToFileURL } from "mlly";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readCounts = vi.hoisted(() => new Map<string, number>());

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const countRead = (file: unknown) => {
    if (typeof file === "string") {
      readCounts.set(file, (readCounts.get(file) ?? 0) + 1);
    }
  };
  return {
    ...actual,
    readFileSync: ((...args: Parameters<typeof actual.readFileSync>) => {
      countRead(args[0]);
      return actual.readFileSync(...args);
    }) as typeof actual.readFileSync,
  };
});

import createJitiCore from "../src/jiti";
import { createJiti } from "../lib/jiti.mjs";

const babelTransform = createRequire(import.meta.url)("../dist/babel.cjs");

function createTestJiti(
  id: string,
  opts: Parameters<typeof createJitiCore>[1] = {},
  nativeImport: (specifier: string) => Promise<any> = (specifier) =>
    import(specifier),
) {
  return createJitiCore(
    id,
    {
      fsCache: false,
      transform: babelTransform,
      ...opts,
    },
    {
      createRequire,
      nativeImport,
      onError(err) {
        throw err;
      },
    },
  );
}

describe("native ESM import cache", () => {
  let dir: string;

  beforeEach(() => {
    readCounts.clear();
    dir = realpathSync(
      mkdtempSync(join(tmpdir(), "jiti-native-import-cache-")),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reuses native ESM import across repeated edges with moduleCache: false", async () => {
    const depDir = join(dir, "node_modules", "dep");
    mkdirSync(depDir, { recursive: true });
    const depPkg = join(depDir, "package.json");
    const depEntry = join(depDir, "index.js");
    writeFileSync(
      depPkg,
      JSON.stringify({ name: "dep", type: "module", exports: "./index.js" }),
    );
    writeFileSync(
      depEntry,
      [
        "export let count = 0;",
        "export function inc() { count += 1; return count; }",
        "export default { name: 'dep' };",
      ].join("\n"),
    );

    const importers: string[] = [];
    for (let i = 0; i < 6; i++) {
      const modPath = join(dir, `m${i}.ts`);
      writeFileSync(
        modPath,
        [
          `import { count, inc } from "dep";`,
          `export const before = count;`,
          `export const after = inc();`,
        ].join("\n"),
      );
      importers.push(modPath);
    }

    const nativeImport = vi.fn((specifier: string) => import(specifier));
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.join(" "));
    });

    const jiti = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false, debug: true },
      nativeImport,
    );

    const results = [];
    for (const importer of importers) {
      results.push(await jiti.import<any>(importer));
    }

    expect(results.map((r) => [r.before, r.after])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
    ]);
    expect(readCounts.get(depEntry)).toBe(1);
    expect(readCounts.get(depPkg)).toBe(1);
    expect(nativeImport).toHaveBeenCalledTimes(1);
    expect(
      logs.filter(
        (line) => line.includes("[native]") && line.includes(depEntry),
      ),
    ).toHaveLength(1);
  });

  it("reuses native ESM import for concurrent and dynamic imports", async () => {
    const depPath = join(dir, "dep.mjs");
    writeFileSync(depPath, "export const value = 'ok';\n");

    const nativeImport = vi.fn((specifier: string) => import(specifier));
    const jiti = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false },
      nativeImport,
    );

    const loaded = await Promise.all([
      jiti.import<any>(depPath),
      jiti.import<any>(depPath),
      jiti.import<any>(pathToFileURL(depPath)),
    ]);

    expect(loaded.map((m) => m.value)).toEqual(["ok", "ok", "ok"]);
    expect(readCounts.get(depPath)).toBe(1);
    expect(nativeImport).toHaveBeenCalledTimes(1);

    const dynEntry = join(dir, "dyn.ts");
    writeFileSync(
      dynEntry,
      `export async function load() { return (await import("./dep.mjs")).value; }\n`,
    );
    const dynMod = await jiti.import<any>(dynEntry);
    expect(await dynMod.load()).toBe("ok");
    expect(readCounts.get(depPath)).toBe(1);
    expect(nativeImport).toHaveBeenCalledTimes(1);
  });

  it("caches plain CommonJS reached through jiti.import without affecting sync require", async () => {
    const cjsPath = join(dir, "plain.cjs");
    writeFileSync(
      cjsPath,
      "module.exports = function greet() { return 'hi'; };\n",
    );

    const nativeImport = vi.fn((specifier: string) => import(specifier));
    const jitiNoCache = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false, interopDefault: false },
      nativeImport,
    );

    const m1 = await jitiNoCache.import<any>(cjsPath);
    const m2 = await jitiNoCache.import<any>(cjsPath);
    expect(typeof m1.default).toBe("function");
    expect(m1.default()).toBe("hi");
    expect(m2).toBe(m1);
    expect(readCounts.get(cjsPath)).toBe(1);
    expect(nativeImport).toHaveBeenCalledTimes(1);

    const syncMod = jitiNoCache(cjsPath);
    expect(typeof syncMod).toBe("function");
    expect(syncMod()).toBe("hi");

    const cjsPathCached = join(dir, "plain-cached.cjs");
    writeFileSync(
      cjsPathCached,
      "module.exports = function greetCached() { return 'hi-cached'; };\n",
    );
    const nativeImportCached = vi.fn((specifier: string) => import(specifier));
    const jitiWithCache = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: true, interopDefault: false },
      nativeImportCached,
    );
    const c1 = await jitiWithCache.import<any>(cjsPathCached);
    const c2 = await jitiWithCache.import<any>(cjsPathCached);
    expect(typeof c1.default).toBe("function");
    expect(c1.default()).toBe("hi-cached");
    expect(c2).toBe(c1);
    expect(nativeImportCached).toHaveBeenCalledTimes(1);
    expect(readCounts.get(cjsPathCached)).toBe(1);
  });

  it("preserves moduleCache: false for transpiled files while reusing native deps", async () => {
    const depPath = join(dir, "dep.mjs");
    writeFileSync(depPath, "export const shared = 'dep';\n");

    const entryPath = join(dir, "entry.ts");
    writeFileSync(
      entryPath,
      `import { shared } from "./dep.mjs";\nexport const version = 1;\nexport const dep = shared;\n`,
    );

    const nativeImport = vi.fn((specifier: string) => import(specifier));
    const jiti = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false },
      nativeImport,
    );

    const v1 = await jiti.import<any>(entryPath);
    expect(v1.version).toBe(1);
    expect(v1.dep).toBe("dep");

    writeFileSync(
      entryPath,
      `import { shared } from "./dep.mjs";\nexport const version = 2;\nexport const dep = shared;\n`,
    );

    const v2 = await jiti.import<any>(entryPath);
    expect(v2.version).toBe(2);
    expect(v2.dep).toBe("dep");
    expect(readCounts.get(depPath)).toBe(1);
    expect(nativeImport).toHaveBeenCalledTimes(1);
  });

  it("does not permanently cache failed native imports or fallback results", async () => {
    const modPath = join(dir, "flaky.mjs");
    writeFileSync(
      modPath,
      'export const ok = true;\nexport default { default: () => "inner" };\n',
    );

    let attempts = 0;
    const nativeImport = vi.fn(async (specifier: string) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("transient native import failure");
      }
      return import(specifier);
    });

    const jiti = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false, interopDefault: true },
      nativeImport,
    );

    const [r1, r2] = await Promise.all([
      jiti.import<any>(modPath),
      jiti.import<any>(modPath),
    ]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    // Fallback results are already interop-wrapped (raw: false), so concurrent callers share the exact object without double-wrapping.
    expect(r1).toBe(r2);
    expect(r1.default()).toBe("inner");
    expect(nativeImport).toHaveBeenCalledTimes(1);

    // Failed native import must have been evicted so the next import retries natively
    const r3 = await jiti.import<any>(modPath);
    expect(r3.ok).toBe(true);
    expect(nativeImport).toHaveBeenCalledTimes(2);
  });

  it("handles synchronous throws from nativeImport via eviction and fallback", async () => {
    const modPath = join(dir, "sync-throw.mjs");
    writeFileSync(modPath, "export const ok = true;\n");

    let attempts = 0;
    const nativeImport = vi.fn((specifier: string) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("sync native import error");
      }
      return import(specifier);
    });

    const jiti = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false },
      nativeImport,
    );

    const r1 = await jiti.import<any>(modPath);
    expect(r1.ok).toBe(true);
    expect(nativeImport).toHaveBeenCalledTimes(1);

    const r2 = await jiti.import<any>(modPath);
    expect(r2.ok).toBe(true);
    expect(nativeImport).toHaveBeenCalledTimes(2);
  });

  it("propagates errors and retries when both native import and fallback fail", async () => {
    const badPath = join(dir, "bad.mjs");
    writeFileSync(badPath, "throw new Error('boom');\n");

    const nativeImport = vi.fn((specifier: string) => import(specifier));
    const jiti = createTestJiti(
      join(dir, "index.ts"),
      { moduleCache: false },
      nativeImport,
    );

    await expect(jiti.import(badPath)).rejects.toThrow("boom");
    await expect(jiti.import(badPath)).rejects.toThrow("boom");
    expect(nativeImport).toHaveBeenCalledTimes(2);
  });

  it("logs a single native import decision in the built bundle (lib/jiti.mjs)", async () => {
    const depDir = join(dir, "node_modules", "bundle-dep");
    mkdirSync(depDir, { recursive: true });
    writeFileSync(
      join(depDir, "package.json"),
      JSON.stringify({ name: "bundle-dep", type: "module", main: "index.js" }),
    );
    const depEntry = join(depDir, "index.js");
    writeFileSync(depEntry, "export const val = 42;\n");

    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.join(" "));
    });

    const jiti = createJiti(join(dir, "index.ts"), {
      fsCache: false,
      moduleCache: false,
      debug: true,
    });

    for (let i = 0; i < 6; i++) {
      const m = join(dir, `b${i}.ts`);
      writeFileSync(
        m,
        `import { val } from "bundle-dep"; export const v = val;\n`,
      );
      expect((await jiti.import<any>(m)).v).toBe(42);
    }

    const nativeLogs = logs.filter(
      (line) => line.includes("[native]") && line.includes(depEntry),
    );
    expect(nativeLogs).toHaveLength(1);
  });

  it("isolates native import caches across separate createJiti instances", async () => {
    const depPath = join(dir, "isolated.mjs");
    writeFileSync(depPath, "export const x = 1;\n");

    const nativeImportA = vi.fn((specifier: string) => import(specifier));
    const nativeImportB = vi.fn((specifier: string) => import(specifier));

    const jitiA = createTestJiti(
      join(dir, "a.ts"),
      { moduleCache: false },
      nativeImportA,
    );
    const jitiB = createTestJiti(
      join(dir, "b.ts"),
      { moduleCache: false },
      nativeImportB,
    );

    expect((await jitiA.import<any>(depPath)).x).toBe(1);
    expect((await jitiB.import<any>(depPath)).x).toBe(1);
    expect(nativeImportA).toHaveBeenCalledTimes(1);
    expect(nativeImportB).toHaveBeenCalledTimes(1);
  });
});
