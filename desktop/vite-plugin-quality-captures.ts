import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

const PREFIX = "/__conjure/captures";
const MAX_BYTES = 120 * 1024 * 1024;

function capturesRoot(repoRoot: string): string {
  return path.resolve(repoRoot, "benchmarks/captures");
}

function safeJoin(root: string, relativePath: string): string {
  const trimmed = relativePath.replace(/^\/+/, "");
  if (trimmed === "catalog.json") return path.join(root, trimmed);
  if (trimmed.includes("..") || trimmed.includes("\\")) {
    throw new Error("Unsafe capture path");
  }
  if (!trimmed.startsWith("selfies/") && !trimmed.startsWith("takes/")) {
    throw new Error("Unsafe capture path");
  }
  return path.join(root, trimmed);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        reject(new Error("Capture too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", type);
  res.end(body);
}

function contentType(filePath: string): string {
  if (filePath.endsWith(".json")) return "application/json";
  if (filePath.endsWith(".jpg") || filePath.endsWith(".jpeg")) return "image/jpeg";
  if (filePath.endsWith(".webm")) return "video/webm";
  if (filePath.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}

export function qualityCapturesPlugin(repoRoot: string): Plugin {
  const root = capturesRoot(repoRoot);
  return {
    name: "conjure-quality-captures",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith(PREFIX)) {
          next();
          return;
        }
        try {
          fs.mkdirSync(path.join(root, "selfies"), { recursive: true });
          fs.mkdirSync(path.join(root, "takes"), { recursive: true });
          const parsed = new URL(url, "http://conjure.local");
          const rel = parsed.searchParams.get("path") ?? "";

          if (req.method === "GET" && parsed.pathname === `${PREFIX}/catalog`) {
            const catalogPath = path.join(root, "catalog.json");
            if (!fs.existsSync(catalogPath)) {
              send(res, 200, JSON.stringify({ version: 1, items: [] }), "application/json");
              return;
            }
            send(res, 200, fs.readFileSync(catalogPath), "application/json");
            return;
          }

          if (req.method === "GET" && parsed.pathname === `${PREFIX}/file`) {
            const filePath = safeJoin(root, rel);
            if (!fs.existsSync(filePath)) {
              send(res, 404, "Not found", "text/plain");
              return;
            }
            send(res, 200, fs.readFileSync(filePath), contentType(filePath));
            return;
          }

          if (req.method === "PUT" && parsed.pathname === `${PREFIX}/file`) {
            const filePath = safeJoin(root, rel);
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            const body = await readBody(req);
            fs.writeFileSync(filePath, body);
            send(res, 200, JSON.stringify({ ok: true, path: rel }), "application/json");
            return;
          }

          if (req.method === "PUT" && parsed.pathname === `${PREFIX}/catalog`) {
            const catalogPath = path.join(root, "catalog.json");
            const incoming = JSON.parse((await readBody(req)).toString("utf8"));
            fs.writeFileSync(catalogPath, JSON.stringify(incoming, null, 2));
            send(res, 200, JSON.stringify({ ok: true }), "application/json");
            return;
          }

          send(res, 404, "Not found", "text/plain");
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          send(res, 400, message, "text/plain");
        }
      });
    },
  };
}
