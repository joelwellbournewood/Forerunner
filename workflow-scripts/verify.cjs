const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const [,, repo, commit, pubfile] = process.argv;
const raw = execFileSync('git', ['-C', repo, 'cat-file', 'commit', commit]);
const text = raw.toString('binary');
const lines = text.split('\n');
let out = [], sig = [], inSig = false, headerDone = false;
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (!headerDone) {
    if (l === '') { headerDone = true; out.push(l); continue; }
    if (l.startsWith('gpgsig ')) { inSig = true; sig.push(l.slice(7)); continue; }
    if (inSig && l.startsWith(' ')) { sig.push(l.slice(1)); continue; }
    inSig = false;
  }
  out.push(l);
}
const payload = Buffer.from(out.join('\n'), 'binary');
const b64 = sig.filter(s => !s.startsWith('-----')).join('');
const blob = Buffer.from(b64, 'base64');
let o = 0;
const readStr = (b) => { const n = b.readUInt32BE(o); o += 4; const s = b.subarray(o, o + n); o += n; return s; };
if (blob.subarray(0, 6).toString() !== 'SSHSIG') throw new Error('bad magic');
o = 6; const ver = blob.readUInt32BE(o); o += 4;
const pk = readStr(blob); const ns = readStr(blob); const res = readStr(blob); const halg = readStr(blob); const sigblob = readStr(blob);
const h = crypto.createHash(halg.toString()).update(payload).digest();
const str = (b) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
const signed = Buffer.concat([Buffer.from('SSHSIG'), str(ns), str(res), str(halg), str(h)]);
o = 0; const sigType = readStr(sigblob).toString(); const sigRaw = readStr(sigblob);
o = 0; const pkType = readStr(pk).toString(); const pkRaw = readStr(pk);
const matchesKey = crypto.createHash('sha256').update(pk).digest('base64');
const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pkRaw]), format: 'der', type: 'spki' });
const ok = crypto.verify(null, signed, key, sigRaw);
console.log(commit, 'ns=' + ns, 'type=' + sigType, 'key sha256:', matchesKey, 'signature valid:', ok);
