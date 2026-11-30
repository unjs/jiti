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
