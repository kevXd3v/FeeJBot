import { GrokBotExportError, readRakazoBotExport, textHash } from "@rakazo/core";

// A large export is parsed off the page; only what an import uses is sent back.
globalThis.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const text = await file.text();
    // Known by its name and whole text, so choosing it again keeps its import key.
    const exported = readRakazoBotExport(text);
    globalThis.postMessage({ result: { id: `${file.name}\n${textHash(text)}`, exported } });
  } catch (error) {
    globalThis.postMessage({ error: error instanceof GrokBotExportError ? error.code : null });
  }
};
