// Servidor del modo demo para las capturas de la tienda: sirve el repo e inyecta shim.js (chrome y
// fetch simulados con una org "Acme Corporation" ficticia) en app/app.html, sin tocar el código de la app.
// Uso: node tools/store/demo/serve.mjs [puerto]  →  http://localhost:8765/app/app.html?host=acme.my.salesforce.com
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, resolve, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const port = Number(process.argv[2]) || 8765;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = join(root, path);
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    let body = await readFile(file);
    if (path === "/app/app.html") {
      body = body.toString().replace("<head>", `<head>\n  <script src="/tools/store/demo/shim.js"></script>`);
    }
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, () => console.log(`demo on http://localhost:${port}/app/app.html?host=acme.my.salesforce.com`));
