// Finds brotli-compressed assets embedded in the Tauri binary (tauri "compression" feature) by
// trying to decompress at every offset of a byte range, and writes each stream that decompresses
// to at least MIN bytes into OUT_DIR. Usage: node find-ui-assets.cjs <binary> <fileOffsetHex> <sizeHex> <outDir>
const fs = require("node:fs");
const zlib = require("node:zlib");
const path = require("node:path");
const [bin, offHex, sizeHex, outDir] = process.argv.slice(2);
const buf = fs.readFileSync(bin);
const start = parseInt(offHex, 16);
const end = start + parseInt(sizeHex, 16);
const MIN = 2048;
fs.mkdirSync(outDir, { recursive: true });
let found = 0;
const t0 = Date.now();
for (let off = start; off < end; off++) {
  let out;
  try {
    // A stream followed by other bytes: Node stops at the end of the brotli stream.
    out = zlib.brotliDecompressSync(buf.subarray(off, end), {
      finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH,
      maxOutputLength: 64 * 1024 * 1024,
    });
  } catch {
    continue;
  }
  if (out.length < MIN) continue;
  // Keep only text-looking output (JS, CSS, HTML, JSON, SVG).
  const head = out.subarray(0, 512).toString("latin1");
  let printable = 0;
  for (let i = 0; i < head.length; i++) {
    const c = head.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127)) printable++;
  }
  if (printable / head.length < 0.95) continue;
  // Random bytes can read as a stored (uncompressed) meta-block that copies the binary's own
  // bytes: keep only output that looks like a web asset and is not a verbatim copy.
  const text = out.toString("latin1");
  if (!/<!doctype html|<html|function|=>|@media|\{\s*"/i.test(text.slice(0, 4096))) continue;
  if (buf.indexOf(out.subarray(0, 64)) !== -1) continue;
  const name = path.join(outDir, `asset-${off.toString(16)}.txt`);
  fs.writeFileSync(name, out);
  found++;
  console.log(`offset 0x${off.toString(16)} -> ${out.length} bytes: ${JSON.stringify(head.slice(0, 80))}`);
}
console.log(`done: ${found} text assets, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
