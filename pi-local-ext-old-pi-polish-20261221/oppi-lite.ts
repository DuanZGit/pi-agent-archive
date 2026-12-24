// oppi-lite: the four tool-level fixes borrowed from huggingface/oppi, as a Pi extension.
//
//  1. bash output keeps the first 1/3 and last 2/3 of a long output (12,000 chars, cut on line
//     boundaries) instead of only the tail, and points at the saved full output.
//  2. bash has a 300 s default timeout. On timeout SIGINT goes to the process group (async jobs
//     started by a non-interactive shell ignore it), then only the shell gets SIGKILL, so
//     background servers keep running. Output goes to a file, not a pipe.
//  3. edit returns the changed lines (its own diff) after a successful replacement.
//  4. carriage-return progress frames collapse to the last frame written on each line.
//
// Pi keeps everything else: PI_* env, exit/timeout error text, structuredContent, renderers,
// the edit tool's matching and errors. Tune with OPPI_BASH_TIMEOUT, OPPI_MAX_OUTPUT_CHARS,
// OPPI_OUTPUT_DIR.

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { constants as osConstants, tmpdir } from "node:os";
import { join } from "node:path";
import {
	createBashToolDefinition,
	createEditToolDefinition,
	getAgentDir,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";

const ENV_TIMEOUT = "OPPI_BASH_TIMEOUT";
const ENV_MAX_CHARS = "OPPI_MAX_OUTPUT_CHARS";
const ENV_OUTPUT_DIR = "OPPI_OUTPUT_DIR";
const DEFAULT_TIMEOUT_S = 300;
const DEFAULT_MAX_CHARS = 12_000;
const PREVIEW_READ_MAX_BYTES = 8 * 1024 * 1024;
const STRUCTURED_MAX_BYTES = 1024 * 1024;
const DIFF_MAX_CHARS = 3_000;
const MAX_TIMEOUT_S = 2_147_483;

interface Snapshot {
	/** Display text, with the truncation marker when truncated. */
	text: string;
	truncated: boolean;
	totalBytes: number;
	totalLines: number;
	shownLines: number;
	shownBytes: number;
	maxChars: number;
}

function appendStatus(text: string, status: string): string {
	return text ? `${text}\n\n${status}` : status;
}

function envNumber(value: string | undefined, fallback: number): number {
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Each line keeps only the text after its last carriage return (progress bars). */
function cleanText(raw: string): string {
	if (!raw.includes("\r")) return raw;
	return raw
		.split("\n")
		.map((line) => {
			if (!line.includes("\r")) return line;
			const parts = line.split("\r");
			for (let i = parts.length - 1; i >= 0; i--) if (parts[i].length > 0) return parts[i];
			return "";
		})
		.join("\n");
}

function decodeHead(buf: Buffer): string {
	return new TextDecoder("utf-8").decode(buf, { stream: true });
}

function decodeTail(buf: Buffer): string {
	let start = 0;
	while (start < buf.length && (buf[start] & 0xc0) === 0x80) start++;
	return new TextDecoder("utf-8").decode(buf.subarray(start));
}

/** Read a file whole up to maxBytes; past that, its head and tail around an omission marker. */
function readCapped(path: string, maxBytes: number): { text: string; size: number; omittedBytes: number } {
	const size = statSync(path).size;
	if (size <= maxBytes) return { text: readFileSync(path, "utf-8"), size, omittedBytes: 0 };
	const headBytes = Math.floor(maxBytes / 2);
	const tailBytes = maxBytes - headBytes;
	const fd = openSync(path, "r");
	try {
		const head = Buffer.alloc(headBytes);
		const tail = Buffer.alloc(tailBytes);
		readSync(fd, head, 0, headBytes, 0);
		readSync(fd, tail, 0, tailBytes, size - tailBytes);
		const omitted = size - headBytes - tailBytes;
		return {
			text: `${decodeHead(head)}\n\n[... ${omitted} bytes omitted ...]\n\n${decodeTail(tail)}`,
			size,
			omittedBytes: omitted,
		};
	} finally {
		closeSync(fd);
	}
}

function buildSnapshot(path: string, maxChars: number, readLimitBytes: number): Snapshot {
	let size = 0;
	try {
		size = statSync(path).size;
	} catch {
		size = 0;
	}
	if (size === 0) {
		return { text: "", truncated: false, totalBytes: 0, totalLines: 0, shownLines: 0, shownBytes: 0, maxChars };
	}
	const capped = readCapped(path, readLimitBytes);
	const cleaned = cleanText(capped.text);
	const lines = cleaned.split("\n");
	const totalLines = lines.length;
	if (cleaned.length <= maxChars && capped.omittedBytes === 0) {
		return {
			text: cleaned,
			truncated: false,
			totalBytes: size,
			totalLines,
			shownLines: totalLines,
			shownBytes: Buffer.byteLength(cleaned, "utf-8"),
			maxChars,
		};
	}

	const headBudget = Math.floor(maxChars / 3);
	const tailBudget = maxChars - headBudget;

	// Head: whole lines up to the budget; a single over-long first line is sliced.
	let headEnd = 0;
	let headChars = 0;
	let headPartial = false;
	while (headEnd < lines.length) {
		const add = lines[headEnd].length + (headEnd > 0 ? 1 : 0);
		if (headChars + add > headBudget) break;
		headChars += add;
		headEnd++;
	}
	let headLines = lines.slice(0, headEnd);
	if (headLines.length === 0) {
		headLines = [lines[0].slice(0, headBudget)];
		headPartial = true;
		headEnd = 1;
	}

	// Tail: whole lines from the end, never overlapping the head.
	let tailStart = lines.length;
	let tailChars = 0;
	while (tailStart > headEnd) {
		const add = lines[tailStart - 1].length + (tailStart < lines.length ? 1 : 0);
		if (tailChars + add > tailBudget) break;
		tailChars += add;
		tailStart--;
	}
	let tailLines: string[];
	if (tailStart === lines.length) {
		// The last line alone is longer than the tail budget: keep its last tailBudget chars.
		tailStart = lines.length - 1;
		tailLines = [lines[lines.length - 1].slice(-tailBudget)];
	} else {
		tailLines = lines.slice(tailStart);
	}
	const omittedLines = Math.max(0, tailStart - headEnd);

	const marker =
		`[... ${omittedLines} lines omitted` +
		(capped.omittedBytes ? `, ${capped.omittedBytes} bytes not read` : "") +
		`; full output: ${path} — grep -n <pattern> ${path} | sed -n 'START,ENDp' ${path}]`;
	const body = [...headLines, marker, ...tailLines].join("\n");
	const shownLines = headLines.length + tailLines.length;
	const shownBytes = Buffer.byteLength(headLines.join("\n") + tailLines.join("\n"), "utf-8");

	return {
		text: body,
		truncated: true,
		totalBytes: size,
		totalLines,
		shownLines,
		shownBytes,
		maxChars,
	};
}

function makeTruncation(s: Snapshot) {
	return {
		content: s.text,
		truncated: true,
		truncatedBy: "bytes" as const,
		totalLines: s.totalLines,
		totalBytes: s.totalBytes,
		outputLines: s.shownLines,
		outputBytes: s.shownBytes,
		lastLinePartial: false,
		firstLineExceedsLimit: false,
		maxLines: 2000,
		maxBytes: s.maxChars,
	};
}

function buildEnv(ctx: any): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { ...process.env };
	delete env.PI_SESSION_ID;
	delete env.PI_SESSION_FILE;
	delete env.PI_PROVIDER;
	delete env.PI_MODEL;
	delete env.PI_REASONING_LEVEL;
	const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
	const binDir = join(getAgentDir(), "bin");
	const parts = (env[pathKey] ?? "").split(":").filter(Boolean);
	if (!parts.includes(binDir)) env[pathKey] = [binDir, env[pathKey]].filter(Boolean).join(":");
	if (ctx) {
		try {
			env.PI_SESSION_ID = ctx.sessionManager.getSessionId();
			const sessionFile = ctx.sessionManager.getSessionFile();
			if (sessionFile) env.PI_SESSION_FILE = sessionFile;
			if (ctx.model) {
				env.PI_PROVIDER = ctx.model.provider;
				env.PI_MODEL = ctx.model.id;
			}
			if (ctx.thinkingLevel) env.PI_REASONING_LEVEL = ctx.thinkingLevel;
		} catch {
			// ctx may be a partial shell in tests; PI_* vars are optional.
		}
	}
	return env;
}

async function runBash(
	_params: { command: string; timeout?: number },
	signal: AbortSignal | undefined,
	onUpdate: ((update: any) => void) | undefined,
	ctx: any,
) {
	const command = _params.command;
	const cwd: string = ctx?.cwd || process.cwd();
	const defaultTimeout = envNumber(process.env[ENV_TIMEOUT], DEFAULT_TIMEOUT_S);
	const maxChars = envNumber(process.env[ENV_MAX_CHARS], DEFAULT_MAX_CHARS);
	const timeoutSec = _params.timeout === undefined ? defaultTimeout : _params.timeout;
	if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
		throw new Error("Invalid timeout: must be a finite number of seconds");
	}
	if (timeoutSec > MAX_TIMEOUT_S) {
		throw new Error(`Invalid timeout: maximum is ${MAX_TIMEOUT_S} seconds`);
	}

	const outputDir = process.env[ENV_OUTPUT_DIR] || join(tmpdir(), "oppi-output");
	mkdirSync(outputDir, { recursive: true });
	const outPath = join(outputDir, `oppi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.log`);

	const shell = existsSync("/bin/bash") ? "/bin/bash" : "bash";
	const fd = openSync(outPath, "w");
	let child: ReturnType<typeof spawn>;
	try {
		child = spawn(shell, ["-c", command], {
			cwd,
			env: buildEnv(ctx),
			detached: true,
			stdio: ["ignore", fd, fd],
			windowsHide: true,
		});
	} finally {
		closeSync(fd);
	}
	const pid = child.pid;
	if (!pid) throw new Error("Failed to spawn shell: no pid");

	const startedAt = performance.now();
	let timedOut = false;
	let aborted = false;
	let timeoutTimer: NodeJS.Timeout | undefined;
	let killTimer: NodeJS.Timeout | undefined;
	let pollTimer: NodeJS.Timeout | undefined;

	const killGroup = (sig: NodeJS.Signals) => {
		try {
			process.kill(-pid, sig);
		} catch {
			try {
				process.kill(pid, sig);
			} catch {
				// Process already gone.
			}
		}
	};
	const onAbort = () => {
		aborted = true;
		killGroup("SIGKILL");
	};
	if (signal) {
		if (signal.aborted) onAbort();
		else signal.addEventListener("abort", onAbort, { once: true });
	}

	timeoutTimer = setTimeout(() => {
		timedOut = true;
		// SIGINT goes to the whole group: background jobs ignore it, the foreground stops.
		killGroup("SIGINT");
		killTimer = setTimeout(() => {
			// The shell itself is killed (not the group), so background jobs survive.
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// Already exited.
			}
		}, 2000);
		killTimer.unref?.();
	}, timeoutSec * 1000);

	if (onUpdate) {
		pollTimer = setInterval(() => {
			try {
				const snap = buildSnapshot(outPath, maxChars, 256 * 1024);
				onUpdate({
					content: [{ type: "text", text: snap.text }],
					details: snap.truncated ? { truncation: makeTruncation(snap), fullOutputPath: outPath } : undefined,
				});
			} catch {
				// The output file may not be readable yet.
			}
		}, 300);
		pollTimer.unref?.();
	}

	let exit: { code: number | null; sig: NodeJS.Signals | null };
	try {
		exit = await new Promise<{ code: number | null; sig: NodeJS.Signals | null }>((resolve, reject) => {
			child.once("error", reject);
			child.once("exit", (code, sig) => resolve({ code, sig }));
		});
	} finally {
		if (timeoutTimer) clearTimeout(timeoutTimer);
		if (killTimer) clearTimeout(killTimer);
		if (pollTimer) clearInterval(pollTimer);
		if (signal) signal.removeEventListener("abort", onAbort);
	}

	const signalNum = exit.sig ? ((osConstants.signals as Record<string, number>)[exit.sig] ?? 0) : 0;
	const exitCode = exit.code ?? (signalNum ? 128 + signalNum : 1);
	const wallTimeSeconds = Math.round((performance.now() - startedAt) / 100) / 10;

	const snap = buildSnapshot(outPath, maxChars, PREVIEW_READ_MAX_BYTES);
	const structured = readCapped(outPath, STRUCTURED_MAX_BYTES);
	const structuredContent = {
		output: structured.text,
		truncated: structured.omittedBytes > 0,
		...(structured.omittedBytes > 0 ? { full_output_path: outPath } : {}),
		exit_code: exitCode,
		wall_time_seconds: wallTimeSeconds,
	};
	const details = snap.truncated ? { truncation: makeTruncation(snap), fullOutputPath: outPath } : undefined;

	if (aborted) throw new Error(appendStatus(snap.text, "Command aborted"));
	if (timedOut) {
		throw new Error(
			appendStatus(
				snap.text,
				`Command timed out after ${timeoutSec} seconds (background jobs keep running). Pass a larger timeout or run long work in the background.`,
			),
		);
	}
	if (exitCode !== 0) {
		return {
			content: [{ type: "text", text: appendStatus(snap.text, `Command exited with code ${exitCode}`) }],
			details,
			structuredContent,
			isError: true,
		};
	}
	return {
		content: [{ type: "text", text: snap.text || "(no output)" }],
		details,
		structuredContent,
	};
}

function installEdit(pi: ExtensionAPI) {
	const base = createEditToolDefinition(process.cwd());
	pi.registerTool({
		...base,
		async execute(toolCallId: any, input: any, signal: any, onUpdate: any, ctx: any) {
			const result = await base.execute(toolCallId, input, signal, onUpdate, ctx);
			try {
				const diff = (result.details as { diff?: string } | undefined)?.diff;
				const first = result.content?.[0];
				if (diff && first && first.type === "text") {
					const clipped =
						diff.length > DIFF_MAX_CHARS ? `${diff.slice(0, DIFF_MAX_CHARS)}\n... (diff clipped)` : diff;
					result.content = [{ type: "text", text: `${first.text}\n\n${clipped}` }];
				}
			} catch {
				// Keep the original result; the edit already succeeded.
			}
			return result;
		},
	});
}

export default function oppiLite(pi: ExtensionAPI) {
	if (process.platform === "win32") return; // POSIX process-group behaviour only.

	const baseBash = createBashToolDefinition(process.cwd());
	// Reuse Pi's own bash schema and only update the timeout description in place.
	const timeoutProp = (baseBash.parameters as any)?.properties?.timeout;
	if (timeoutProp) timeoutProp.description = `Timeout in seconds (default ${DEFAULT_TIMEOUT_S}; $${ENV_TIMEOUT})`;
	pi.registerTool({
		...baseBash,
		description:
			"Execute a bash command in the current working directory. Returns stdout and stderr. " +
			`Output keeps the first 1/3 and last 2/3 of ${DEFAULT_MAX_CHARS} chars (line boundaries) when long; ` +
			"the full output is saved to a file named in the truncation marker. " +
			`Default timeout ${DEFAULT_TIMEOUT_S} s; pass a larger timeout for long commands. ` +
			"On timeout foreground work stops and background jobs keep running.",
		async execute(_toolCallId: any, params: any, signal: any, onUpdate: any, ctx: any) {
			return runBash(params, signal, onUpdate, ctx);
		},
	});

	installEdit(pi);
}
