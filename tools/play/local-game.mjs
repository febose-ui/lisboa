import { access } from "node:fs/promises";
import { createServer, preview } from "vite";
import local from "../local-preview.json" with { type: "json" };

/** Use a running game, or own a Vite preview for exactly the duration of a probe. */
export async function localGame(run, { dev = false } = {}) {
  const origin = process.env.LISBOA_ORIGIN ?? `http://${local.host}:${local.port}`;
  const response = await fetch(origin, { signal: AbortSignal.timeout(6000) }).catch((error) => {
    if (error.cause?.code === "ECONNREFUSED" && !process.env.LISBOA_ORIGIN) return;
    throw error;
  });
  let server;
  try {
    if (response) {
      if (!response.ok || !(await response.text()).includes('id="game"'))
        throw new Error(`Another application owns ${origin}`);
    } else if (dev) {
      server = await createServer({ server: local, logLevel: "error" });
      await server.listen();
    } else {
      for (const path of [
        "dist/index.html",
        "dist/lisbon/manifest.json",
        "dist/world/manifest.json",
      ]) {
        await access(path).catch(() => {
          throw new Error(`Missing ${path}. Generate the worlds and run npm run build first.`);
        });
      }
      server = await preview({ preview: local, logLevel: "error" });
    }
    return await run(origin);
  } finally {
    await server?.close();
  }
}
