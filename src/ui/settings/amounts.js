/** @fileoverview Quantidades inteiras com sufixo decimal e sem arredondamento. */
(() => {
  const digits = { k: 3, m: 6, b: 9 };
  /** @param {string} raw Quantidade digitada. @param {number} max Limite original.
   * @returns {number|null} Inteiro exato ou null para entrada inválida. */
  function parse(raw, max) {
    const match = /^(\d+)(?:[,.](\d+))?\s*([kmb])?$/i.exec(raw.trim());
    if (!match) return null;
    const [, whole, frac = "", unit = ""] = match;
    const scale = digits[unit.toLowerCase()] || 0;
    if (frac.length > scale) return null;
    const n = Number(whole + frac.padEnd(scale, "0"));
    return Number.isSafeInteger(n) && n <= max ? n : null;
  }
  /** @param {number} n Recurso inteiro. @returns {string} Forma curta reversível. */
  function format(n) {
    for (const [suffix, power] of Object.entries(digits).reverse()) {
      const base = 10 ** power;
      if (n >= base && n % (base / 100) === 0)
        return String(n / base).replace(".", ",") + suffix.toUpperCase();
    }
    return String(n);
  }
  globalThis.RiftAmounts = { parse, format };
})();
