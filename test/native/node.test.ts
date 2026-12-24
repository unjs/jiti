import { readdir } from "node:fs/promises";
import { test } from "node:test";

import { createJiti } from "../../lib/jiti-native.mjs";

const fixtures = await readdir(new URL("../fixtures", import.meta.url));

const jiti = createJiti(import.meta.url, { importMeta: import.meta });

// Mostly broken because default type is set to commonjs in fixtures root
const ignore = new Set(
  [
    "error-runtime",
    "error-parse",
    "pure-esm-dep",
    "proto",
    "json",
    "esm",
    "env",
    "typescript",
    "top-level-await",
    "deps",
    "circular",
    "data-uri",
    "jsx",
    // TODO: Once supported, we should both enable test and avoid transform in supported Node.js versions
    "explicit-resource-management",
  ].filter(Boolean),
);

for (const fixture of fixtures) {
  if (ignore.has(fixture)) {
    continue;
  }

  test("fixtures/" + fixture + " (ESM) (Native)", async () => {
    await jiti.import("../fixtures/" + fixture);
  });
}

// #493: Node ignores the second argument of `import.meta.resolve` unless
// --experimental-import-meta-resolve is set, so a parent URL used to be
// dropped and relative specifiers resolved from jiti's own directory.
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function callerFixture() {
  const dir = await mkdtemp(join(tmpdir(), "jiti-native-"));
  await writeFile(join(dir, "exists.js"), "export default 1;\n");
  await writeFile(
    join(dir, "native.ts"),
    'console.log(import.meta.resolve("./exists.js"));\n',
  );
  return { dir, parent: pathToFileURL(join(dir, "caller.mjs")).href };
}

test("esmResolve honours the parent URL for a relative specifier (#493)", async () => {
  const { dir, parent } = await callerFixture();
  const nativeJiti = createJiti(parent);
  assert.equal(
    nativeJiti.esmResolve("./exists.js", { parentURL: parent }),
    pathToFileURL(join(dir, "exists.js")).href,
  );
});

test("esmResolve keeps an absolute specifier correct (#493)", async () => {
  const { dir, parent } = await callerFixture();
  const nativeJiti = createJiti(parent);
  const absolute = pathToFileURL(join(dir, "exists.js")).href;
  assert.equal(nativeJiti.esmResolve(absolute), absolute);
});

test("imports a relative TypeScript module from the caller (#493)", async () => {
  const { parent } = await callerFixture();
  const nativeJiti = createJiti(parent);
  await nativeJiti.import("./native.ts");
});
