#!/usr/bin/env node
/**
 * 幂等重打本机两处 node_modules / .next 补丁。永远 exit 0，绝不阻断 pi-web 启动。
 *
 * 1) pi-lens 内置 pidusage 的 /proc/<pid>/stat fd 泄漏
 * 2) pi-web completion push 的 `d is not a function`
 *
 * 每个文件给两组锚点：pristine（原始未打补丁的代码）与 interim（本机第一版
 * 无条件 close 的中间态）。任一组命中即收敛到最终形态。
 * 写入前先用 `node --check` 校验替换结果，语法不合法则拒绝写入。
 *
 * 用法：node reapply.mjs [--check]
 *   --check  只报告状态，不写文件
 */
import { spawnSync } from "node:child_process";

// 补丁目录已归档到 ~/projects/pi-agent-archive/pi-patches，media store 跟着脚本自己走
const MEDIA_STORE = new URL("./session-media-store.mjs", import.meta.url).pathname;
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 替换后的代码必须是合法 JS：拒绝写坏文件（纯文本锚点命中不等于语义正确）。
function syntaxOk(fileName, content) {
  const dir = mkdtempSync(join(tmpdir(), "reapply-"));
  const tmp = join(dir, fileName.endsWith(".mjs") ? "check.mjs" : "check.js");
  try {
    writeFileSync(tmp, content);
    const r = spawnSync(process.execPath, ["--check", tmp], { encoding: "utf8" });
    return { ok: r.status === 0, error: (r.stderr || "").trim().split("\n")[0] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function buildPiLensChunkPatches() {
  const distDir = "/home/duanz/.pi/agent/npm/node_modules/pi-lens/dist";
  if (!existsSync(distDir)) {
    return [{ name: "pi-lens/dist/chunk-*.js", skip: "dist 目录不存在（包可能被重装到别的位置）" }];
  }
  const matched = [];
  for (const file of readdirSync(distDir).filter((f) => /^chunk-.*\.js$/.test(f)).sort()) {
    const fullPath = join(distDir, file);
    const text = readFileSync(fullPath, "utf8");
    if (!text.includes("function readProcFile(pid, options, done)")) continue;
    const m = text.match(
      /function close\(history2\)\s*\{\s*if \(history2\.fd\)\s*\{\s*([A-Za-z0-9_$]+)\.close\(history2\.fd,\s*([A-Za-z0-9_$]+)\);/,
    );
    const fsId = m?.[1] ?? "fs10";
    const noopId = m?.[2] ?? "noop";
    matched.push({
      name: `pi-lens/dist/${file}`,
      path: fullPath,
      marker: "fdIsFresh",
      variants: [
        [
          [
            `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }`,
            `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }\n      const fdIsFresh = hst.fd === void 0;`,
          ],
          [
            `          if (err2) {\n            return done(err2);\n          }`,
            `          if (err2) {\n            if (fdIsFresh) {\n              try { ${fsId}.close(fd, ${noopId}) } catch (e) {}\n            }\n            return done(err2);\n          }`,
          ],
        ],
        [
          [
            `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }`,
            `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }\n      const fdIsFresh = hst.fd === void 0;`,
          ],
          [
            `            try { ${fsId}.close(fd, function () {}) } catch (e) {}`,
            `            if (fdIsFresh) {\n              try { ${fsId}.close(fd, ${noopId}) } catch (e) {}\n            }`,
          ],
        ],
      ],
    });
  }
  return matched.length > 0 ? matched : [{ name: "pi-lens/dist/chunk-*.js", skip: "未找到含 readProcFile 的 chunk" }];
}

const PATCHES = [
  {
    name: "pi-lens/dist/index.js",
    path: "/home/duanz/.pi/agent/npm/node_modules/pi-lens/dist/index.js",
    marker: "fdIsFresh",
    variants: [
      [
        [
          `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }`,
          `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }\n      const fdIsFresh = hst.fd === void 0;`,
        ],
        [
          `          if (err2) {\n            return done(err2);\n          }`,
          `          if (err2) {\n            if (fdIsFresh) {\n              try { fs153.close(fd, noop2) } catch (e) {}\n            }\n            return done(err2);\n          }`,
        ],
      ],
      [
        [
          `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }`,
          `      let again = false;\n      if (hst === void 0) {\n        again = true;\n        hst = {};\n      }\n      const fdIsFresh = hst.fd === void 0;`,
        ],
        [
          `            try { fs153.close(fd, function () {}) } catch (e) {}`,
          `            if (fdIsFresh) {\n              try { fs153.close(fd, noop2) } catch (e) {}\n            }`,
        ],
      ],
    ],
  },
  ...buildPiLensChunkPatches(),
  {
    name: "pidusage/lib/procfile.js",
    path: "/home/duanz/.pi/agent/npm/node_modules/pidusage/lib/procfile.js",
    marker: "fdIsFresh",
    variants: [
      [
        [
          `  let again = false\n  if (hst === undefined) {\n    again = true\n    hst = {}\n  }`,
          `  let again = false\n  if (hst === undefined) {\n    again = true\n    hst = {}\n  }\n  const fdIsFresh = hst.fd === undefined`,
        ],
        [
          `      if (err) {\n        return done(err)\n      }`,
          `      if (err) {\n        if (fdIsFresh) {\n          fs.close(fd, noop)\n        }\n        return done(err)\n      }`,
        ],
      ],
      [
        [
          `  let again = false\n  if (hst === undefined) {\n    again = true\n    hst = {}\n  }`,
          `  let again = false\n  if (hst === undefined) {\n    again = true\n    hst = {}\n  }\n  const fdIsFresh = hst.fd === undefined`,
        ],
        [
          `        try { fs.close(fd, function () {}) } catch (e) {}`,
          `        if (fdIsFresh) {\n          fs.close(fd, noop)\n        }`,
        ],
      ],
    ],
  },
  {
    name: "pi-web .next/server/chunks/2243.js",
    path: "/home/duanz/.npm-global/lib/node_modules/@agegr/pi-web/.next/server/chunks/2243.js",
    marker: "__piWebPushPersist",
    variants: [
      // 0.23.0: d 是 let 声明里的最后一个 declarator，必须用分号结束声明再挂全局
      [
        [`,d=()=>{a.saveState(c)};return{`, `,d=()=>{a.saveState(c)};globalThis.__piWebPushPersist=d;return{`],
        [`}e&&d()}`, `}e&&globalThis.__piWebPushPersist()}`],
      ],
      // 旧布局：d 是独立变量，逗号表达式合法
      [
        [`d=()=>{a.saveState(c)}`, `d=()=>{a.saveState(c)},globalThis.__piWebPushPersist=d`],
        [`g&&d()}`, `g&&globalThis.__piWebPushPersist()}`],
      ],
    ],
  },
  {
    // 2026-12-20: context-mode 把 >4KB 的输出换成一句 "Cut, N B. Call ctx_search(...)"，
    // 模型 96% 不调 ctx_search 而是重跑命令（5 天 220 次截断，仅 3% 跟进取回）。
    // 两处改动：阈值 4096 → 16384（= OUTPUT_CAP，94% 的截断不再发生）；
    // 提示语改成「别重跑命令，用 ctx_search 取回」。
    name: "context-mode/pi/index.js",
    path: "/home/duanz/.pi/agent/npm/node_modules/context-mode/pi/index.js",
    marker: "do NOT re-run the command",
    variants: [
      [
        [
          `var REPLACE_TRIGGER_BYTES = 4096;`,
          `var REPLACE_TRIGGER_BYTES = 16384;`,
        ],
        [
          `  return "Cut, " + bytes6 + " B. Call " + prefix + "ctx_search({queries:[" + list4 + "], source:" + source + "})" + (queries.length === 0 ? " (in order)" : ' ([""] in order)');`,
          `  return "Output saved whole (" + bytes6 + " B) as " + source + " — do NOT re-run the command. Call " + prefix + "ctx_search({queries:[" + list4 + "], source:" + source + "})" + (queries.length === 0 ? " (in order)" : ' ([""] in order)') + " to read it back";`,
        ],
        [
          `  return "Cut, stored whole. Call " + call + (asked === "" ? " (" + all + ")" : ' ([""]: ' + all + ")");`,
          `  return "Output saved whole (" + all + ") — do NOT re-run the command. Call " + call + (asked === "" ? " (" + all + ")" : ' ([""]: ' + all + ")") + " to read it back";`,
        ],
      ],
    ],
  },
  {
    // 2026-12-20: next-server 的 V8 堆上限默认 2.14GB 太高（懒 GC 不还内存），
    // 给 next-server 子进程加 --max-old-space-size=1536 + --optimize-for-size。
    // 不用 NODE_OPTIONS，免得传染给 bash 里的 node 子进程。
    name: "pi-web bin/pi-web-node-args.js",
    path: "/home/duanz/.npm-global/lib/node_modules/@agegr/pi-web/bin/pi-web-node-args.js",
    marker: "--max-old-space-size=1536",
    variants: [
      [
        [
          `  if (arch === "riscv64") {\n    return ["--no-wasm-lazy-compilation", nextBin, ...nextArgs];\n  }\n\n  return [nextBin, ...nextArgs];`,
          `  const heapArgs = ["--max-old-space-size=1536", "--optimize-for-size"];\n  if (arch === "riscv64") {\n    return ["--no-wasm-lazy-compilation", ...heapArgs, nextBin, ...nextArgs];\n  }\n\n  return [...heapArgs, nextBin, ...nextArgs];`,
        ],
      ],
    ],
  },
  {
    // 2026-12-20: 会话读缓存（__piSmCache）按磁盘字节计上限 256MB / 单文件 64MB，
    // 大会话缓存占堆；压到 64MB / 16MB。chunk 名随 pi-web 升级会变，锚点未命中就跳过。
    name: "pi-web .next/server/chunks/402.js",
    path: "/home/duanz/.npm-global/lib/node_modules/@agegr/pi-web/.next/server/chunks/402.js",
    marker: "piweb-sm-cache-cap",
    variants: [
      [
        [
          `if(f.bytes>0x4000000)return c.delete(d),h;`,
          `if(f.bytes>0x1000000)return c.delete(d),h;`,
        ],
        [
          `for(;c.size>12||i>0x10000000;)`,
          `for(;c.size>12||i>0x4000000;/*piweb-sm-cache-cap*/)`,
        ],
      ],
    ],
  },
  // 2026-12-20: 旧会话截图落盘后，block.data 为空 + block.mediaFile 指向磁盘文件；
  // tool-result-image 路由在 data 为空时读文件转 base64。锚点随构建变，未命中就跳过。
  // 2026-12-24: pi-web 0.24.1 重写了该路由（history-image-response.ts），
  // 只认 source.data 不认 mediaFile，锚点同步到新构建的压缩代码。
  // 两条路由共用同一份压缩模块（同 module id），Next 的模块注册表会先加载到
  // 未打补丁的那份（user-image），所以两边都要打。
  ...["tool-result-image", "user-image"].map((routeName) => ({
      name: `pi-web .next ${routeName}/route.js`,
      path: `/home/duanz/.npm-global/lib/node_modules/@agegr/pi-web/.next/server/app/api/sessions/[id]/entries/[entryId]/${routeName}/route.js`,
      marker: "__pifs",
      variants: [
        [
          [
            `let j=(l=i.message.content[k],(0,h.u)(l)&&"image"===l.type?"string"==typeof l.data&&"string"==typeof l.mimeType?{data:l.data,mime:l.mimeType}:(0,h.u)(l.source)&&"base64"===l.source.type&&"string"==typeof l.source.data&&"string"==typeof l.source.media_type?{data:l.source.data,mime:l.source.media_type}:null:null);if(!j)return e.NextResponse.json({error:"Message image not found"},{status:404});`,
            `let j=(l=i.message.content[k],(0,h.u)(l)&&"image"===l.type?"string"==typeof l.data&&"string"==typeof l.mimeType?{data:l.data,mime:l.mimeType}:(0,h.u)(l.source)&&"base64"===l.source.type&&"string"==typeof l.source.data&&"string"==typeof l.source.media_type?{data:l.source.data,mime:l.source.media_type}:null:null);if((!j||""===j.data)&&(0,h.u)(l)&&"string"==typeof l.mediaFile){try{let __pifs=require("node:fs");if(__pifs.existsSync(l.mediaFile)){let __pibuf=__pifs.readFileSync(l.mediaFile);if(__pibuf.length>0)j={data:__pibuf.toString("base64"),mime:j&&j.mime||l.mimeType}}}catch(__pierr){}}if(!j)return e.NextResponse.json({error:"Message image not found"},{status:404});`,
          ],
        ],
      ],
    })),
  {
    // 2026-12-20: 旧会话图片已抽到 session-media，JSONL 只保留 data="" + mediaFile。
    // 会话状态保持轻量；只有 convertToLlm() 送模型时才按需恢复 image.data，避免重开会话即把全部图片读回内存。
    name: "pi-coding-agent core/messages.js lazy image refs",
    path: "/home/duanz/.npm-global/lib/node_modules/@agegr/pi-web/node_modules/@earendil-works/pi-coding-agent/dist/core/messages.js",
    marker: "hydrateSessionImageContent",
    variants: [
      [
        [
          `/**\n * Custom message types and transformers for the coding agent.`,
          `import { existsSync, readFileSync } from "node:fs";\n/**\n * Custom message types and transformers for the coding agent.`,
        ],
        [
          `export function convertToLlm(messages) {`,
          `function hydrateSessionImageContent(content) {
    if (!Array.isArray(content))
        return content;
    let changed = false;
    const resolved = content.map((block) => {
        if (!block || typeof block !== "object" || block.type !== "image" || typeof block.mediaFile !== "string" || (typeof block.data === "string" && block.data.length > 0)) {
            return block;
        }
        try {
            if (!existsSync(block.mediaFile))
                return block;
            const bytes = readFileSync(block.mediaFile);
            if (bytes.length === 0)
                return block;
            changed = true;
            return { ...block, data: bytes.toString("base64") };
        }
        catch {
            return block;
        }
    });
    return changed ? resolved : content;
}
function hydrateSessionMessage(message) {
    if (!message || typeof message !== "object" || !Array.isArray(message.content))
        return message;
    const content = hydrateSessionImageContent(message.content);
    return content === message.content ? message : { ...message, content };
}
export function convertToLlm(messages) {`,
        ],
        [
          `                const content = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;`,
          `                const content = typeof m.content === "string" ? [{ type: "text", text: m.content }] : hydrateSessionImageContent(m.content);`,
        ],
        [
          `                return m;`,
          `                return hydrateSessionMessage(m);`,
        ],
      ],
    ],
  },
  {
    // 2026-12-20: Persist tool-result images as content-addressed local blobs.
    // The session keeps mediaFile references; messages.js hydrates them only at model conversion.
    name: "pi-coding-agent core/agent-session.js media blob writes",
    path: "/home/duanz/.npm-global/lib/node_modules/@agegr/pi-web/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.js",
    marker: "externalizeToolResultImages",
    variants: [
      [
        [
          `import { readFileSync } from "node:fs";`,
          `import { readFileSync } from "node:fs";\nimport { externalizeToolResultImages } from "${MEDIA_STORE}";`,
        ],
        [
          `        });\n        if (!hookResult && normalizedContent === content) {`,
          `        });\n        const storedContent = externalizeToolResultImages(normalizedContent, this.sessionManager);\n        if (!hookResult && storedContent === content) {`,
        ],
        [
          `            content: normalizedContent,`,
          `            content: storedContent,`,
        ],
      ],
    ],
  },
];

const checkOnly = process.argv.includes("--check");
let changed = 0;
for (const p of PATCHES) {
  if (p.skip) {
    console.log(`[skip] ${p.name}: ${p.skip}`);
    continue;
  }
  if (!existsSync(p.path)) {
    console.log(`[skip] ${p.name}: 文件不存在（包可能被重装到别的位置）`);
    continue;
  }
  const text = readFileSync(p.path, "utf8");
  if (text.includes(p.marker)) {
    console.log(`[ok]   ${p.name}: 补丁已在位`);
    continue;
  }
  let next = null;
  for (const variant of p.variants) {
    let candidate = text;
    let ok = true;
    for (const [from, to] of variant) {
      const n = candidate.split(from).length - 1;
      if (n !== 1) {
        ok = false;
        break;
      }
      candidate = candidate.replace(from, to);
    }
    if (ok) {
      next = candidate;
      break;
    }
  }
  if (next === null) {
    console.log(`[warn] ${p.name}: 锚点未命中（上游代码可能已变化），跳过以免改坏`);
    continue;
  }
  const syntax = syntaxOk(p.path, next);
  if (!syntax.ok) {
    console.log(`[warn] ${p.name}: 替换后语法不合法（${syntax.error}），拒绝写入`);
    continue;
  }
  if (checkOnly) {
    console.log(`[need] ${p.name}: 需要重打补丁`);
    continue;
  }
  writeFileSync(p.path, next);
  changed += 1;
  console.log(`[fix]  ${p.name}: 已重打补丁`);
}
console.log(changed ? `重打完成：${changed} 个文件` : "无需改动");
process.exit(0);
