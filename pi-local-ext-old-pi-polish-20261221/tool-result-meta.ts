// tool-result-meta: tell the model whether a bash/read result is complete.
//
// pi's bash/read tools print a truncation notice only when output was cut
// (`[Showing lines X-Y of Z...]`). Complete output carries no such signal,
// so a very long single line (minified JS/JSON) reads like a cut dump and
// the model re-reads it with extra commands. Append one factual footer
// when a result is large or has a long line; never rewrite the content.

const LONG_LINE_BYTES = 500;
const LARGE_OUTPUT_BYTES = 8192;

type TextBlock = { type?: string; text?: string };

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) =>
        b && typeof b === "object" && (b as TextBlock).type === "text" && typeof (b as TextBlock).text === "string"
          ? (b as TextBlock).text!
          : "",
      )
      .join("\n");
  }
  if (content && typeof content === "object" && typeof (content as TextBlock).text === "string") {
    return (content as TextBlock).text!;
  }
  return "";
}

export function completenessFooter(text: string, truncated: boolean): string | null {
  if (truncated) return null;
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = body === "" ? [] : body.split("\n");
  const totalBytes = Buffer.byteLength(text, "utf8");
  let maxBytes = 0;
  let maxLine = 0;
  for (let i = 0; i < lines.length; i++) {
    const n = Buffer.byteLength(lines[i], "utf8");
    if (n > maxBytes) {
      maxBytes = n;
      maxLine = i + 1;
    }
  }
  if (maxBytes <= LONG_LINE_BYTES && totalBytes <= LARGE_OUTPUT_BYTES) return null;
  const parts = [`输出完整：${lines.length} 行 / ${totalBytes} 字节，未截断`];
  if (maxBytes > LONG_LINE_BYTES) parts.push(`最长行第 ${maxLine} 行 ${maxBytes} 字节`);
  return `\n\n[${parts.join("；")}]`;
}

export default function (pi: any) {
  pi.on("tool_result", (event: any) => {
    if (event.parentToolCallId) return; // nested codemode call: keep raw result
    if (event.isError) return;
    if (event.toolName !== "bash" && event.toolName !== "read") return;
    const text = textOf(event.content);
    if (!text) return;
    const truncated = Boolean(event.details?.truncation?.truncated);
    const footer = completenessFooter(text, truncated);
    if (!footer) return;

    let newContent: unknown;
    if (Array.isArray(event.content)) {
      let lastText = -1;
      event.content.forEach((b: any, i: number) => {
        if (b && typeof b === "object" && b.type === "text" && typeof b.text === "string") lastText = i;
      });
      if (lastText < 0) return;
      newContent = event.content.map((b: any, i: number) =>
        i === lastText ? { ...b, text: b.text + footer } : b,
      );
    } else {
      newContent = [{ type: "text", text: text + footer }];
    }

    const patch: any = { content: newContent };
    if (event.structuredContent !== undefined) patch.structuredContent = event.structuredContent;
    return patch;
  });
}
