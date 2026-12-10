// Preload: reports every read of the real clock (new Date() with no arguments, Date.now()),
// with the caller's file:line, to stderr. Used to check the "never read the real clock" rule.
const RealDate = Date;
function where() {
  const lines = new Error().stack.split('\n').slice(3, 6).map((l) => l.trim());
  return lines.find((l) => /kite\//.test(l)) || lines[0];
}
class SpyDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) process.stderr.write('CLOCK READ new Date() at ' + where() + '\n');
    super(...args);
  }
  static now() {
    const w = where();
    if (/kite\//.test(w)) process.stderr.write('CLOCK READ Date.now() at ' + w + '\n');
    return RealDate.now();
  }
}
globalThis.Date = SpyDate;
