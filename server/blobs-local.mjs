// Local filesystem-backed replacement for @netlify/blobs.
//
// Reproduces exactly the slice of the API used by the tss-camp functions:
//   getStore(name) | getStore({ name, consistency })
//   store.get(key, { type: "json" | "text" | "arrayBuffer" })  → value | null
//   store.getWithMetadata(key, { type })                       → { data, metadata, etag } | null
//   store.set(key, value, { metadata })                        // value: string | ArrayBuffer | Buffer | Uint8Array
//   store.setJSON(key, value)
//   store.list({ prefix })                                     → { blobs: [{ key }] }
//   store.delete(key)
//
// Data lives under TSS_DATA_DIR (default <project>/data):
//   data/<store>/<key>          — blob contents
//   data/<store>/<key>.__meta   — JSON with metadata (only if set)
// Keys may contain "/" (for example analytics: events/2026-06-03/...),
// so each key is spread across nested folders.

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DATA_DIR =
  process.env.TSS_DATA_DIR || path.join(__dirname, "..", "data");

const META_SUFFIX = ".__meta";

function storeDir(name) {
  return path.join(DATA_DIR, encodeURIComponent(name));
}

// Path to the blob file. The key may contain "/"; we encode its segments
// so special characters don't break the filesystem, while preserving the directory structure.
function blobPath(name, key) {
  const safe = String(key)
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join(path.sep);
  return path.join(storeDir(name), safe);
}

// Reverse conversion of a blob path back to a key (for list).
function pathToKey(name, fullPath) {
  const rel = path.relative(storeDir(name), fullPath);
  return rel
    .split(path.sep)
    .map((seg) => decodeURIComponent(seg))
    .join("/");
}

async function ensureDir(file) {
  await fs.mkdir(path.dirname(file), { recursive: true });
}

async function readFileOrNull(file) {
  try {
    return await fs.readFile(file);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

async function* walk(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return;
    throw err;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      yield* walk(full);
    } else {
      yield full;
    }
  }
}

function decode(buf, type) {
  if (buf === null) return null;
  if (type === "arrayBuffer") {
    // Return an actual ArrayBuffer (as @netlify/blobs does).
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  if (type === "json") {
    const text = buf.toString("utf8");
    if (!text) return null;
    return JSON.parse(text);
  }
  // type === "text" or not set
  return buf.toString("utf8");
}

// Cheap etag (not cryptographically strong) — the functions don't need it, but the API returns it.
function etagOf(buf) {
  let h = 0;
  for (let i = 0; i < buf.length; i++) h = (h * 31 + buf[i]) | 0;
  return '"' + (h >>> 0).toString(16) + "-" + buf.length + '"';
}

class LocalStore {
  constructor(name) {
    this.name = name;
  }

  async get(key, opts = {}) {
    const buf = await readFileOrNull(blobPath(this.name, key));
    return decode(buf, opts.type);
  }

  async getWithMetadata(key, opts = {}) {
    const file = blobPath(this.name, key);
    const buf = await readFileOrNull(file);
    if (buf === null) return null;
    const metaBuf = await readFileOrNull(file + META_SUFFIX);
    let metadata = {};
    if (metaBuf) {
      try {
        metadata = JSON.parse(metaBuf.toString("utf8"));
      } catch {
        metadata = {};
      }
    }
    return { data: decode(buf, opts.type), metadata, etag: etagOf(buf) };
  }

  async set(key, value, opts = {}) {
    const file = blobPath(this.name, key);
    await ensureDir(file);
    let buf;
    if (typeof value === "string") buf = Buffer.from(value, "utf8");
    else if (Buffer.isBuffer(value)) buf = value;
    else if (value instanceof ArrayBuffer) buf = Buffer.from(value);
    else if (ArrayBuffer.isView(value)) buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    else buf = Buffer.from(String(value), "utf8");

    await fs.writeFile(file, buf);
    if (opts.metadata && Object.keys(opts.metadata).length) {
      await fs.writeFile(file + META_SUFFIX, JSON.stringify(opts.metadata), "utf8");
    }
  }

  async setJSON(key, value) {
    await this.set(key, JSON.stringify(value));
  }

  async delete(key) {
    const file = blobPath(this.name, key);
    await fs.rm(file, { force: true });
    await fs.rm(file + META_SUFFIX, { force: true });
  }

  async list(opts = {}) {
    const prefix = opts.prefix || "";
    const blobs = [];
    for await (const full of walk(storeDir(this.name))) {
      if (full.endsWith(META_SUFFIX)) continue;
      const key = pathToKey(this.name, full);
      if (prefix && !key.startsWith(prefix)) continue;
      blobs.push({ key });
    }
    return { blobs, directories: [] };
  }
}

export function getStore(nameOrOpts) {
  const name =
    typeof nameOrOpts === "string" ? nameOrOpts : nameOrOpts && nameOrOpts.name;
  if (!name) throw new Error("getStore: store name is required");
  return new LocalStore(name);
}

// connectLazy / connect — in case the code calls them (not needed in tss-camp,
// but kept for compatibility).
export const connectLazy = getStore;
export function connect() {
  throw new Error("connect() not supported in local blobs shim");
}

export default { getStore, connectLazy, connect };
