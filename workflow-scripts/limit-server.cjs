// A stand-in for GitHub at its secondary rate limit (fixup-live-early B1 walk): every request is
// answered 403 with Retry-After and GitHub's words, as api.github.com answers when the
// secondary limit is hit. Usage: node limit-server.cjs <port> <pidfile> <logfile>
const http = require("node:http");
const fs = require("node:fs");
const [port, pidFile, logFile] = process.argv.slice(2);
fs.writeFileSync(pidFile, String(process.pid));
http
  .createServer((req, res) => {
    fs.appendFileSync(
      logFile,
      `${JSON.stringify({ at: new Date().toISOString(), method: req.method, url: req.url.split("?")[0] })}\n`,
    );
    res.writeHead(403, { "content-type": "application/json", "retry-after": "600" });
    res.end(
      JSON.stringify({
        message:
          "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
        documentation_url:
          "https://docs.github.com/rest/overview/rate-limits-for-the-rest-api#about-secondary-rate-limits",
      }),
    );
  })
  .listen(Number(port), "127.0.0.1");
