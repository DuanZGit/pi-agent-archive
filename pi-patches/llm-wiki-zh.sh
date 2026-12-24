#!/bin/bash
# LLM Wiki 插件中文汉化补丁
# 用法: bash ~/.pi/agent/patches/llm-wiki-zh.sh
# 更新插件后重新运行此脚本即可恢复汉化

WIKI_DIR="$HOME/.pi/agent/npm/node_modules/@zosmaai/pi-llm-wiki/extensions/llm-wiki"

if [ ! -d "$WIKI_DIR" ]; then
  echo "❌ 未找到 LLM Wiki 插件，请先安装"
  exit 1
fi

echo "🔧 正在应用 LLM Wiki 中文汉化..."

# ─── index.ts 状态栏翻译 ───
sed -i 's/🧠 Personal wiki layout fixed: flattened ${migration.moved.length} entries out of ${migration.from} (see CHANGELOG)/🧠 个人Wiki布局已修复：从 ${migration.from} 中展平了 ${migration.moved.length} 个条目（详见更新日志）/g' "$WIKI_DIR/index.ts"

sed -i 's/🧠 Wiki created (inferring topic from first prompt…)/🧠 Wiki已创建（正在从首次提示推断主题…）/g' "$WIKI_DIR/index.ts"

sed -i 's/🧠 LLM Wiki (13 tools, observe + recall active)/🧠 LLM Wiki (13个工具，观察+回忆已激活)/g' "$WIKI_DIR/index.ts"

sed -i 's/🧠 wiki model: ${modelLabel}/🧠 Wiki模型: ${modelLabel}/g' "$WIKI_DIR/index.ts"

sed -i "s/\`🧠 LLM Wiki — recalled \${n} page\${n === 1 ? \"\" : \"s\"} for this task\`/\`🧠 LLM Wiki — 为本次任务召回了 \${n} 个页面\`/g" "$WIKI_DIR/index.ts"

# ─── observation.ts 提醒文本翻译 ───
cat > $HOME/.pi/agent/patches/obs_patch.py << 'PYEOF'
import re
import sys

file_path = sys.argv[1]

with open(file_path, 'r', encoding='utf-8') as f:
    content = f.read()

# 替换 buildSessionNotice
old_notice = '''export function buildSessionNotice(): string {
  return [
    "\\u{1F9E0} **LLM Wiki active.**",
    "Retrieval (inline): recall runs automatically each turn — use `wiki_search` to query",
    "and `read` to open pages.",
    "Capture (background + reported): `wiki_observe` for timestamped notes,",
    "`wiki_retro` for durable insights. All other wiki actions run in the background and",
    "report when done. Silence these notices with `llm-wiki.notices: false`.",
  ].join(" ");
}'''

new_notice = '''export function buildSessionNotice(): string {
  return [
    "🧠 **LLM Wiki 已激活。**",
    "检索（内联）：每轮自动运行回忆 — 使用 `wiki_search` 查询",
    "并用 `read` 打开页面。",
    "捕获（后台+报告）：`wiki_observe` 用于带时间戳的笔记，",
    "`wiki_retro` 用于持久洞察。所有其他Wiki操作在后台运行，",
    "完成后报告。使用 `llm-wiki.notices: false` 静默这些通知。",
  ].join(" ");
}'''

content = content.replace(old_notice, new_notice)

# 替换 buildReminderText
old_reminder = '''export function buildReminderText(): string {
  return [
    "**Wiki capture reminder:** If the work in this session produced non-trivial",
    "decisions, findings, constraints, or completions worth preserving across sessions,",
    "record them now: call `wiki_observe` for timestamped observations, or `wiki_retro`",
    "to save a distilled insight. Both are searchable via `wiki_recall` and compound",
    "your wiki's knowledge over time.",
    "",
    "One item per call. Separate distinct findings into multiple calls.",
  ].join(" ");
}'''

new_reminder = '''export function buildReminderText(): string {
  return [
    "**Wiki 捕获提醒：** 如果本次会话的工作产生了值得跨会话保留的重要",
    "决策、发现、约束或完成事项，",
    "请立即记录：调用 `wiki_observe` 获取带时间戳的观察，或 `wiki_retro`",
    "保存精炼的洞察。两者都可通过 `wiki_recall` 搜索，并会随时间",
    "积累您的Wiki知识。",
    "",
    "每次调用一个项目。将不同的发现分成多次调用。",
  ].join(" ");
}'''

content = content.replace(old_reminder, new_reminder)

with open(file_path, 'w', encoding='utf-8') as f:
    f.write(content)

print("✅ observation.ts 已更新")
PYEOF

python3 $HOME/.pi/agent/patches/obs_patch.py "$WIKI_DIR/lib/observation.ts"

# ─── model-command.ts 翻译 ───
cat > $HOME/.pi/agent/patches/model_patch.py << 'PYEOF'
import sys

file_path = sys.argv[1]

with open(file_path, 'r', encoding='utf-8') as f:
    content = f.read()

replacements = [
    ('return sessionModelId ? `session model (${sessionModelId})` : "session model";',
     'return sessionModelId ? `会话模型 (${sessionModelId})` : "会话模型";'),
    ('"View or set the model used for LLM Wiki background tasks (default: session model)"',
     '"查看或设置用于LLM Wiki后台任务的模型（默认：会话模型）"'),
    ('ctx.ui.setStatus(MODEL_STATUS_KEY, `🧠 wiki model: ${label}`);',
     'ctx.ui.setStatus(MODEL_STATUS_KEY, `🧠 Wiki模型: ${label}`);'),
    ('ctx.ui.notify(`LLM Wiki: background tasks now use ${label}`, "info");',
     'ctx.ui.notify(`LLM Wiki: 后台任务现在使用 ${label}`, "info");'),
    ('`LLM Wiki: could not parse "${trimmed}". Use provider/id (e.g. anthropic/claude-haiku) or "session".`',
     '`LLM Wiki: 无法解析 "${trimmed}"。请使用 provider/id（例如 anthropic/claude-haiku）或 "session"。`'),
    ('`LLM Wiki: model ${ref.provider}/${ref.id} is not in the registry (run /wiki-model with no argument to pick from available models).`',
     '`LLM Wiki: 模型 ${ref.provider}/${ref.id} 不在注册表中（运行 /wiki-model 无参数从可用模型中选择）。`'),
    ('`LLM Wiki: active background model is ${current}. Pass provider/id to change it (no interactive UI here).`',
     '`LLM Wiki: 活动的后台模型是 ${current}。传递 provider/id 来更改（此处无交互式UI）。`'),
    ('"↩ Use session model (clear override)"',
     '"↩ 使用会话模型（清除覆盖）"'),
    ('`Wiki background model (current: ${current})`',
     '`Wiki 后台模型（当前: ${current}）`'),
]

for old, new in replacements:
    content = content.replace(old, new)

with open(file_path, 'w', encoding='utf-8') as f:
    f.write(content)

print("✅ model-command.ts 已更新")
PYEOF

python3 $HOME/.pi/agent/patches/model_patch.py "$WIKI_DIR/lib/model-command.ts"

# ─── tools.ts 翻译 ───
cat > $HOME/.pi/agent/patches/tools_patch.py << 'PYEOF'
import sys

file_path = sys.argv[1]

with open(file_path, 'r', encoding='utf-8') as f:
    content = f.read()

replacements = [
    # requireVault 错误信息
    ('`No wiki found at ${paths.root}. Run wiki_bootstrap first.`',
     '`未在 ${paths.root} 找到Wiki。请先运行 wiki_bootstrap。`'),
    
    # wiki_bootstrap
    ('"Initialize a new LLM Wiki vault with the 4-layer architecture. " +\n      "Creates config, templates, schema, and metadata scaffolding.",',
     '"初始化一个新的LLM Wiki vault，采用4层架构。" +\n      "创建配置、模板、schema和元数据脚手架。",'),
    ('promptSnippet: "Initialize a new LLM Wiki vault",',
     'promptSnippet: "初始化一个新的LLM Wiki vault",'),
    ('"Use wiki_bootstrap when the user wants to start a new wiki."',
     '"当用户想要开始一个新Wiki时使用 wiki_bootstrap。"'),
    ('description: "Main topic of the wiki"',
     'description: "Wiki的主要主题"'),
    ('description: "personal or company (default: personal)"',
     'description: "personal 或 company（默认: personal）"'),
    ('description: "Root directory (default: current directory)"',
     'description: "根目录（默认: 当前目录）"'),
    
    # Schema 表格
    ('"## Ownership Rules"',
     '"## 所有权规则"'),
    ('"| Path | Owner | Rule |"',
     '"| 路径 | 所有者 | 规则 |"'),
    ('"|------|-------|------|"',
     '"|------|--------|------|"'),
    ('"| raw/** | extension | immutable after capture |"',
     '"| raw/** | 扩展 | 捕获后不可变 |"'),
    ('"| wiki/** | model + user | editable knowledge pages |"',
     '"| wiki/** | 模型 + 用户 | 可编辑的知识页面 |"'),
    ('"| meta/* | extension | auto-generated |"',
     '"| meta/* | 扩展 | 自动生成 |"'),
    ('"| . | human + explicit request | operating rules |"',
     '"| . | 人类 + 明确请求 | 操作规则 |"'),
    
    # 结构说明
    ('"- .llm-wiki/raw/sources/ — immutable source packets"',
     '"- .llm-wiki/raw/sources/ — 不可变的源数据包"'),
    ('"- .llm-wiki/wiki/ — editable knowledge pages"',
     '"- .llm-wiki/wiki/ — 可编辑的知识页面"'),
    ('"- .llm-wiki/meta/ — auto-generated metadata"',
     '"- .llm-wiki/meta/ — 自动生成的元数据"'),
    ('"- .llm-wiki/ — config and templates"',
     '"- .llm-wiki/ — 配置和模板"'),
    ('"- .llm-wiki/WIKI_SCHEMA.md — operating rules"',
     '"- .llm-wiki/WIKI_SCHEMA.md — 操作规则"'),
    ('"Next: Use wiki_capture_source to add your first source."',
     '"下一步：使用 wiki_capture_source 添加您的第一个源。"'),
    
    # wiki_capture_source
    ('label: "Wiki Capture Source",',
     'label: "Wiki 捕获源",'),
    ('"Capture a URL, local file, or pasted text into an immutable source packet and skeleton source page.",',
     '"将URL、本地文件或粘贴的文本捕获到不可变的源数据包和骨架源页面中。",'),
    ('promptSnippet: "Capture a source into the wiki as an immutable packet",',
     'promptSnippet: "将源捕获到Wiki中作为不可变数据包",'),
    ('"Use wiki_capture_source when the user provides a URL, file, or text to capture."',
     '"当用户提供URL、文件或文本要捕获时使用 wiki_capture_source。"'),
    ('"After capture, read the extracted text and update the skeleton source page."',
     '"捕获后，读取提取的文本并更新骨架源页面。"'),
    ('description: "URL to capture"',
     'description: "要捕获的URL"'),
    ('description: "Local file path to capture"',
     'description: "要捕获的本地文件路径"'),
    ('description: "Pasted text content"',
     'description: "粘贴的文本内容"'),
    ('description: "Title for pasted text"',
     'description: "粘贴文本的标题"'),
    ('"❌ Provide one of: url, file_path, or text"',
     '"❌ 请提供以下之一: url、file_path 或 text"'),
    ('`✅ Captured source **${result.sourceId}**`',
     '`✅ 已捕获源 **${result.sourceId}**`'),
    ('`- Packet: \\`${result.packetPath}\\``',
     '`- 数据包: \\`${result.packetPath}\\``'),
    ('`- Skeleton page: \\`${result.sourcePagePath}\\``',
     '`- 骨架页面: \\`${result.sourcePagePath}\\``'),
    ('"**Next:** Read the extracted text and update the source page with a proper summary, entities, and concepts."',
     '"**下一步：** 读取提取的文本并更新源页面，添加适当的摘要、实体和概念。"'),
    
    # wiki_ingest
    ('label: "Wiki Ingest",',
     'label: "Wiki 摄取",'),
    ('"Process uningested source packets. By default synthesis runs in the background (non-blocking) on the configured task model; pass background=false to return extracted content for the main agent to synthesize itself.",',
     '"处理未摄取的源数据包。默认情况下，合成在配置的任务模型上后台运行（非阻塞）；传递 background=false 以返回提取的内容供主代理自行合成。",'),
    ('promptSnippet: "Ingest source packets (background synthesis by default)",',
     'promptSnippet: "摄取源数据包（默认后台合成）",'),
    ('"Use wiki_ingest when the user wants to process captured sources."',
     '"当用户想要处理捕获的源时使用 wiki_ingest。"'),
    ('"By default ingestion runs in the BACKGROUND — you\'ll get a notification, not extracted content. Do NOT synthesize those sources yourself."',
     '"默认情况下摄取在后台运行 — 您会收到通知，而不是提取的内容。请勿自行合成这些源。"'),
    ('"If the tool returns extracted content (background unavailable, or background=false), then read each source\'s extracted.md, update its source page, create entity/concept pages, and cross-reference."',
     '"如果工具返回提取的内容（后台不可用或 background=false），则读取每个源的 extracted.md，更新其源页面，创建实体/概念页面，并添加交叉引用。"'),
    ('"The extension auto-updates metadata — you do NOT need to edit meta/ files."',
     '"扩展会自动更新元数据 — 您不需要编辑 meta/ 文件。"'),
    ('description: "Specific source ID to ingest. Leave empty for all new."',
     'description: "要摄取的特定源ID。留空处理所有新的。"'),
    ('description: "Max sources to process (default: 3, max: 5)"',
     'description: "要处理的最大源数量（默认: 3，最大: 5）"'),
    ('"Synthesize in the background without blocking (default: true). Set false to return extracted content for the main agent to synthesize."',
     '"在后台合成而不阻塞（默认: true）。设置为 false 以返回提取的内容供主代理合成。"'),
    ('"Per-call model override as \'provider/id\' (e.g. anthropic/claude-haiku). Overrides the configured wiki taskModel for this call; defaults to the configured/session model."',
     '"每次调用的模型覆盖，格式为 \'provider/id\'（例如 anthropic/claude-haiku）。覆盖为此调用配置的 wiki taskModel；默认使用配置的/会话模型。"'),
    ('"No raw/sources/ directory. Capture sources first with wiki_capture_source."',
     '"没有 raw/sources/ 目录。请先使用 wiki_capture_source 捕获源。"'),
    ('`Source ${params.source_id} not found or already ingested.`',
     '`源 ${params.source_id} 未找到或已摄取。`'),
    ('"✅ All sources ingested. Use wiki_capture_source to add new ones."',
     '"✅ 所有源已摄取。使用 wiki_capture_source 添加新的源。"'),
    
    # wiki_ensure_page
    ('label: "Wiki Ensure Page",',
     'label: "Wiki 确保页面",'),
    ('"Resolve or safely create a canonical wiki page. Returns the page path.",',
     '"解析或安全地创建规范的Wiki页面。返回页面路径。",'),
    ('promptSnippet: "Create a canonical wiki page if it doesn\'t exist",',
     'promptSnippet: "如果规范Wiki页面不存在则创建",'),
    ('"Use wiki_ensure_page before creating pages to avoid duplicates."',
     '"在创建页面之前使用 wiki_ensure_page 以避免重复。"'),
    ('"Search existing pages first with wiki_search."',
     '"首先使用 wiki_search 搜索现有页面。"'),
    ('description: "Page type: entity | concept | synthesis | analysis | requirement"',
     'description: "页面类型: entity | concept | synthesis | analysis | requirement"'),
    ('description: "Page title"',
     'description: "页面标题"'),
    ('description: "Optional initial content (otherwise uses template)"',
     'description: "可选的初始内容（否则使用模板）"'),
    ('`✅ Page already exists: \\`${pagePath}\\``',
     '`✅ 页面已存在: \\`${pagePath}\\``'),
    ('`✅ Created ${type} page: \\`${pagePath}\\``',
     '`✅ 已创建 ${type} 页面: \\`${pagePath}\\``'),
    
    # 摄取摘要
    ('`LLM Wiki: ingested ${s.id} → ${committed.entitiesCreated.length} entit${committed.entitiesCreated.length === 1 ? "y" : "ies"}, ${committed.conceptsCreated.length} concept${committed.conceptsCreated.length === 1 ? "" : "s"}`',
     '`LLM Wiki: 已摄取 ${s.id} → ${committed.entitiesCreated.length} 个实体, ${committed.conceptsCreated.length} 个概念`'),
    ('`LLM Wiki: ${s.id} produced no synthesis`',
     '`LLM Wiki: ${s.id} 未产生合成`'),
    
    # 后台摄取提示
    ('`🔄 **Ingesting ${sources.length} source(s) in the background** (${toProcess.length - batch.length} remaining).`',
     '`🔄 **正在后台摄取 ${sources.length} 个源**（剩余 ${toProcess.length - batch.length} 个）。`'),
    ('"Synthesis runs on the configured task model without blocking. You\'ll be notified as each source completes — do NOT synthesize these yourself."',
     '"合成在配置的任务模型上运行，不会阻塞。每个源完成后会通知您 — 请勿自行合成这些内容。"'),
    ('`📥 **${batch.length} source(s) ready** (${toProcess.length - batch.length} remaining)`',
     '`📥 **${batch.length} 个源已就绪**（剩余 ${toProcess.length - batch.length} 个）`'),
    ('`  - Extracted: ${s.extracted.length} chars`',
     '`  - 已提取: ${s.extracted.length} 字符`'),
    ('"**Next steps for each source:**"',
     '"**每个源的后续步骤：**"'),
    ('"1. Read extracted.md"',
     '"1. 读取 extracted.md"'),
    ('"2. Update the skeleton source page in wiki/sources/"',
     '"2. 更新 wiki/sources/ 中的骨架源页面"'),
    ('"3. Create/update entity pages in wiki/entities/"',
     '"3. 创建/更新 wiki/entities/ 中的实体页面"'),
    ('"4. Create/update concept pages in wiki/concepts/"',
     '"4. 创建/更新 wiki/concepts/ 中的概念页面"'),
    ('"5. Add [[wikilinks]] cross-references"',
     '"5. 添加 [[wikilinks]] 交叉引用"'),
    ('"6. Flag contradictions"',
     '"6. 标记矛盾"'),
    ('"The extension will auto-update metadata when you\'re done."',
     '"完成后扩展会自动更新元数据。"'),
]

for old, new in replacements:
    content = content.replace(old, new)

with open(file_path, 'w', encoding='utf-8') as f:
    f.write(content)

print("✅ tools.ts 已更新")
PYEOF

python3 $HOME/.pi/agent/patches/tools_patch.py "$WIKI_DIR/lib/tools.ts"

# 清理临时文件
rm -f $HOME/.pi/agent/patches/obs_patch.py $HOME/.pi/agent/patches/model_patch.py $HOME/.pi/agent/patches/tools_patch.py

echo ""
echo "🎉 LLM Wiki 中文汉化完成！"
echo ""
echo "已翻译:"
echo "  ✅ 状态栏文字"
echo "  ✅ 会话通知"
echo "  ✅ 捕获提醒"
echo "  ✅ 工具描述和提示"
echo "  ✅ 模型选择界面"
echo ""
echo "💡 更新插件后重新运行此脚本即可恢复汉化:"
echo "   bash ~/.pi/agent/patches/llm-wiki-zh.sh"
