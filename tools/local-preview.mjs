import net from "node:net";
import defaults from "./local-preview.json" with { type: "json" };

/** Parse a loopback port, falling back to the committed owner default. */
export function parsePort(value, fallback = defaults.port) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`LISBOA_PORT must be an integer between 1 and 65535; got ${value}`);
  return port;
}

export function previewHost(env = process.env) {
  return env.LISBOA_HOST?.trim() || defaults.host;
}

export function previewPort(env = process.env) {
  return parsePort(env.LISBOA_PORT, defaults.port);
}

export function hostForUrl(host) {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

export function previewOrigin(env = process.env) {
  return `http://${hostForUrl(previewHost(env))}:${previewPort(env)}`;
}

/** Vite server/preview options for the selected host and port. */
export function previewServerOptions(env = process.env) {
  return { ...defaults, host: previewHost(env), port: previewPort(env) };
}

/** HMR websocket pattern matching an HTTP origin. */
export function websocketPattern(origin = previewOrigin()) {
  return `${origin.replace(/^http/, "ws")}/**`;
}

export function portFree(port, host = defaults.host) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.unref();
    probe.once("error", () => resolve(false));
    probe.listen({ host, port }, () => {
      probe.close(() => resolve(true));
    });
  });
}

/** Find a free port without stealing the owner's live preview on 5173. */
export async function findFreePort(preferred = defaults.port, host = defaults.host, attempts = 50) {
  for (let index = 0; index < attempts; index++) {
    const candidate = preferred + index;
    if (candidate <= 65535 && (await portFree(candidate, host))) return candidate;
  }
  throw new Error(`No free loopback port at or above ${preferred}`);
}
