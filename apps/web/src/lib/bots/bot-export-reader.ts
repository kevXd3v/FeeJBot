import { GROK_BOT_EXPORT_MAX_LENGTH } from "@rakazo/contracts";
import { GrokBotExportError, readRakazoBotExport, textHash } from "@rakazo/core";

export const DEFAULT_RAKAZO_EXPORT_MAX_BYTES = 64 * 1024 * 1024;

export async function readRakazoExportFile(file: File) {
  const text = await file.text();
  const exported = readRakazoBotExport(text);
  const content = JSON.stringify(exported);
  if (content.length > GROK_BOT_EXPORT_MAX_LENGTH) {
    throw new GrokBotExportError("too_large");
  }
  return {
    id: `${file.name}\n${textHash(text)}`,
    name: exported.bot.name.trim() || file.name,
    content,
  };
}

export type RakazoExportRead = Awaited<ReturnType<typeof readRakazoExportFile>>;
