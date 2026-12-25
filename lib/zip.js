// A folder as a .zip file, with Node's own modules only. For small folders:
// everything is held in memory. Used for the Chrome extension download.
import fs from 'node:fs/promises';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** entries: [{ name (with /), data (Buffer) }] → Buffer. Every file is dated 1 January 2026. */
export function zip(entries) {
  const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const files = [];
  const index = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data);
    // The fields both headers share: version, UTF-8 names, deflate, time, date, checksum, sizes, name length, extra.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(nameBuf.length, 22);
    files.push(Buffer.from('PK\x03\x04', 'latin1'), common, nameBuf, packed);
    const tail = Buffer.alloc(14); // comment length, disk, attributes
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, nameBuf);
    offset += 4 + common.length + nameBuf.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, directory, end]);
}

/** Zips every file under `dir`, inside one folder called `root`. */
export async function zipFolder(dir, root) {
  const found = await fs.readdir(dir, { recursive: true, withFileTypes: true });
  const paths = found.filter((f) => f.isFile()).map((f) => path.join(f.parentPath ?? f.path, f.name)).sort();
  const entries = [];
  for (const p of paths) entries.push({ name: `${root}/${path.relative(dir, p).split(path.sep).join('/')}`, data: await fs.readFile(p) });
  return zip(entries);
}
