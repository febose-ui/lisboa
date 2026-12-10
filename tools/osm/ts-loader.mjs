import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Resolve extensionless relative imports inside tools/*.ts to .ts files or
 * directory index.ts files, so the pipeline can run directly with Node's
 * native TypeScript type stripping while tsc keeps using Bundler resolution.
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    if (!/\.[cm]?[jt]s$/.test(specifier)) {
      const parent = context.parentURL;
      if (parent !== undefined) {
        const base = fileURLToPath(new URL(specifier, parent));
        if (existsSync(`${base}.ts`)) {
          try {
            return await nextResolve(`${specifier}.ts`, context);
          } catch {
            // fall through to the directory index attempt
          }
        }
        if (existsSync(`${base}/index.ts`)) {
          try {
            return await nextResolve(`${specifier}/index.ts`, context);
          } catch {
            // fall through to the default resolution
          }
        }
      }
    }
  }
  return nextResolve(specifier, context);
}
