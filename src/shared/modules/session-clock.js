/** @fileoverview O relógio é opcional em navegadores sem armazenamento de sessão. */
/** @typedef {{session?: {get: (key:string) => Promise<{riftStartedAt?:unknown}>}}} SessionStorageApi */
/** @param {SessionStorageApi} storage Áreas do navegador. @returns {Promise<number>} Início confirmado ou zero. */
export async function sessionStart(storage) {
  try {
    const data = await storage.session?.get("riftStartedAt");
    return typeof data?.riftStartedAt === "number" && Number.isFinite(data.riftStartedAt)
      ? data.riftStartedAt
      : 0;
  } catch {
    return 0;
  }
}
