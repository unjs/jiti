import { afterEach, describe, beforeEach, it, expect, vi } from "vitest";
import { isWindows } from "std-env";
import { getCacheDir } from "../src/cache";

describe("utils", () => {
  describe.skipIf(isWindows)("getCacheDir", () => {
    const cwd = "/cwd";
    const notCwd = `${cwd}__NOT__`;

    beforeEach(() => {
      vi.spyOn(process, "cwd").mockImplementation(() => cwd);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    it("returns the system's TMPDIR when TMPDIR is not set", () => {
      const originalTmpdir = process.env.TMPDIR;
      delete process.env.TMPDIR;
      expect(getCacheDir({} as any)).toBe("/tmp/jiti");
      process.env.TMPDIR = originalTmpdir;
    });

    it("returns TMPDIR when TMPDIR is not CWD", () => {
      vi.stubEnv("TMPDIR", notCwd);
      expect(getCacheDir({} as any)).toBe("/cwd__NOT__/jiti");
    });

    it("returns the system's TMPDIR when TMPDIR is CWD", () => {
      vi.stubEnv("TMPDIR", cwd);
      expect(getCacheDir({} as any)).toBe("/tmp/jiti");
    });

    it("returns TMPDIR when TMPDIR is CWD and TMPDIR is kept", () => {
      vi.stubEnv("TMPDIR", cwd);
      vi.stubEnv("JITI_RESPECT_TMPDIR_ENV", "true");

      expect(getCacheDir({} as any)).toBe("/cwd/jiti");
    });
  });
});

describe("esmResolve", () => {
  it("does not throw for non-file parent URLs in try mode", async () => {
    const { createJiti } = await import("../lib/jiti.mjs");
    const jiti = createJiti(import.meta.url);
    for (const href of ["data:text/javascript,", "http://example.com/a.js"]) {
      const parentURL = new URL(href) as any;
      expect(jiti.esmResolve("./missing.js", { parentURL, try: true })).toBe(
        undefined,
      );
    }
  });

  it("resolves relative .js/.mjs specifiers to .ts/.mts while keeping existing .js files and dirs", async () => {
    const { createJiti } = await import("../lib/jiti.mjs");
    const jiti = createJiti(import.meta.url);
    const parentURL = new URL(
      "fixtures/ts-js-ext/index.ts",
      import.meta.url,
    ) as any;
    expect(jiti.esmResolve("./a.js", { parentURL })).toMatch(/[/\\]a\.ts$/);
    expect(jiti.esmResolve("./b.js", { parentURL })).toMatch(/[/\\]b\.js$/);
    expect(jiti.esmResolve("./c.mjs", { parentURL })).toMatch(/[/\\]c\.mts$/);
    expect(jiti.esmResolve("./dir.js", { parentURL })).toMatch(
      /[/\\]dir\.js[/\\]index\.ts$/,
    );
  });
});
