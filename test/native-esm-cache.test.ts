import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { x } from "tinyexec";
import { afterAll, describe, it, expect } from "vitest";

/**
 * A `.js` file inside a `"type": "module"` package is handed to Node's native
 * ESM loader in async mode. Node evaluates a URL once per process and never
 * re-evaluates it, so jiti must not repeat its read/decide/import work for every
 * import edge to that file (regression: it used to, once per edge).
 */
describe("native ESM imports are memoized per file", () => {
  const dir = mkdtempSync(join(tmpdir(), "jiti-native-esm-cache-"));
  const depDir = join(dir, "node_modules", "esm-dep");

  mkdirSync(depDir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "native-esm-cache-fixture", private: true }),
  );
  writeFileSync(
    join(depDir, "package.json"),
    JSON.stringify({
      name: "esm-dep",
      version: "1.0.0",
      type: "module",
      main: "index.js",
    }),
  );
  // Module-level counter: proves Node evaluates the file once either way.
  writeFileSync(
    join(depDir, "index.js"),
    [
      "globalThis.__jitiEsmDepEvals = (globalThis.__jitiEsmDepEvals || 0) + 1;",
      "export const value = 'esm-dep';",
      "export default value;",
    ].join("\n"),
  );

  // Six import edges to the same native dependency.
  for (let i = 0; i < 6; i++) {
    writeFileSync(
      join(dir, `imp-${i}.ts`),
      `import { value } from "esm-dep";\nexport default value;\n`,
    );
  }
  const entry = join(dir, "entry.ts");
  writeFileSync(
    entry,
    [
      ...Array.from({ length: 6 }, (_, i) => `import v${i} from "./imp-${i}";`),
      `console.log("EVALS=" + (globalThis.__jitiEsmDepEvals || 0));`,
      `export const all = [${Array.from({ length: 6 }, (_, i) => `v${i}`).join(", ")}];`,
      "",
    ].join("\n"),
  );

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("imports the file once for six async edges", async () => {
    const jitiPath = resolve(__dirname, "../lib/jiti-cli.mjs");
    const { stdout, stderr } = await x("node", [jitiPath, entry], {
      nodeOptions: {
        cwd: dir,
        stdio: "pipe",
        env: { JITI_CACHE: "false", JITI_DEBUG: "1" },
      },
    });

    const log = (stdout + stderr).replace(/[\u001B\u009B][[\]()#;?]*(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PRZcf-ntqry=><~]/g, "");
    const imports = log
      .split("\n")
      .filter((l) => l.includes("[native] [import]") && l.includes("esm-dep/index.js"));
    const hits = imports.filter((l) => l.includes("[hit]"));

    // Six edges reach the dependency; only the first one imports it.
    expect(imports.length).toBe(6);
    expect(hits.length).toBe(5);
    // Node evaluates it once, before and after the fix.
    expect(log).toContain("EVALS=1");
  });
});
