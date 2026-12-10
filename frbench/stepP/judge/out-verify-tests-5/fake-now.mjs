// Preload: argument-less new Date() returns process.env.FAKE_NOW instead of the real clock.
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...args) { if (args.length === 0) super(process.env.FAKE_NOW); else super(...args); }
  static now() { return new RealDate(process.env.FAKE_NOW).getTime(); }
}
globalThis.Date = FakeDate;
