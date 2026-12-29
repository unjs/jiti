import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdir } from "node:fs/promises";
import { test } from "node:test";

import { createJiti } from "../../lib/jiti-native.mjs";

import { createFixtureJiti } from "./resolve-fixture/import.mjs";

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

const fixtureURL = new URL("resolve-fixture/import.mjs", import.meta.url);
const fixtureName = "jiti-native-resolve-fixture";

test("native resolution uses the supplied parent without importMeta", async () => {
  const jiti = createJiti(import.meta.url);
  assert.equal(
    jiti.esmResolve("./resolve-fixture/import.mjs"),
    fixtureURL.href,
  );
  assert.equal(
    (await jiti.import<{ default: string }>("./resolve-fixture/import.mjs"))
      .default,
    "import",
  );
});

test("native resolution honors parentURL overrides", async () => {
  const jiti = createJiti(import.meta.url, { importMeta: import.meta });
  assert.equal(
    jiti.esmResolve("./import.mjs", { parentURL: fixtureURL }),
    fixtureURL.href,
  );
  assert.equal(
    jiti.esmResolve("./import.mjs", fixtureURL.href),
    fixtureURL.href,
  );
  assert.equal(
    (
      await jiti.import<{ default: string }>("./import.mjs", {
        parentURL: fixtureURL,
      })
    ).default,
    "import",
  );
});

test("native resolution handles dot-segment and URL suffixes", () => {
  const jiti = createJiti(fixtureURL.href);
  assert.equal(jiti.esmResolve("./import.mjs"), fixtureURL.href);
  assert.equal(jiti.esmResolve("."), new URL(".", fixtureURL).href);
  assert.equal(jiti.esmResolve(".."), new URL("..", fixtureURL).href);
  assert.equal(
    jiti.esmResolve("./import.mjs?query=1#fragment"),
    new URL("import.mjs?query=1#fragment", fixtureURL).href,
  );
});

test("native resolution preserves import conditions and builtins", async () => {
  const jiti = createFixtureJiti();
  assert.equal(jiti.esmResolve(fixtureName), fixtureURL.href);
  assert.equal(
    (await jiti.import<{ default: string }>(fixtureName)).default,
    "import",
  );
  assert.equal(createRequire(fixtureURL)(fixtureName), "require");
  const withoutImportMeta = createJiti(import.meta.url);
  assert.equal(withoutImportMeta.esmResolve("fs"), "node:fs");
  assert.equal(withoutImportMeta.esmResolve("node:fs"), "node:fs");
  assert.equal(withoutImportMeta.esmResolve(fixtureURL.href), fixtureURL.href);
  assert.equal(
    withoutImportMeta.esmResolve("/native-resolution-absolute.mjs"),
    import.meta.resolve("/native-resolution-absolute.mjs"),
  );
});

test("native resolution leaves existing bare resolution behavior unchanged", async () => {
  const foreign = createJiti(fixtureURL.href);
  // Node's second import.meta.resolve parameter is only effective with
  // --experimental-import-meta-resolve (including via NODE_OPTIONS).
  const supportsParent =
    import.meta.resolve("./import.mjs", fixtureURL.href) === fixtureURL.href;
  if (supportsParent) {
    assert.equal(foreign.esmResolve(fixtureName), fixtureURL.href);
    assert.equal(
      (await foreign.import<{ default: string }>(fixtureName)).default,
      "import",
    );
  } else {
    assert.equal(foreign.esmResolve("jiti"), import.meta.resolve("jiti"));
    assert.equal(foreign.esmResolve(fixtureName, { try: true }), undefined);
  }
});
