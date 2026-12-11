import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";

/** Wait for the child we launched to announce its bound address. */
export function waitForLocalVite(server, origin) {
  const lines = createInterface({ input: server.stdout });
  server.stdout.pipe(process.stdout, { end: false });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => failed("startup timed out"), 30_000);
    function cleanup() {
      clearTimeout(timer);
      lines.close();
      server.stdout.resume();
      server.off("exit", onExit);
      server.off("error", onError);
    }
    function failed(reason) {
      cleanup();
      reject(new Error(`Vite could not bind ${origin}/ (${reason}).`));
    }
    function onExit(code, signal) {
      failed(`exited with ${signal ?? code}`);
    }
    function onError(error) {
      failed(error.message);
    }
    server.once("exit", onExit);
    server.once("error", onError);
    lines.on("line", (line) => {
      const match = /Local:\s+(\S+)/u.exec(stripVTControlCharacters(line));
      if (match?.[1] !== `${origin}/`) return;
      cleanup();
      resolve();
    });
  });
}
