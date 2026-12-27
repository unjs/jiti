import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJiti } from "../lib/jiti.mjs";

describe("transformClassProps", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "jiti-class-props-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("does not reuse output cached without the option", async () => {
    const file = join(dir, "entity.ts");
    await writeFile(
      file,
      `
const Field = (): any => () => {};
class Entity { @Field() name: string; }
export const create = () => new Entity();
`,
    );

    const load = async (transformClassProps: boolean) => {
      const jiti = createJiti(import.meta.url, {
        fsCache: join(dir, "cache"),
        moduleCache: false,
        transformClassProps,
      });
      const mod = await jiti.import<{ create: () => unknown }>(file);
      return mod.create;
    };

    const withoutOption = await load(false);
    expect(() => withoutOption()).toThrow("Decorating class property failed");

    const withOption = await load(true);
    expect(() => withOption()).not.toThrow();
  });

  it("respects the option passed to jiti.transform()", () => {
    const jiti = createJiti(import.meta.url, {
      fsCache: join(dir, "cache"),
      transformClassProps: false,
    });
    const transform = (transformClassProps?: boolean) =>
      jiti.transform({
        filename: join(dir, "class.js"),
        source: "class Entity { #secret = 1; }",
        transformClassProps,
      });

    expect(transform()).toContain("#secret");
    expect(transform(true)).not.toContain("#secret");
    expect(transform(false)).toContain("#secret");
  });
});
