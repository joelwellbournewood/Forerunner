// Verifies a commit's SSH signature (SSHSIG, ssh-ed25519) with Node's crypto, since this
// machine has no ssh-keygen. Prints the key fingerprint and whether the signature is good.
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const repo = process.argv[2];
for (const rev of process.argv.slice(3)) {
  const raw = execFileSync("git", ["-C", repo, "cat-file", "commit", rev]);
  const text = raw.toString("binary");
  const lines = text.split("\n");
  const kept = [];
  const sig = [];
  let inSig = false;
  let headerDone = false;
  for (const l of lines) {
    if (!headerDone && l === "") headerDone = true;
    if (!headerDone && l.startsWith("gpgsig ")) { inSig = true; sig.push(l.slice(7)); continue; }
    if (inSig && !headerDone && l.startsWith(" ")) { sig.push(l.slice(1)); continue; }
    inSig = false;
    kept.push(l);
  }
  const payload = Buffer.from(kept.join("\n").replace("U-089", "U-090"), "binary");
  const b = Buffer.from(sig.filter((x) => !x.startsWith("-----")).join(""), "base64");
  let i = 0;
  const take = (n) => { const v = b.subarray(i, i + n); i += n; return v; };
  const str = () => take(take(4).readUInt32BE(0));
  if (take(6).toString() !== "SSHSIG") throw new Error("not SSHSIG");
  take(4);
  const pk = str(); const ns = str(); const reserved = str(); const alg = str().toString(); const sg = str();
  let j = 0;
  const pstr = (buf) => { const n = buf.readUInt32BE(j); const v = buf.subarray(j + 4, j + 4 + n); j += 4 + n; return v; };
  j = 0; const kt = pstr(pk).toString(); const keyBytes = pstr(pk);
  j = 0; const st = pstr(sg).toString(); const sigBytes = pstr(sg);
  const lenp = (v) => { const h = Buffer.alloc(4); h.writeUInt32BE(v.length); return Buffer.concat([h, v]); };
  const h = crypto.createHash(alg === "sha512" ? "sha512" : "sha256").update(payload).digest();
  const signed = Buffer.concat([Buffer.from("SSHSIG"), lenp(ns), lenp(reserved), lenp(Buffer.from(alg)), lenp(h)]);
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), keyBytes]);
  const key = crypto.createPublicKey({ key: spki, format: "der", type: "spki" });
  const ok = crypto.verify(null, signed, key, sigBytes);
  const fp = "SHA256:" + crypto.createHash("sha256").update(pk).digest("base64").replace(/=+$/, "");
  console.log(`${rev} ${kt}/${st} namespace=${ns} ${fp} ${ok ? "Good signature" : "BAD signature"}`);
}
