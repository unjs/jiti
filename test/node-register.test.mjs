import "jiti/register";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile as execFileCb } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert";

const execFile = promisify(execFileCb);
const registerUrl = new URL("../lib/jiti-register.mjs", import.meta.url).href;

async function runWithRegister(entry, env = {}) {
  const { stdout } = await execFile(
    process.execPath,
    ["--import", registerUrl, entry],
    {
      env: {
        ...process.env,
        ...env,
      },
    },
  );
  return stdout;
}

async function withTempProject(files, fn) {
  const dir = await mkdtemp(join(tmpdir(), "jiti-register-test-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dir, name), content, "utf8");
    }
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const fixturesDir = fileURLToPath(new URL("fixtures", import.meta.url));

const fixtures = await readdir(fixturesDir);

for (const fixture of fixtures) {
  test("fixtures/" + fixture + " (ESM)", async () => {
    const promise = import(`./fixtures/${fixture}`);
    const shouldReject =
      fixture === "error-parse" || fixture === "error-runtime";
    if (await shouldReject) {
      assert.rejects(promise);
    } else {
      assert.doesNotReject(promise);
    }
  });
}

test("jiti/register: named exports of .ts modules from native .mjs", async () => {
  await withTempProject(
    {
      "package.json": JSON.stringify({ type: "module" }),
      "dep.ts": `
export type DepType = { id: number };
export function depFn(x: number): number {
  return x * 2;
}
export const depVal = "dep-val";
export default "dep-default";
`,
      "star.ts": `
console.log("star.ts evaluated");
export const starValue = "from-star";
export const overridden = "star-overridden";
export function starAdd(a: number, b: number): number {
  return a + b;
}
`,
      "all-exports.ts": `
export type MyType = string;
export interface MyInterface {
  value: number;
}
export declare const declaredOnly: number;
export type { DepType } from "./dep.ts";
export type * from "./dep.ts";
export type * as DepTypeNs from "./dep.ts";

export function add(a: number, b: number): number {
  return a + b;
}
export async function asyncMul(a: number, b: number): Promise<number> {
  return a * b;
}
export class Greeter {
  constructor(public name: string) {}
  greet(): string {
    return "hello " + this.name;
  }
}
export const answer: number = 42;
export let mutable = "init";
export var legacy = true;
export const { dA, dB: dRenamed } = { dA: 1, dB: 2 },
  [arrFirst, ...arrRest] = [10, 20, 30];

export enum Color {
  Red = "red",
  Green = "green",
}
export const enum Flag {
  A = 1,
  B = 2,
}
export namespace Utils {
  export const version = 1;
}

const localVal = "local";
const otherLocal = "aliased";
const keptVal = "kept";
export { localVal, otherLocal as aliasedVal, type MyType as AliasType, keptVal };

export { depFn, depVal as renamedDepVal, default as depDefault } from "./dep.ts";
export * as depNs from "./dep.ts";
export * from "./star.ts";
export const overridden = "local-override";

export default function defaultExport(): string {
  return "default-fn";
}
`,
      "falsy-default.ts": `
export const named = "ok";
export default 0;
`,
      "main.mjs": `
import defaultExport, {
  add,
  asyncMul,
  Greeter,
  answer,
  mutable,
  legacy,
  dA,
  dRenamed,
  arrFirst,
  arrRest,
  Color,
  Flag,
  Utils,
  localVal,
  aliasedVal,
  keptVal,
  depFn,
  renamedDepVal,
  depDefault,
  depNs,
  starValue,
  starAdd,
  overridden,
} from "./all-exports.ts";
import * as allNs from "./all-exports.ts";
import falsyDef, { named as falsyNamed } from "./falsy-default.ts";

const output = {
  defaultResult: defaultExport(),
  nsDefaultMatches: allNs.default === defaultExport,
  hasTypeExport: "MyType" in allNs || "MyInterface" in allNs || "declaredOnly" in allNs || "DepType" in allNs || "AliasType" in allNs || "DepTypeNs" in allNs,
  add: add(2, 3),
  asyncMul: await asyncMul(4, 5),
  greeter: new Greeter("jiti").greet(),
  answer,
  mutable,
  legacy,
  dA,
  dRenamed,
  arrFirst,
  arrRest,
  color: Color.Red,
  flag: Flag.B,
  nsVersion: Utils.version,
  localVal,
  aliasedVal,
  keptVal,
  depFn: depFn(7),
  renamedDepVal,
  depDefault,
  depNsVal: depNs.depVal,
  starValue,
  starAdd: starAdd(10, 15),
  overridden,
  falsyDef,
  falsyNamed,
};
console.log(JSON.stringify(output));
`,
    },
    async (dir) => {
      const cacheDir = join(dir, ".cache");
      const entry = join(dir, "main.mjs");

      // Run twice to verify both fsCache miss and fsCache hit
      for (const run of [1, 2]) {
        const stdout = await runWithRegister(entry, {
          JITI_FS_CACHE: cacheDir,
        });
        const lines = stdout.trim().split("\n");
        const starCount = lines.filter((l) => l === "star.ts evaluated").length;
        assert.strictEqual(
          starCount,
          1,
          `star.ts should evaluate once on run ${run}`,
        );
        const result = JSON.parse(lines.at(-1));
        assert.deepStrictEqual(result, {
          defaultResult: "default-fn",
          nsDefaultMatches: true,
          hasTypeExport: false,
          add: 5,
          asyncMul: 20,
          greeter: "hello jiti",
          answer: 42,
          mutable: "init",
          legacy: true,
          dA: 1,
          dRenamed: 2,
          arrFirst: 10,
          arrRest: [20, 30],
          color: "red",
          flag: 2,
          nsVersion: 1,
          localVal: "local",
          aliasedVal: "aliased",
          keptVal: "kept",
          depFn: 14,
          renamedDepVal: "dep-val",
          depDefault: "dep-default",
          depNsVal: "dep-val",
          starValue: "from-star",
          starAdd: 25,
          overridden: "local-override",
          falsyDef: 0,
          falsyNamed: "ok",
        });
      }
    },
  );
});

test("jiti/register: wrapper variable collision safety, special export names, and hashbang", async () => {
  await withTempProject(
    {
      "package.json": JSON.stringify({ type: "module" }),
      "collisions.ts": `
export const module = "user-module";
export const filename = "user-filename";
export const dirname = "user-dirname";
export const jiti = "user-jiti";
export const _module = "user-_module";
export const exports = "user-exports";
export const require = "user-require";
const special = "special-val";
export { special as "kebab-name", special as "class", special as "a*/b" };
`,
      "cli.ts": `#!/usr/bin/env node
export const fromCli = "cli-ok";
`,
      "main.mjs": `
import * as ns from "./collisions.ts";
import {
  module,
  filename,
  dirname,
  jiti,
  _module,
  exports,
  require,
} from "./collisions.ts";
import { fromCli } from "./cli.ts";

console.log(
  JSON.stringify({
    module,
    filename,
    dirname,
    jiti,
    _module,
    exports,
    require,
    kebab: ns["kebab-name"],
    reserved: ns["class"],
    commentClose: ns["a*/b"],
    fromCli,
  }),
);
`,
    },
    async (dir) => {
      const stdout = await runWithRegister(join(dir, "main.mjs"), {
        JITI_FS_CACHE: "false",
      });
      assert.deepStrictEqual(JSON.parse(stdout.trim()), {
        module: "user-module",
        filename: "user-filename",
        dirname: "user-dirname",
        jiti: "user-jiti",
        _module: "user-_module",
        exports: "user-exports",
        require: "user-require",
        kebab: "special-val",
        reserved: "special-val",
        commentClose: "special-val",
        fromCli: "cli-ok",
      });
    },
  );
});

test("jiti/register: entry .ts file in a circular import evaluates once", async () => {
  await withTempProject(
    {
      "package.json": JSON.stringify({ type: "module" }),
      "a.ts": `
import { getName, getDefault } from "./b.ts";
console.log("a.ts evaluated");
export const name: string = "a";
export default "a-default";
console.log(getName());
console.log(getDefault());
`,
      "b.ts": `
import aDefault, { name } from "./a.ts";
console.log("b.ts evaluated");
export function getName(): string {
  return "name is " + name;
}
export function getDefault(): string {
  return "default is " + aDefault;
}
`,
    },
    async (dir) => {
      for (const moduleCache of ["true", "false"]) {
        const stdout = await runWithRegister(join(dir, "a.ts"), {
          JITI_FS_CACHE: "false",
          JITI_MODULE_CACHE: moduleCache,
        });
        assert.deepStrictEqual(stdout.trim().split("\n"), [
          "b.ts evaluated",
          "a.ts evaluated",
          "name is a",
          "default is a-default",
        ]);
      }
    },
  );
});

test("jiti/register: native .mjs importing .ts files in a circular dependency", async () => {
  await withTempProject(
    {
      "package.json": JSON.stringify({ type: "module" }),
      "a.ts": `
import { getName } from "./b.ts";
console.log("a.ts evaluated");
export const name: string = "a";
export const computed: string = getName();
`,
      "b.ts": `
import { name } from "./a.ts";
console.log("b.ts evaluated");
export function getName(): string {
  return "name is " + name;
}
`,
      "main.mjs": `
import { name, computed } from "./a.ts";
import { getName } from "./b.ts";

console.log(JSON.stringify({ name, computed, fromB: getName() }));
`,
    },
    async (dir) => {
      const stdout = await runWithRegister(join(dir, "main.mjs"), {
        JITI_FS_CACHE: "false",
      });
      const lines = stdout.trim().split("\n");
      assert.strictEqual(
        lines.filter((l) => l === "a.ts evaluated").length,
        1,
        "a.ts should evaluate only once",
      );
      assert.strictEqual(
        lines.filter((l) => l === "b.ts evaluated").length,
        1,
        "b.ts should evaluate only once",
      );
      assert.deepStrictEqual(JSON.parse(lines.at(-1)), {
        name: "a",
        computed: "name is a",
        fromB: "name is a",
      });
    },
  );
});

// Verify dynamic import() with file URL also exposes named exports
test("jiti/register: dynamic import() of .ts module exposes named exports", async () => {
  await withTempProject(
    {
      "package.json": JSON.stringify({ type: "module" }),
      "math.ts": `
export function add(a: number, b: number): number {
  return a + b;
}
export const PI = 3.14;
`,
    },
    async (dir) => {
      const mod = await import(pathToFileURL(join(dir, "math.ts")).href);
      assert.strictEqual(mod.add(4, 6), 10);
      assert.strictEqual(mod.PI, 3.14);
    },
  );
});
