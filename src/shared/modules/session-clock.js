/** @fileoverview O relógio é opcional em navegadores sem armazenamento de sessão. */
/** @param {object} storage Áreas do navegador. @returns {Promise<number>} Início confirmado ou zero. */
export async function sessionStart(storage) {
  try {
    const data = await storage.session?.get("riftStartedAt");
    return Number.isFinite(data?.riftStartedAt) ? data.riftStartedAt : 0;
  } catch {
    return 0;
  }
}
