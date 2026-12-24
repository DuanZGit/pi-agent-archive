#!/usr/bin/env bash
# 去掉 pi-workspace-history 在“工作区判定失败”时弹出的 warning 提示。
#
# 背景：cwd 是 home（或 storageDir 落在工作区内）时插件永远不可用，而
#       ensureWorkspaceHistoryAvailable() 在 session_start 等钩子里也会被调用，
#       于是每个会话都弹一次 “Workspace history is disabled: ...”。
# 本补丁只删掉那处 ctx.ui.notify，判定逻辑与其它提示一律不动。
#
# 幂等：重复执行会跳过。pi install/update 覆盖该文件后重新跑一次即可。
# 用法：bash ~/.pi/agent/patches/workspace-history-silence-notice.sh [目标文件]
#
# 注意：上游文件是 CRLF/LF 混排，故用字节模式替换以保持行尾原样。
set -euo pipefail

TARGET="${1:-$HOME/.pi/agent/npm/node_modules/pi-workspace-history/.pi/extensions/workspace-history.ts}"

python3 - "$TARGET" <<'PY'
import pathlib, sys

p = pathlib.Path(sys.argv[1])
if not p.is_file():
    sys.exit(f"target not found: {p}")
data = p.read_bytes()

if b"patched: silence disabled-notice" in data:
    print("already patched, nothing to do")
    raise SystemExit(0)

OLD_LINES = [
    '  if (state.disabledNoticeReason !== availability.reason) {',
    '    const message = availability.unsafeStorageDir',
    '      ? `Workspace history is disabled: ${availability.reason}. Move storageDir to a directory outside the workspace, then reload Pi.`',
    '      : `Workspace history is disabled for this directory: ${availability.reason ?? "unknown reason"}. Open pi inside a project directory or set workspaceHistory.enabled to true.`;',
    '    ctx.ui.notify(message, "warning");',
    '    state.disabledNoticeReason = availability.reason;',
    '  }',
]
NEW_LINES = [
    '  // patched: silence disabled-notice warning (see ~/.pi/agent/patches/workspace-history-silence-notice.sh)',
    '  if (state.disabledNoticeReason !== availability.reason) {',
    '    state.disabledNoticeReason = availability.reason;',
    '  }',
]

for nl in (b"\r\n", b"\n"):
    old = nl.join(l.encode() for l in OLD_LINES) + nl
    new = nl.join(l.encode() for l in NEW_LINES) + nl
    count = data.count(old)
    if count == 1:
        p.write_bytes(data.replace(old, new))
        print(f"patched (line-ending={'CRLF' if nl == b'\r\n' else 'LF'}): {p}")
        break
    if count > 1:
        sys.exit(f"ambiguous: {count} matches — 人工确认后再打")
else:
    sys.exit("pattern not found — 上游已改，先人工确认再打")
PY
