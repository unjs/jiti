import { existsSync } from "node:fs";
import { resolveAlias } from "pathe/utils";
import { fileURLToPath, resolvePathSync } from "mlly";
import { join, dirname } from "pathe";
import type { Context, JitiResolveOptions } from "./types";
import { isDir } from "./utils";

const RELATIVE_RE = /^\.\.?[\\/]/;
const JS_EXT_RE = /\.(c|m)?j(sx?)$/;
const TS_EXT_RE = /\.(c|m)?t(sx?)$/;

export function jitiResolve(
  ctx: Context,
  id: string,
  options: JitiResolveOptions & {
    async?: boolean;
    paths?: string[];
    skipTsConfigPaths?: boolean;
  },
): string {
  let resolved, lastError;

  if (ctx.isNativeRe.test(id)) {
    return id;
  }

  // Resolve tsconfig paths
  if (ctx.resolveTsConfigPaths && !options.skipTsConfigPaths) {
    const candidates = ctx.resolveTsConfigPaths(id);
    for (const candidate of candidates) {
      const resolved = jitiResolve(ctx, candidate, {
        ...options,
        try: true,
        skipTsConfigPaths: true,
      });
      if (resolved) {
        return resolved;
      }
    }
  }

  // Resolve alias
  if (ctx.alias) {
    id = resolveAlias(id, ctx.alias);
  }

  // Resolve parent URL
  let parentURL = options?.parentURL || ctx.url;
  if (isDir(parentURL)) {
    parentURL = join(parentURL as string, "_index.js");
  }

  // Fast path for TypeScript-style `./foo.js` imports of `./foo.ts`, which
  // would otherwise probe every condition/extension set before reaching the
  // `.ts` fallback below. An existing `./foo.js` file or directory wins.
  if (
    RELATIVE_RE.test(id) &&
    JS_EXT_RE.test(id) &&
    !relativeTargetExists(parentURL, id)
  ) {
    resolved = tryNativeRequireResolve(
      ctx,
      id.replace(JS_EXT_RE, ".$1t$2"),
      parentURL,
      options,
    );
    if (resolved) {
      return resolved;
    }
  }

  // Try resolving with ESM compatible Node.js resolution in async context
  const conditionSets = (
    options?.async
      ? [options?.conditions, ["node", "import"], ["node", "require"]]
      : [options?.conditions, ["node", "require"], ["node", "import"]]
  ).filter(Boolean);
  for (const conditions of conditionSets) {
    try {
      resolved = resolvePathSync(id, {
        url: parentURL,
        conditions,
        extensions: ctx.opts.extensions,
      });
    } catch (error) {
      lastError = error;
    }
    if (resolved) {
      return resolved;
    }
  }

  // Try native require resolve with additional extensions and /index as fallback
  try {
    return ctx.nativeRequire.resolve(id, { paths: options.paths });
  } catch (error) {
    lastError = error;
  }
  for (const ext of ctx.additionalExts) {
    resolved =
      tryNativeRequireResolve(ctx, id + ext, parentURL, options) ||
      tryNativeRequireResolve(ctx, id + "/index" + ext, parentURL, options);
    if (resolved) {
      return resolved;
    }
    // Try resolving .ts files with .js extension
    if (
      TS_EXT_RE.test(ctx.filename) ||
      TS_EXT_RE.test(ctx.parentModule?.filename || "") ||
      JS_EXT_RE.test(id)
    ) {
      resolved = tryNativeRequireResolve(
        ctx,
        id.replace(JS_EXT_RE, ".$1t$2"),
        parentURL,
        options,
      );
      if (resolved) {
        return resolved;
      }
    }
  }

  if (options?.try) {
    // Well-typed in types.d.ts
    return undefined as unknown as string;
  }

  throw lastError;
}

function tryNativeRequireResolve(
  ctx: Context,
  id: string,
  parentURL: URL | string,
  options?: { paths?: string[] },
) {
  try {
    return ctx.nativeRequire.resolve(id, {
      ...options,
      paths: [dirname(fileURLToPath(parentURL)), ...(options?.paths || [])],
    });
  } catch {
    // Ignore errors
  }
}

// Non-file parent URLs (e.g. `data:`, `http:`) make `fileURLToPath` throw;
// treat them as existing so the fast path is skipped cleanly.
function relativeTargetExists(parentURL: URL | string, id: string): boolean {
  try {
    return existsSync(join(dirname(fileURLToPath(parentURL)), id));
  } catch {
    return true;
  }
}
