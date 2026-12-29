import { createJiti } from "../../../lib/jiti-native.mjs";

export function createFixtureJiti() {
  return createJiti(import.meta.url, { importMeta: import.meta });
}

export default "import";
