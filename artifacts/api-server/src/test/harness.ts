import { once } from "node:events";
import type { Server } from "node:http";
import app from "../app";

export interface TestServer {
  url: string;
  close(): Promise<void>;
}

/** Boots the real Express app on an ephemeral port (no fake middleware). */
export async function startTestServer(): Promise<TestServer> {
  const server: Server = app.listen(0);
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("test server has no TCP address");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

/** Extracts a single cookie's `name=value` pair from Set-Cookie headers. */
export function cookiePair(
  setCookies: string[],
  name: string,
): string | null {
  for (const header of setCookies) {
    const [pair] = header.split(";");
    const eq = pair.indexOf("=");
    if (pair.slice(0, eq).trim() === name) {
      return `${name}=${pair.slice(eq + 1)}`;
    }
  }
  return null;
}
