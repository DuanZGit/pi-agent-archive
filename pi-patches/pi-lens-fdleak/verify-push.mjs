#!/usr/bin/env node
/**
 * 受控验证 pi-web completion push 补丁（`d is not a function`）。
 *
 * 直接加载 .next/server/chunks/2243.js 里的 webpack 模块 92243，用桩件顶替
 * fs / path / web-push / 存储目录，然后真实走一遍 notifySessionComplete。
 *
 * 触发条件：某个订阅端点返回 404/410 → 代码要剔除它并落盘（g=true）。
 * 未打补丁时这里会调用 notifySessionComplete 的第三个参数（一个字符串），
 * 抛出 "d is not a function"；打上补丁后应正常剔除并写盘。
 *
 * 用法：node verify-push.mjs <chunk.js>
 *   退出码 0 = 补丁行为正确；1 = 仍然抛 "d is not a function"
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const require = createRequire(import.meta.url);
const chunkPath = process.argv[2];
if (!chunkPath) {
  console.error("usage: node verify-push.mjs <chunk.js>");
  process.exit(2);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pushverify-"));
fs.writeFileSync(
  path.join(dir, "web-push.json"),
  JSON.stringify({
    vapidKeys: { publicKey: "PUB", privateKey: "PRIV" },
    subscriptions: [
      { endpoint: "https://push.example/410", keys: {}, locale: "en" },
      { endpoint: "https://push.example/ok", keys: {}, locale: "en" },
    ],
  }),
);

const webpushStub = {
  generateVAPIDKeys: () => ({ publicKey: "PUB", privateKey: "PRIV" }),
  async sendNotification(sub) {
    if (sub.endpoint.includes("410")) {
      const e = new Error("Gone");
      e.statusCode = 410;
      throw e;
    }
    return { statusCode: 201 };
  },
};

const stubs = {
  29021: fs,
  33873: path,
  8102: { $e: (file, data) => fs.writeFileSync(file, data) },
  15353: { gw: () => undefined },
  40402: { $M: () => dir },
  51181: { __esModule: true, default: webpushStub },
};

const chunk = require(path.resolve(chunkPath));
const mods = chunk.modules;
const cache = new Map();
let handlerPromise = null;

const req = (id) => {
  if (stubs[id]) return stubs[id];
  if (cache.has(id)) return cache.get(id);
  const m = { exports: {} };
  cache.set(id, m.exports);
  const fn = mods[id];
  if (!fn) throw new Error("missing webpack module " + id);
  fn(m, m.exports, req);
  return m.exports;
};
req.d = (exports, def) => {
  for (const k of Object.keys(def)) {
    Object.defineProperty(exports, k, { enumerable: true, get: def[k] });
  }
};
req.r = () => {};
req.n = (mod) => {
  const getter = mod && mod.__esModule ? () => mod.default : () => mod;
  req.d(getter, { a: getter });
  return getter;
};
req.a = (_module, handler) => {
  handlerPromise = handler(
    (arr) => arr,
    (err) => {
      if (err) throw err;
    },
  );
};

delete globalThis.__piWebPushNotifier;
delete globalThis.__piWebPushPersist;

const m = { exports: {} };
mods[92243](m, m.exports, req);
await handlerPromise;

let threw = null;
try {
  await m.exports.lB("session-under-test", "任务完成", "/home/duanz/projects/somewhere");
} catch (err) {
  threw = err;
}

const saved = JSON.parse(fs.readFileSync(path.join(dir, "web-push.json"), "utf8"));
const result = {
  chunk: path.basename(chunkPath),
  threw: threw ? String(threw.message) : null,
  subscriptionsAfter: saved.subscriptions.map((s) => s.endpoint),
  expiredPruned: !saved.subscriptions.some((s) => s.endpoint.includes("410")),
  hasPersistHook: typeof globalThis.__piWebPushPersist === "function",
};
console.log(JSON.stringify(result, null, 2));

fs.rmSync(dir, { recursive: true, force: true });

if (threw && /is not a function/.test(String(threw.message))) {
  console.log("FAIL: 仍然抛 'd is not a function'（补丁未生效）");
  process.exit(1);
}
if (!result.expiredPruned) {
  console.log("FAIL: 过期订阅没有被剔除，落盘也没发生");
  process.exit(1);
}
console.log("PASS: 过期订阅被剔除并落盘，没有 'd is not a function'");
process.exit(0);
