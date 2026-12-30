import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { json } from "./lib/passcode.mts";

const PART_BYTES = 3_000_000; // Base64 transport overhead still fits the buffered response limit.
const FILE = /^(employees|booking_pace|months|\d{4}-(0[1-9]|1[012]))$/;
const dataDir = [
  join(process.cwd(), "netlify", "manager-data"),
  fileURLToPath(new URL("../manager-data/", import.meta.url)),
].find(dir => existsSync(join(dir, "months.json.gz")));

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

// GET /api/manager-data?check=1 or ?file=<name>&part=0 with x-manager-passcode.
// Concatenate parts 0..X-Parts-1 in order, then gunzip once. No Content-Encoding.
export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "GET") return json(405, { error: "Method not allowed" });
  const expected = Netlify.env.get("TIP_WORKSHEET_PASSCODE")?.trim();
  if (!expected) {
    return json(503, { error: "Manager access is not configured" });
  }
  if (!timingSafeEqual(digest(req.headers.get("x-manager-passcode") ?? ""), digest(expected))) {
    await new Promise(resolve => setTimeout(resolve, 500));
    return json(401, { error: "Wrong passcode" });
  }

  const query = new URL(req.url).searchParams;
  if (query.get("check") === "1") return json(200, { ok: true });
  const name = query.get("file") ?? "";
  const part = query.get("part") ?? "0";
  if (!FILE.test(name) || !/^(0|[1-9]\d*)$/.test(part) || !Number.isSafeInteger(Number(part))) {
    return json(400, { error: "Invalid file or part" });
  }
  if (!dataDir) return json(500, { error: "Missing manager data bundle" });

  try {
    const file = await open(join(dataDir, `${name}.json.gz`), "r");
    try {
      const { size } = await file.stat();
      const parts = Math.ceil(size / PART_BYTES);
      if (Number(part) >= parts) return json(416, { error: "Part out of range" });
      const offset = Number(part) * PART_BYTES;
      const bytes = new Uint8Array(Math.min(PART_BYTES, size - offset));
      let read = 0;
      while (read < bytes.length) {
        const { bytesRead } = await file.read(bytes, read, bytes.length - read, offset + read);
        if (!bytesRead) throw new Error("Unexpected end of file");
        read += bytesRead;
      }
      return new Response(bytes, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "private, no-store",
          "X-Parts": String(parts),
        },
      });
    } finally {
      await file.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return json(404, { error: "Not found" });
    return json(500, { error: "Could not read manager data" });
  }
}
