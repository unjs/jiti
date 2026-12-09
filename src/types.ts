import type { JitiOptions, ModuleCache } from "../lib/types";
export type {
  JitiOptions,
  ModuleCache,
  EvalModuleOptions,
  Jiti,
  TransformOptions,
  TransformResult,
  JitiResolveOptions,
} from "../lib/types";

export interface Context {
  filename: string;
  url: string;
  parentModule?: NodeModule;
  parentCache?: ModuleCache;
  nativeImport?: (id: string) => Promise<any>;
  /**
   * Native ESM import promises, keyed by resolved filename.
   *
   * Node's ESM registry evaluates a URL once per process and never re-evaluates
   * it: a second import of the same file can only observe the same module. This
   * map lets the next edge reuse the first import's promise instead of walking
   * jiti's read / nearest-package.json / import path again. One map per jiti
   * instance, shared by its nested contexts; a rejected import removes its
   * entry so failures and transpile fallbacks stay per call.
   */
  nativeImports: Map<string, Promise<any>>;
  onError?: (error: Error) => void;
  opts: JitiOptions;
  nativeModules: string[];
  transformModules: string[];
  isNativeRe: RegExp;
  isTransformRe: RegExp;
  alias?: Record<string, string>;
  resolveTsConfigPaths?: (specifier: string) => string[];
  additionalExts: string[];
  nativeRequire: NodeRequire;
  createRequire: (typeof import("node:module"))["createRequire"];
}
