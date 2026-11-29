// Storage engine (spec §25, §26, §83): content-addressed object store with
// SHA-256 deduplication, per-snapshot site directories, ZIP / TAR.GZ packaging.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { config } from './config.js';
import { safeJoin } from './security.js';

export function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

export class Storage {
  constructor(base = config.storagePath) {
    this.base = base;
    fs.mkdirSync(base, { recursive: true });
  }
  objectPath(hash) { return path.join(this.base, 'objects', 'sha256', hash.slice(0, 2), hash); }

  /** Store bytes content-addressed; returns { hash, deduplicated }. */
  putObject(buf) {
    const hash = sha256(buf);
    const p = this.objectPath(hash);
    if (fs.existsSync(p)) return { hash, deduplicated: true };
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = p + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, p);
    return { hash, deduplicated: false };
  }
  getObject(hash) {
    const p = this.objectPath(hash);
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  }
  objectExists(hash) { return fs.existsSync(this.objectPath(hash)); }

  snapshotSiteDir(projectId, snapshotId) {
    return safeJoin(this.base, 'projects', projectId, 'snapshots', snapshotId, 'site');
  }
  snapshotMetaDir(projectId, snapshotId) {
    return safeJoin(this.base, 'projects', projectId, 'snapshots', snapshotId, 'metadata');
  }
  writeSiteFile(projectId, snapshotId, relPath, buf) {
    const dir = this.snapshotSiteDir(projectId, snapshotId);
    const dest = safeJoin(dir, relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    return dest;
  }
  readSiteFile(projectId, snapshotId, relPath) {
    const dest = safeJoin(this.snapshotSiteDir(projectId, snapshotId), relPath);
    return fs.existsSync(dest) ? fs.readFileSync(dest) : null;
  }
  listSiteFiles(projectId, snapshotId) {
    const dir = this.snapshotSiteDir(projectId, snapshotId);
    const out = [];
    const walk = (d, prefix) => {
      if (!fs.existsSync(d)) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const rel = prefix ? prefix + '/' + e.name : e.name;
        if (e.isDirectory()) walk(path.join(d, e.name), rel);
        else out.push(rel);
      }
    };
    walk(dir, '');
    return out.sort();
  }
  deleteSnapshot(projectId, snapshotId) {
    const dir = safeJoin(this.base, 'projects', projectId, 'snapshots', snapshotId);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  /** Total bytes used under the storage root (spec §28 dashboard). */
  usageBytes() {
    let total = 0;
    const walk = d => {
      if (!fs.existsSync(d)) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(d, e.name));
        else total += fs.statSync(path.join(d, e.name)).size;
      }
    };
    walk(this.base);
    return total;
  }
}

// ---------- ZIP writer (store method, CRC-32) — spec §83 ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function createZip(files) {
  // files: [{ name, data: Buffer }]
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(0, 8);      // store
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, f.data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(f.data.length, 20);
    cen.writeUInt32LE(f.data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cen, name]));
    offset += 30 + name.length + f.data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

// ---------- TAR.GZ writer — spec §83 ----------
export function createTarGz(files) {
  const blocks = [];
  for (const f of files) {
    const header = Buffer.alloc(512, 0);
    header.write(f.name.slice(0, 100), 0, 100, 'utf8');
    header.write('0000644\0', 100, 8);
    header.write('0000000\0', 108, 8);
    header.write('0000000\0', 116, 8);
    header.write(f.data.length.toString(8).padStart(11, '0') + '\0', 124, 12);
    header.write('00000000000\0', 136, 12);
    header.write('0', 156, 1);
    header.write('ustar\0', 257, 6);
    header.write('00', 263, 2);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : header[i];
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    blocks.push(header, f.data);
    const pad = (512 - (f.data.length % 512)) % 512;
    if (pad) blocks.push(Buffer.alloc(pad));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}
