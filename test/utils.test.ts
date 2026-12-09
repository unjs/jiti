import { afterEach, describe, beforeEach, it, expect, vi } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "pathe";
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

  describe.skipIf(isWindows)("getCacheDir with node_modules", () => {
    let root: string;

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "jiti-cache-dir-"));
      mkdirSync(join(root, "src/sub"), { recursive: true });
    });

    afterEach(() => {
      const nmDir = join(root, "node_modules");
      if (existsSync(nmDir)) {
        chmodSync(nmDir, 0o755);
      }
      rmSync(root, { recursive: true, force: true });
    });

    it("uses node_modules next to a root-level file", () => {
      mkdirSync(join(root, "node_modules"));
      expect(getCacheDir({ filename: join(root, "_index.js") } as any)).toBe(
        join(root, "node_modules/.cache/jiti"),
      );
    });

    it("walks up to the nearest node_modules for nested files", () => {
      mkdirSync(join(root, "node_modules"));
      expect(
        getCacheDir({ filename: join(root, "src/sub/loader.ts") } as any),
      ).toBe(join(root, "node_modules/.cache/jiti"));
    });

    it("falls back to tmpdir when node_modules is not writable", () => {
      mkdirSync(join(root, "node_modules"));
      chmodSync(join(root, "node_modules"), 0o555);
      expect(getCacheDir({ filename: join(root, "_index.js") } as any)).toBe(
        join(tmpdir(), "jiti"),
      );
    });

    it("falls back to tmpdir when there is no node_modules", () => {
      expect(
        getCacheDir({ filename: join(root, "src/sub/loader.ts") } as any),
      ).toBe(join(tmpdir(), "jiti"));
    });
  });
});
