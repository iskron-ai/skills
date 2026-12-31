#!/usr/bin/env node
// Дверь к модели вне ячейки: настоящий ключ знает только этот процесс, в ячейке лежит заглушка
// (граф @nks/nks-dev, узел #7616: учётная запись — вне каталогов, читаемых моделью).
// Первая строка stdin — {key, stub, upstream}; ответ — строка {port}. Закрытый stdin кончает процесс.
import { createServer, request as plain } from "node:http";
import { request as secure } from "node:https";
import { createInterface } from "node:readline";

const lines = createInterface({ input: process.stdin });
lines.on("close", () => process.exit(0));
lines.once("line", (line) => {
  const { key, stub, upstream } = JSON.parse(line);
  const base = new URL(upstream);
  const send = base.protocol === "http:" ? plain : secure;
  const server = createServer((req, res) => {
    const headers = { ...req.headers, host: base.host };
    let known = false;
    if (headers["x-api-key"] === stub) (headers["x-api-key"] = key), (known = true);
    if (headers.authorization === `Bearer ${stub}`) (headers.authorization = `Bearer ${key}`), (known = true);
    if (!known) return void res.writeHead(401).end();
    // Путь ячейки начинается с пути upstream: адрес провайдера в ней отличается только хозяином.
    const up = send({ protocol: base.protocol, hostname: base.hostname, port: base.port || undefined, method: req.method, path: req.url, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
      r.on("error", () => res.destroy());
    });
    up.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
    res.on("close", () => up.destroy());
    req.pipe(up);
  });
  server.listen(0, "127.0.0.1", () => process.stdout.write(JSON.stringify({ port: server.address().port }) + "\n"));
});
