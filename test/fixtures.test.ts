import { join, resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { x } from "tinyexec";
import { describe, it, expect } from "vitest";
import fg from "fast-glob";
import { createJiti } from "../lib/jiti.mjs";

it.each([false, true])(
  "exposes source metadata to helpers (async: %s)",
  async (async) => {
    const jiti = createJiti(import.meta.url, {
      fsCache: false,
      moduleCache: false,
    });
    const filename = resolve(__dirname, "fixtures/import-meta/entry.ts");
    const source = `
    function inspect(meta: ImportMeta) {
      return {
        url: meta.url,
        filename: meta.filename,
        dirname: meta.dirname,
        resolved: meta.resolve!("./dirname.ts"),
      };
    }
    const key = "filename";
    export default {
      ...inspect(import.meta),
      directUrl: import.meta.url,
      computedFilename: import.meta[key],
      shared: import.meta === import.meta,
    };
  `;

    const result = await jiti.evalModule(source, { filename, async });
    expect(result).toMatchObject({
      default: {
        url: pathToFileURL(filename).href,
        filename,
        dirname: dirname(filename),
        resolved: pathToFileURL(resolve(dirname(filename), "dirname.ts")).href,
        directUrl: pathToFileURL(filename).href,
        computedFilename: filename,
        shared: true,
      },
    });
  },
);

describe("fixtures", async () => {
  const jitiPath = resolve(__dirname, "../lib/jiti-cli.mjs");

  const root = dirname(__dirname);
  const dir = join(__dirname, "fixtures");
  const fixtures = await fg("*/index.*", { cwd: dir });

  for (const fixture of fixtures) {
    const name = dirname(fixture);
    it(name, async () => {
      const fixtureEntry = join(dir, fixture);
      const cwd = dirname(fixtureEntry);

      // Clean up absolute paths and sourcemap locations for stable snapshots
      function cleanUpSnap(str: string) {
        return (
          (str + "\n")
            .replace(/\n\t/g, "\n")
            .replace(/\\+/g, "/")
            .split(cwd.replace(/\\/g, "/"))
            .join("<cwd>") // workaround for replaceAll in Node 14
            .split(root.replace(/\\/g, "/"))
            .join("<root>") // workaround for replaceAll in Node 14
            .replace(/:\d+:\d+([\s')])/g, "$1") // remove line numbers in stacktrace
            .replace(/node:(internal|events)/g, "$1") // in Node 16 internal will be presented as node:internal
            .replace(/\.js\)/g, ")")
            .replace(/file:\/{3}/g, "file://")
            .replace(/Node.js v[\d.]+/, "Node.js v<version>")
            .replace(/ParseError: \w:\/:\s+/, "ParseError: ") // Unknown chars in Windows
            .replace("TypeError [ERR_INVALID_ARG_TYPE]:", "TypeError:")
            .replace("eval_evalModule", "evalModule")
            .replace(/\(node:\d+\)/g, "(node)")
            // Node 18
            .replace(
              "  ErrorCaptureStackTrace(err);",
              "validateFunction(listener, 'listener');",
            )
            .replace("internal/errors:496", "events:276")
            .replace("    ^", "  ^")
            .replace(/ExperimentalWarning: CommonJS module/, "")
            // eslint-disable-next-line no-control-regex
            .replace(/\u001B\[[\d;]*m/gu, "")
            .trim()
        );
      }

      function extractErrors(stderr: string) {
        const errors = [] as string[];
        for (const m of stderr.matchAll(/\w*(Error|Warning).*:.*$/gm)) {
          errors.push(m[0]);
        }
        return errors;
      }

      const { stdout, stderr } = await x("node", [jitiPath, fixtureEntry], {
        nodeOptions: {
          cwd,
          stdio: "pipe",
          env: {
            JITI_CACHE: "false",
            JITI_JSX: "true",
          },
        },
      });

      if (name.includes("error")) {
        expect(extractErrors(cleanUpSnap(stderr))).toMatchSnapshot("stderr");
      } else {
        expect(stderr).toBe(""); // Expect no errors by default
      }

      expect(cleanUpSnap(stdout)).toMatchSnapshot("stdout");
    });
  }
});
