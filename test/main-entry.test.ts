import { join, resolve } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, describe, expect, it } from "vitest";
import { x } from "tinyexec";

const jitiPath = resolve(__dirname, "../lib/jiti-cli.mjs");

function writeFiles(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "jiti-main-entry-"));
  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(join(dir, name), contents);
  }
  return dir;
}

const registerPath = resolve(__dirname, "../lib/jiti-register.mjs");

async function runCli(entry: string, args = [jitiPath, entry]) {
  const { stdout, stderr, exitCode } = await x("node", args, {
    nodeOptions: { stdio: "pipe", env: { JITI_CACHE: "false" } },
  });
  const errors = stderr
    .split("\n")
    .filter(
      (l) =>
        l &&
        !l.includes("ExperimentalWarning") &&
        !l.includes("DeprecationWarning") &&
        !l.includes("--trace-deprecation"),
    );
  return { stdout, errors: errors.join("\n").trim(), exitCode };
}

describe("main entry", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sets import.meta.main for the entry only (.ts)", async () => {
    const dir = writeFiles({
      "package.json": JSON.stringify({ type: "module" }),
      "helper.ts": `export const helperMain: boolean = import.meta.main;\n`,
      "entry.ts": [
        `import { helperMain } from "./helper.ts";`,
        `console.log("entry:", import.meta.main);`,
        `console.log("helper:", helperMain);`,
      ].join("\n"),
    });
    dirs.push(dir);

    const { stdout, errors } = await runCli(join(dir, "entry.ts"));
    expect(errors).toBe("");
    expect(stdout).toContain("entry: true");
    expect(stdout).toContain("helper: false");
  });

  it("keeps import.meta.main with jiti/register", async () => {
    const dir = writeFiles({
      "package.json": JSON.stringify({ type: "module" }),
      "helper.ts": `export const helperMain: boolean = import.meta.main;\n`,
      "entry.ts": [
        `import { helperMain } from "./helper.ts";`,
        `console.log("entry:", import.meta.main);`,
        `console.log("helper:", helperMain);`,
      ].join("\n"),
    });
    dirs.push(dir);

    const entry = join(dir, "entry.ts");
    const { stdout, errors } = await runCli(entry, [
      "--import",
      registerPath,
      entry,
    ]);
    expect(errors).toBe("");
    expect(stdout).toContain("entry: true");
    expect(stdout).toContain("helper: false");
  });

  it("sets require.main for the entry only (.cts)", async () => {
    const dir = writeFiles({
      "helper.cts": `module.exports = { helperMain: require.main === module };\n`,
      "entry.cts": [
        `const { helperMain } = require("./helper.cts");`,
        `console.log("entry:", require.main === module);`,
        `console.log("helper:", helperMain);`,
      ].join("\n"),
    });
    dirs.push(dir);

    const { stdout, errors } = await runCli(join(dir, "entry.cts"));
    expect(errors).toBe("");
    expect(stdout).toContain("entry: true");
    expect(stdout).toContain("helper: false");
  });

  it("keeps working when require is shadowed", async () => {
    const dir = writeFiles({
      "package.json": JSON.stringify({ type: "module" }),
      "entry.ts": [
        `import { createRequire } from "node:module";`,
        `console.log("main:", typeof import.meta.main);`,
        `const require = createRequire(import.meta.url);`,
        `console.log("resolved:", typeof require.resolve);`,
      ].join("\n"),
    });
    dirs.push(dir);

    const { stdout, errors } = await runCli(join(dir, "entry.ts"));
    expect(errors).toBe("");
    expect(stdout).toContain("main: boolean");
    expect(stdout).toContain("resolved: function");
  });
});
