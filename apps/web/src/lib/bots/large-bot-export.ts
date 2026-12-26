import type { RakazoBotImport } from "@rakazo/contracts";
import type { GrokBotExportErrorCode } from "@rakazo/core";
import { GrokBotExportError, withAbort } from "@rakazo/core";

/** What one export file may hold on this device unless the server allows administrators more. */
export const DEFAULT_RAKAZO_EXPORT_MAX_BYTES = 64 * 1024 * 1024;

export type ParsedBotExport = { id: string; exported: RakazoBotImport };
type BotExportReply = { result: ParsedBotExport } | { error: GrokBotExportErrorCode | null };

/** Parses a large export off the page, so only what the import uses reaches the UI thread. */
export async function readLargeBotExport(
  file: File,
  signal: AbortSignal,
): Promise<ParsedBotExport> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./bot-export.worker.ts", import.meta.url), { type: "module" });
  try {
    const parsed = new Promise<ParsedBotExport>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<BotExportReply>) => {
        if ("result" in data) resolve(data.result);
        else
          reject(data.error ? new GrokBotExportError(data.error) : new Error("Unreadable export"));
      };
      worker.onerror = worker.onmessageerror = () => reject(new Error("Could not read the export"));
      worker.postMessage(file);
    });
    return await withAbort(parsed, signal);
  } finally {
    worker.terminate();
  }
}
