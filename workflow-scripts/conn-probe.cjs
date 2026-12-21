const src = require("fs").readFileSync("/tmp/frbench/step4/drive/g-13-stops.cjs", "utf8");
const fs = require("fs");
const body = src.slice(src.indexOf("function connsByProc"), src.indexOf("const ENDED"));
const connsByProc = new Function("fs", body + "; return connsByProc;")(fs);
console.log(JSON.stringify(connsByProc(44465)));
