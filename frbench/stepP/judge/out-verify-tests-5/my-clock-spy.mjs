// My own preload: log every argument-less new Date() and Date.now() with a full stack.
const RealDate = Date;
let n = 0;
class SpyDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) {
      n++;
      process.stderr.write('MYSPY new Date() #' + n + '\n' + new RealDate.prototype.constructor().toString.call ? '' : '');
      process.stderr.write(new Error('MYSPY stack').stack.split('\n').slice(1, 6).join('\n') + '\n');
    }
    super(...args);
  }
  static now() {
    process.stderr.write('MYSPY Date.now()\n' + new Error().stack.split('\n').slice(1, 5).join('\n') + '\n');
    return RealDate.now();
  }
}
globalThis.Date = SpyDate;
