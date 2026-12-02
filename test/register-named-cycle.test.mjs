import { fileURLToPath } from "node:url";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const registerPath = fileURLToPath(
  new URL("../lib/jiti-register.mjs", import.meta.url),
);
const jitiPath = fileURLToPath(new URL("../lib/jiti.mjs", import.meta.url));

async function makeProject(files) {
  const dir = await mkdtemp(join(tmpdir(), "jiti-register-"));
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  for (const [name, contents] of Object.entries(files)) {
    await writeFile(join(dir, name), contents);
  }
  return dir;
}

async function run(dir, entry) {
  const { stdout } = await execFileAsync(
    process.execPath,
    ["--import", registerPath, entry],
    { cwd: dir, env: { ...process.env, NODE_NO_WARNINGS: "1" } },
  );
  return stdout.trim();
}

test("jiti/register exposes named exports from a .ts module to native ESM", async () => {
  const dir = await makeProject({
    "math.ts":
      "export function add(a: number, b: number): number { return a + b; }\n",
    "main.mjs": 'import { add } from "./math.ts";\nconsole.log(add(1, 2));\n',
  });
  assert.equal(await run(dir, "main.mjs"), "3");
});

test("jiti/register evaluates a cyclic .ts entry only once", async () => {
  const dir = await makeProject({
    "b.ts":
      'import { name } from "./a.ts";\nexport function getName(): string { return "name is " + name; }\n',
    "a.ts":
      'import { getName } from "./b.ts";\nconsole.log("a.ts evaluated");\nexport const name: string = "a";\nconsole.log(getName());\n',
  });
  assert.equal(await run(dir, "a.ts"), "a.ts evaluated\nname is a");
});

test("jiti/register exposes names re-exported through a .ts barrel", async () => {
  const dir = await makeProject({
    "math.ts":
      "export function add(a: number, b: number): number { return a + b; }\n",
    "barrel.ts": 'export { add } from "./math.ts";\n',
    "main.mjs": 'import { add } from "./barrel.ts";\nconsole.log(add(2, 3));\n',
  });
  assert.equal(await run(dir, "main.mjs"), "5");
});

test("jiti/register keeps exports named like wrapper bindings", async () => {
  const dir = await makeProject({
    "names.ts":
      'export const filename = "f";\nexport const dirname = "d";\nexport const jiti = "j";\nexport const module = "m";\n',
    "main.mjs":
      'import { filename, dirname, jiti, module } from "./names.ts";\nconsole.log(filename, dirname, jiti, module);\n',
  });
  assert.equal(await run(dir, "main.mjs"), "f d j m");
});

test("jiti/register does not cache a failed evaluation", async () => {
  const dir = await makeProject({
    "bad.ts": 'export const value = 1;\nthrow new Error("boom");\n',
    "main.mjs": `import { createJiti } from ${JSON.stringify(jitiPath)};
const first = await import("./bad.ts").then(
  () => "loaded",
  (error) => "first: " + error.message,
);
const jiti = createJiti(import.meta.url);
let second;
try {
  await jiti.import("./bad.ts");
  second = "loaded";
} catch (error) {
  second = "second: " + error.message;
}
console.log(first);
console.log(second);
`,
  });
  assert.equal(await run(dir, "main.mjs"), "first: boom\nsecond: boom");
});

test("jiti/register exposes Unicode export names", async () => {
  const dir = await makeProject({
    "unicode.ts": "export const café = 3;\n",
    "main.mjs": 'import { café } from "./unicode.ts";\nconsole.log(café);\n',
  });
  assert.equal(await run(dir, "main.mjs"), "3");
});

test("jiti/register keeps a module that replaces module.exports with null loadable", async () => {
  const dir = await makeProject({
    "null.ts": "export const value = 1;\nmodule.exports = null;\n",
    "main.mjs":
      'import exported, { value } from "./null.ts";\nconsole.log(exported, value);\n',
  });
  assert.equal(await run(dir, "main.mjs"), "null undefined");
});
