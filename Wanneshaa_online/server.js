const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 4173);
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
  catch { res.writeHead(400); return res.end("Bad request"); }

  if (pathname === "/") pathname = "/index.html";
  const filePath = path.resolve(ROOT, "." + pathname);
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, "index.html")) {
    res.writeHead(403); return res.end("Forbidden");
  }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(err.code === "ENOENT" ? 404 : 500); return res.end("Not found"); }
    const headers = {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
      "Accept-Ranges": "bytes"
    };
    // طلبات Range لازمة حتى المتصفح يعيد تشغيل الأصوات من البداية.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      if (start > end || start >= data.length) {
        res.writeHead(416, { "Content-Range": `bytes */${data.length}` });
        return res.end();
      }
      headers["Content-Range"] = `bytes ${start}-${end}/${data.length}`;
      res.writeHead(206, headers);
      return res.end(data.subarray(start, end + 1));
    }
    res.writeHead(200, headers);
    res.end(data);
  });
});

server.on("error", (err) => {
  console.error("تعذر تشغيل خادم اللعبة:", err.message);
  console.error("إذا كان المنفذ مستخدماً، أغلق نافذة اللعبة القديمة ثم أعد المحاولة.");
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log("وَنّسهااا تعمل الآن على:", url);
  console.log("اترك هذه النافذة مفتوحة أثناء اللعب.");
  const candidates = [
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google/Chrome/Application/chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Google/Chrome/Application/chrome.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe")
  ].filter(Boolean);
  const chrome = candidates.find(p => fs.existsSync(p));
  if (chrome) {
    const child = spawn(chrome, [url], { detached: true, stdio: "ignore" });
    child.on("error", () => console.log("افتح الرابط يدوياً في Chrome:", url));
    child.unref();
  } else if (process.platform === "win32") {
    const child = spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
    child.on("error", () => console.log("افتح الرابط يدوياً في Chrome:", url));
    child.unref();
  } else {
    console.log("افتح هذا الرابط في المتصفح:", url);
  }
});
