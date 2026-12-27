import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".so": "application/octet-stream",
  ".sqlite": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
};

export function startTestServer({ root, port = 0 } = {}) {
  const demoRoot = resolve(root, "dist-static-demo");
  const repoRoot = resolve(root);
  const fixtureRoot = resolve(root, "tests", "fixtures");
  const server = http.createServer((request, response) => {
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      let file = null;
      if (url.pathname === "/adminer.js" || url.pathname === "/adminer.css") {
        file = join(repoRoot, url.pathname.slice(1));
      } else if (url.pathname.startsWith("/__fixture/")) {
        let rel = normalize(decodeURIComponent(url.pathname.slice("/__fixture/".length))).replace(/^\/+/, "");
        if (!rel || rel === ".") rel = "login.html";
        file = join(fixtureRoot, rel);
        if (!file.startsWith(fixtureRoot)) file = null;
      } else {
        let rel = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, "");
        if (!rel || rel === "." || rel.endsWith("/")) rel = rel && rel !== "." ? `${rel}index.html` : "index.html";
        file = join(demoRoot, rel);
        if (!file.startsWith(demoRoot)) file = null;
      }
      if (!file || !existsSync(file) || !statSync(file).isFile()) {
        const notFound = join(demoRoot, "404.html");
        if (existsSync(notFound)) {
          response.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
          response.end(readFileSync(notFound));
        } else {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("Not found");
        }
        return;
      }
      response.writeHead(200, {
        "Content-Type": MIME[extname(file)] || "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      response.end(readFileSync(file));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(String(error));
    }
  });
  return new Promise((resolveServer, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolveServer({
        port: address.port,
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
      });
    });
  });
}
