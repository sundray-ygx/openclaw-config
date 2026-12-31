#!/usr/bin/env node

// Deliverable-upload zip helper. Node has no built-in zip writer, so this emits
// the ZIP format directly via node:zlib (deflate) plus hand-built local/central
// headers. Every entry gets the UTF-8 filename flag (bit 11) so Chinese names do
// not mangle on Mac/Linux extraction — no PowerShell/Python/system codepage.

import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";

const UTF8_FLAG = 0x0800;
const METHOD_DEFLATE = 8;

let crcTable;
export function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(d) {
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  };
}

// Pack every file under srcDir (relative structure preserved) into outZip.
// outZip itself is never included even when it lives inside srcDir.
export async function packDir(srcDir, outZip) {
  const srcRoot = resolve(srcDir);
  const outAbs = resolve(outZip);
  const srcStat = statSync(srcRoot);
  if (!srcStat.isDirectory()) throw new Error(`source is not a directory: ${srcRoot}`);

  const entries = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (resolve(full) === outAbs) continue;
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) entries.push({ full, rel: relative(srcRoot, full).split(sep).join("/"), mtime: st.mtime });
    }
  };
  walk(srcRoot);
  entries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  mkdirSync(dirname(outAbs), { recursive: true });
  if (existsSync(outAbs)) rmSync(outAbs, { force: true });

  const ws = createWriteStream(outAbs);
  const write = (chunk) => new Promise((ok, fail) => ws.write(chunk, (err) => (err ? fail(err) : ok())));
  const central = [];
  let offset = 0;
  let cdBytes = 0;
  let bytes = 0;

  try {
    for (const entry of entries) {
      const content = readFileSync(entry.full);
      const raw = deflateRawSync(content);
      const crc = crc32(content);
      const { time, date } = dosDateTime(entry.mtime);
      const nameBuf = Buffer.from(entry.rel, "utf8");

      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0); // local file header signature
      lfh.writeUInt16LE(20, 4); // version needed
      lfh.writeUInt16LE(UTF8_FLAG, 6);
      lfh.writeUInt16LE(METHOD_DEFLATE, 8);
      lfh.writeUInt16LE(time, 10);
      lfh.writeUInt16LE(date, 12);
      lfh.writeUInt32LE(crc, 14);
      lfh.writeUInt32LE(raw.length, 18);
      lfh.writeUInt32LE(content.length, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      lfh.writeUInt16LE(0, 28); // extra field length
      await write(lfh);
      await write(nameBuf);
      await write(raw);

      central.push({ nameBuf, crc, comp: raw.length, uncomp: content.length, time, date, offset });
      offset += 30 + nameBuf.length + raw.length;
      bytes += content.length;
    }

    const cdStart = offset;
    for (const c of central) {
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0); // central directory signature
      cd.writeUInt16LE(0x0014, 4); // version made by
      cd.writeUInt16LE(20, 6); // version needed
      cd.writeUInt16LE(UTF8_FLAG, 8);
      cd.writeUInt16LE(METHOD_DEFLATE, 10);
      cd.writeUInt16LE(c.time, 12);
      cd.writeUInt16LE(c.date, 14);
      cd.writeUInt32LE(c.crc, 16);
      cd.writeUInt32LE(c.comp, 20);
      cd.writeUInt32LE(c.uncomp, 24);
      cd.writeUInt16LE(c.nameBuf.length, 28);
      cd.writeUInt16LE(0, 30); // extra field length
      cd.writeUInt16LE(0, 32); // file comment length
      cd.writeUInt16LE(0, 34); // disk number start
      cd.writeUInt16LE(0, 36); // internal file attributes
      cd.writeUInt32LE(0, 38); // external file attributes
      cd.writeUInt32LE(c.offset, 42);
      await write(cd);
      await write(c.nameBuf);
      cdBytes += 46 + c.nameBuf.length;
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // end of central directory signature
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // disk with central directory
    eocd.writeUInt16LE(central.length, 8);
    eocd.writeUInt16LE(central.length, 10);
    eocd.writeUInt32LE(cdBytes, 12);
    eocd.writeUInt32LE(cdStart, 16);
    eocd.writeUInt16LE(0, 20); // comment length
    await write(eocd);
  } catch (err) {
    ws.destroy();
    rmSync(outAbs, { force: true });
    throw err;
  }

  await new Promise((ok, fail) => ws.end((err) => (err ? fail(err) : ok())));
  return { count: entries.length, bytes, zip: outAbs };
}

// Read a zip's central directory and return entry names for verification.
export function listZip(zipPath) {
  const buf = readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`not a zip (end of central directory not found): ${zipPath}`);

  const count = buf.readUInt16LE(eocd + 10);
  const cdStart = buf.readUInt32LE(eocd + 16);
  const names = [];
  let p = cdStart;
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error(`corrupt central directory at offset ${p}`);
    }
    const flags = buf.readUInt16LE(p + 8);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const nameStart = p + 46;
    names.push({
      name: buf.toString("utf8", nameStart, nameStart + nameLen),
      utf8: (flags & UTF8_FLAG) !== 0,
    });
    p = nameStart + nameLen + extraLen + commentLen;
  }
  return names;
}

async function main(argv) {
  if (argv[0] === "--list") {
    if (argv.length !== 2) throw new Error('usage: zip-dir.mjs --list <zip>');
    for (const entry of listZip(argv[1])) {
      console.log(entry.utf8 ? entry.name : `${entry.name}\t[no-utf8-flag]`);
    }
    return;
  }
  if (argv.length !== 2) throw new Error('usage: zip-dir.mjs <sourceDir> <outZip>');
  const result = await packDir(argv[0], argv[1]);
  console.log(`zip created: ${result.zip} (${result.count} files, ${result.bytes} bytes unpacked)`);
}

const invokedAsMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedAsMain) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`zip-dir: ${err.message}`);
    process.exit(1);
  });
}
