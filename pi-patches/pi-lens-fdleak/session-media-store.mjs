import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const MEDIA_DIRECTORY = "session-media";
const BLOB_DIRECTORY = "blobs";

function blobRoot(sessionManager) {
    return join(dirname(dirname(sessionManager.getSessionDir())), MEDIA_DIRECTORY, BLOB_DIRECTORY, "sha256");
}

/**
 * Stores tool-result image bytes once and returns session-safe references.
 * A failed write leaves the original image block unchanged so the tool result remains usable.
 */
export function externalizeToolResultImages(content, sessionManager) {
    if (!Array.isArray(content) || !content.some((block) => block?.type === "image" && typeof block.data === "string" && block.data.length > 0)) {
        return content;
    }
    const root = blobRoot(sessionManager);
    const normalized = [];
    let changed = false;
    for (const block of content) {
        if (block?.type !== "image" || typeof block.data !== "string" || block.data.length === 0) {
            normalized.push(block);
            continue;
        }
        try {
            const bytes = Buffer.from(block.data, "base64");
            const digest = createHash("sha256").update(bytes).digest("hex");
            const target = join(root, digest);
            mkdirSync(root, { recursive: true });
            if (!existsSync(target)) {
                const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
                writeFileSync(temporary, bytes, { flag: "wx" });
                renameSync(temporary, target);
            }
            normalized.push({
                ...block,
                data: "",
                mediaFile: target,
                digest: `sha256:${digest}`,
                size: bytes.length,
            });
            changed = true;
        }
        catch {
            normalized.push(block);
        }
    }
    return changed ? normalized : content;
}
