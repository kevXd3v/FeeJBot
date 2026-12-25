import { AGENT_IMPORT_MAX_RAW_EXPORT_BYTES } from "@rakazo/contracts";
import { GrokBotExportError } from "@rakazo/core";
import { readRakazoExportFile } from "./bot-export-reader";
import type { BotExportReply } from "./large-bot-export";

globalThis.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    if (file.size > AGENT_IMPORT_MAX_RAW_EXPORT_BYTES) throw new GrokBotExportError("too_large");
    globalThis.postMessage({ result: await readRakazoExportFile(file) } satisfies BotExportReply);
  } catch (error) {
    globalThis.postMessage({
      error: error instanceof GrokBotExportError ? error.code : null,
    } satisfies BotExportReply);
  }
};
