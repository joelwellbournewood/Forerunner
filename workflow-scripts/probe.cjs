const net = require("node:net");
const ports = process.argv.slice(2).map(Number);
(async () => {
  for (const p of ports) {
    const free = await new Promise((res) => {
      const s = net.createServer();
      s.once("error", () => res(false));
      s.listen(p, "127.0.0.1", () => s.close(() => res(true)));
    });
    const conn = await new Promise((res) => {
      const c = net.connect(p, "127.0.0.1");
      c.once("connect", () => { c.destroy(); res(true); });
      c.once("error", () => res(false));
    });
    console.log(p, free ? "free(bind ok)" : "IN USE(bind fails)", conn ? "something listening" : "nothing listening");
  }
})();
