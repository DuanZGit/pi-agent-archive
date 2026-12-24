# pi-lens / pidusage 的 `/proc/<pid>/stat` 文件描述符泄漏补丁

## 故障
pi-web 的 `next-server` 主线程会长期持有指向**已死进程**的 `/proc/<pid>/stat` 文件句柄。
2026-12-09 那次卡死时该进程累计 1162 个 fd，其中约 1095 个是这类死 PID 的 stat 句柄，
打开时间跨 2026-12-08 00:43 至 2026-12-09 10:08，主线程 100% CPU、所有 HTTP 请求 6 秒无响应。

## 根因
`pidusage` 的 Linux 后端 `readProcFile`：

1. `open()` 成功打开 `/proc/<pid>/stat`；
2. 目标进程在读取前退出，`readUntilEnd` 回调收到错误；
3. 错误分支直接 `return done(err)`，此时 **尚未** 执行 `history.set(pid, stat, maxage, close)`；
4. 这个 fd 既没进 history（不会被 60 秒过期关闭），也没有显式 `fs.close` —— 成为无主常驻句柄。

pi-lens 4.5.3 把 `pidusage` 打包进了自己的 dist，所以只改顶层
`node_modules/pidusage` 对 pi-lens 无效，必须同时改 bundle。

## 改动
三个文件，各一处：

- `pi-lens/dist/index.js`
- `pi-lens/dist/chunk-ORZ3NNEW.js`
- `pidusage/lib/procfile.js`

在 `readProcFile` 开头记录 `fdIsFresh`（本次是否新开 fd），错误分支只在
`fdIsFresh` 为真时关闭。**不能无条件关闭**：`history.get()` 可能返回带 `fd` 的复用缓存项，
关掉会让 history 里留下已关闭句柄，后续复用触发 `EBADF`。

```js
const fdIsFresh = hst.fd === void 0;
...
if (err2) {
  if (fdIsFresh) {
    try { fsN.close(fd, noopN) } catch (e) {}
  }
  return done(err2);
}
```

## 验证
- `node --check` 三个文件语法通过。
- 隔离复现（桩 fs.read 返回 EIO，对比新旧代码）：旧代码泄漏 1 个 `/proc/<pid>/stat` fd，新代码 0 个。
- 复用路径（正常调用 → 人为注入 read 错误 → 再正常调用）：三次调用都成功，`err3:null`、`cpu3:100`，
  证明错误分支没有误关缓存 fd。
- 生产验证（d_restart 后，PID 387423，连续采样约 5 分钟）：
  `/proc/*/stat` fd 峰值 2–7 个，最长存活 60 秒（即 history 正常过期窗口）后归零，
  总 fd 稳定在 38；重启前该数字是 40+ 且在 37–44 之间持续累积。

## 备份
同目录同名 `.bak-fdleak-20261209-150311`。本次 diff 见同目录 `*.diff`。

## 风险
补丁在 `node_modules` 内，`pi update npm:pi-lens` 或重装会覆盖，需按 README 重打。
---

# 第二处补丁：pi-web completion push `d is not a function`

## 症状
journal 里反复出现：
```
[pi-web] failed to send completion push: d is not a function
```

## 根因
`.next/server/chunks/2243.js` 的 webpack 模块 92243（web-push notifier）。
外层工厂里有个局部 `d=()=>{a.saveState(c)}`（落盘函数），而
`async notifySessionComplete(b,e,d)` 的**第三个形参也叫 `d`**，是调用方传进来的
工作目录字符串。函数体末尾的 `g&&d()` 按作用域解析到这个形参，于是变成「调用字符串」
→ `d is not a function`。

触发条件：只有当某个订阅端点返回 404/410（代码要剔除它并落盘，`g=true`）时才会走到。
`web-push.json` 里现有 2 个订阅，所以这条路径是活的。

## 改动
`d=()=>{a.saveState(c)}` 后加挂 `globalThis.__piWebPushPersist=d`，
调用点改成 `g&&globalThis.__piWebPushPersist()`。

## 验证
`node verify-push.mjs <chunk.js>` 用桩件加载该 webpack 模块，造一个返回 410 的
订阅端点，真实走一遍 `notifySessionComplete`：

| chunk | 结果 |
|---|---|
| `2243.js.bak-pushfix-20261209`（原始） | `threw: "d is not a function"`，过期订阅没被剔除 → exit 1 |
| `2243.js`（补丁） | `threw: null`，410 端点被剔除并落盘 → exit 0 |

## 备份
`2243.js.bak-pushfix-20261209`

---

# 第三处补丁：旧会话截图 mediaFile 回退（tool-result-image / user-image 路由）

## 症状
2026-12-20 起旧会话里的图片被抽到 session-media，JSONL 只留 `data: ""` + `mediaFile`。
pi-web 0.24.1 重写路由（`lib/history-image-response.ts`）后只认 `source.data`，
旧会话里 2686 处 `mediaFile` 截图请求返回 `413 Invalid or oversized image data`。

## 改动
在 `decodeBoundedBase64` 之前，若 `data` 为空且 block 带 `mediaFile`，从磁盘读文件转 base64。
补丁同时打在 `.next/server/app/api/sessions/[id]/entries/[entryId]/` 下的
`tool-result-image/route.js` 和 `user-image/route.js` 两份：
两条路由编译出同一 module id 的压缩模块，Next 的模块注册表会先加载到其中一份，
只打一份可能不生效。

## 验证
- 重启后请求旧会话截图 `tool-result-image?blockIndex=1` → 200 image/jpeg 17872 字节（旧目录 mediaFile）。
- blob 格式 mediaFile（`session-media/blobs/sha256/...`）→ 200 image/png 190333 字节。
- `node --check` 两份 route.js 通过；`reapply.mjs --check` 两条都显示已在位。

## 备份
`reapply.mjs.bak-route-anchor-20261224`

---

# 自动重打补丁

`pi update` 或重装会覆盖以上四处补丁。

- `reapply.mjs` —— 幂等重打，锚点未命中只告警不硬改，永远 exit 0。
  `--check` 只报告不写文件。
- `verify-push.mjs` —— 受控验证 push 补丁（退出码 0 = 正确）。
- `~/.config/systemd/user/pi-web.service.d/local-patches.conf` —— 给 pi-web.service
  加 `ExecStartPre=/usr/bin/node .../reapply.mjs`，每次启动前自动检查重打。

已演练：把四个文件还原成原始版 → `reapply.mjs` 重打 → 与打过补丁的版本逐字节一致，语法全通过。
