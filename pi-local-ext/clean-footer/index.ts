/**
 * clean-footer — 自管底栏：只留有用的，MCP 提示彻底去掉
 *
 * 用户 2026-09-26 要求：MCP 提示不要、kev 提示放最前面、OV 只留入库。
 *
 * 原理：pi 的 ctx.ui.setFooter() 可以整体替换内置底栏，替换后
 * **内置那段（packages / MCP servers / disabled / ctx%）就不渲染了**。
 * 各扩展通过 ctx.ui.setStatus() 注册的文本，用 footerData.getExtensionStatuses()
 * 拿回来自己拼——所以 kev 和 OV 的显示不受影响，只是不再有 MCP 那行。
 *
 * 排序：kev 固定最前，其余（OV 入库、sol-pi 省量）按 key 字母序跟后。
 * 右侧放模型名（保留一个"我现在在用谁"的知觉，不要更多）。
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

/** 固定排最前的 key */
const FIRST = ["kev-think"];

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (ctx) => {
		ctx.ui.setFooter((tui, theme, footerData) => {
			// ReadonlyFooterDataProvider 只提供 onBranchChange（无 onModelChange / onExtensionStatusesChange），
			// 所以靠 pi 的事件来触发重画：模型切换、以及每轮开始（状态多半在轮内更新）。
			const unsubBranch = footerData.onBranchChange(() => tui.requestRender());
			const bump = () => tui.requestRender();
			const unsubModel = pi.on("model_select", bump);
			const unsubLevel = pi.on("thinking_level_select", bump);
			const unsubTurn = pi.on("turn_end", bump);

			return {
				dispose() {
					unsubBranch?.();
					unsubModel?.();
					unsubLevel?.();
					unsubTurn?.();
				},
				invalidate() {},
				render(width: number): string[] {
					const parts: { key: string; text: string }[] = [];
					try {
						// 类型是 ReadonlyMap<string,string>，不是数组
						const map = footerData.getExtensionStatuses();
						for (const [key, value] of map) {
							const text = String(value ?? "")
								.replace(/\r\n?/g, "\n")
								.split("\n")
								.map((l) => l.replace(/\t/g, " ").replace(/ +/g, " ").trim())
								.join(" ")
								.trim();
							if (text) parts.push({ key: String(key), text });
						}
					} catch {
						/* 拿不到就只显示模型名 */
					}

					// kev 最前，其余按 key 排序
					parts.sort((a, b) => {
						const ai = FIRST.indexOf(a.key);
						const bi = FIRST.indexOf(b.key);
						if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
						return a.key.localeCompare(b.key);
					});

					const left = theme.fg("dim", parts.map((p) => p.text).join("  ·  "));
					const right = theme.fg("dim", ctx.model?.id ?? "no-model");
					const pad = " ".repeat(Math.max(1, width - visibleWidth(left) - visibleWidth(right)));
					return [truncateToWidth(left + pad + right, width)];
				},
			};
		});
	});
}
