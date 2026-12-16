const resolved = import.meta.resolve("./dep.ts");
Object.assign(globalThis, { __importMetaResolveFixture: resolved });
console.log(resolved);
