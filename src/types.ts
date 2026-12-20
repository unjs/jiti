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

export type NativeImportCacheEntry = {
  value: any;
  raw: boolean;
};

export interface Context {
  filename: string;
  url: string;
  parentModule?: NodeModule;
  parentCache?: ModuleCache;
  nativeImport?: (id: string) => Promise<any>;
  nativeImportCache?: Map<string, Promise<NativeImportCacheEntry>>;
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
