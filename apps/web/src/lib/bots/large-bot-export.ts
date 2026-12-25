import type { GrokBotExportErrorCode } from "@rakazo/core";
import { GrokBotExportError, withAbort } from "@rakazo/core";
import type { RakazoExportRead } from "./bot-export-reader";

export type BotExportReply =
  | { result: RakazoExportRead }
  | { error: GrokBotExportErrorCode | null };

/** Only the trimmed bot setup comes back to the UI thread. */
export async function readLargeBotExport(
  file: File,
  signal: AbortSignal,
): Promise<RakazoExportRead> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./bot-export.worker.ts", import.meta.url), { type: "module" });
  try {
    const parsed = new Promise<RakazoExportRead>((resolve, reject) => {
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
