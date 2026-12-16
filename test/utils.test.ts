import { afterEach, describe, beforeEach, it, expect, vi } from "vitest";
import { isWindows } from "std-env";
import { getCacheDir } from "../src/cache";
import { createJiti } from "../lib/jiti.mjs";

describe("utils", () => {
  it("resolves extensionless JSX when enabled through options", () => {
    vi.stubEnv("JITI_JSX", "false");
    try {
      const jiti = createJiti(import.meta.url, { jsx: true });
      expect(jiti.resolve("./fixtures/jsx/react")).toBe(
        jiti.resolve("./fixtures/jsx/react.jsx"),
      );
      const explicit = createJiti(import.meta.url, {
        jsx: true,
        extensions: [".ts"],
      });
      expect(() => explicit.resolve("./fixtures/jsx/react")).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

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
