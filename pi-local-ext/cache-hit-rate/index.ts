/**
 * cache-hit-rate — 底栏常驻「缓存 87%」+ /cache 明细
 *
 * 口径与 pi 官方 cache-stats 一致：
 *   命中率 = ΣcacheRead / Σ(input + cacheRead + cacheWrite)
 * 即「本次提示词里，从缓存读到的部分占全部提示词的比例」。
 * 分母为 0（还没发过请求）或模型/中转不回报 usage.cacheRead 时不显示，不占位。
 *
 * 数据源：ctx.sessionManager.getEntries()（与 sol-pi-stats 同源的思想，
 * 但 entries 在内存里，直接累计，不读文件、不加缓存）。
 * 事件驱动、无定时器；异常静默（ctx 在会话重载后会 stale）。
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const KEY = "cache-rate";

type Totals = { input: number; cacheRead: number; cacheWrite: number; cost: number; turns: number };

function collect(ctx: any): Totals | null {
	try {
		const entries = ctx?.sessionManager?.getEntries?.();
		if (!Array.isArray(entries)) return null;
		const t: Totals = { input: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 };
		for (const entry of entries) {
			if (entry?.type !== "message") continue;
			const message = entry.message;
			if (message?.role !== "assistant") continue;
			const usage = message.usage;
			if (!usage) continue;
			t.input += Math.max(0, Number(usage.input) || 0);
			t.cacheRead += Math.max(0, Number(usage.cacheRead) || 0);
			t.cacheWrite += Math.max(0, Number(usage.cacheWrite) || 0);
			t.cost += Math.max(0, Number(usage.cost?.total) || 0);
			t.turns += 1;
		}
		return t;
	} catch {
		return null;
	}
}

function hitRate(t: Totals | null): number | null {
	if (!t) return null;
	const prompt = t.input + t.cacheRead + t.cacheWrite;
	if (prompt <= 0) return null;
	return (t.cacheRead / prompt) * 100;
}

function statusText(t: Totals | null): string {
	const rate = hitRate(t);
	if (rate === null) return "";
	// 2026-09-30：「· 」分隔前缀，与 OV / sol-pi 统一底栏格式
	return `· 缓存 ${rate >= 99.95 ? "100" : rate.toFixed(1).replace(/\.0$/, "")}%`;
}

function detailText(t: Totals | null): string {
	const rate = hitRate(t);
	if (rate === null) return "缓存率：还没有有效请求（或当前模型不回报用量）";
	const prompt = t!.input + t!.cacheRead + t!.cacheWrite;
	const lines = [
		"【本会话缓存命中率】",
		`  命中率 ${rate.toFixed(1)}% = 缓存读取 ${t!.cacheRead.toLocaleString("en-US")} / 提示词合计 ${prompt.toLocaleString("en-US")} tokens`,
		`  未命中（全价输入）${t!.input.toLocaleString("en-US")} · 写入缓存 ${t!.cacheWrite.toLocaleString("en-US")}`,
		`  请求 ${t!.turns} 次 · 累计花费 $${t!.cost.toFixed(4)}`,
		"  口径：命中读取 ÷ (未命中输入 + 命中读取 + 写入缓存)，与 pi 官方 cache-stats 一致",
	];
	return lines.join("\n");
}

export default function (pi: ExtensionAPI) {
	const render = (ctx: any) => {
		try {
			const text = statusText(collect(ctx));
			ctx.ui.setStatus(KEY, text || undefined);
		} catch {
			/* ctx stale 或 API 形状变化：下个事件再试 */
		}
	};

	pi.on("session_start", (_event: any, ctx: any) => render(ctx));
	pi.on("turn_start", (_event: any, ctx: any) => render(ctx));
	pi.on("turn_end", (_event: any, ctx: any) => render(ctx));

	pi.registerCommand("cache", {
		description: "查看本会话缓存命中率明细",
		handler: (_args: any, ctx: any) => {
			try {
				ctx.ui.notify(detailText(collect(ctx)), "info");
			} catch {
				/* ctx 失效则静默 */
			}
		},
	});
}
