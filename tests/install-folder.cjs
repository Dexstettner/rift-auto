/** @fileoverview Simulador local da API de pastas para cenários de instalação e retomada. */
const text = (s) => new TextEncoder().encode(s);
/** @returns {object} Diretório simulado com substituição atômica por arquivo. */
function folder() {
  const map = new Map([
      ["a.js", text("old")],
      ["manifest.json", text("original")]
    ]),
    writes = [];
  const dir = {
    name: "rift",
    map,
    writes,
    blocks: new Set(),
    async removeEntry(name) {
      map.delete(name);
    },
    async getFileHandle(name, opts) {
      if (!map.has(name)) {
        if (!opts?.create) throw new DOMException("missing", "NotFoundError");
        map.set(name, new Uint8Array());
      }
      return {
        getFile: async () => new Blob([map.get(name)]),
        createWritable: async () => {
          if (dir.blocks.has(name)) throw new DOMException("locked", "NoModificationAllowedError");
          let bytes;
          return {
            write: async (b) => {
              bytes = b;
            },
            close: async () => {
              map.set(name, bytes);
              writes.push(name);
            },
            abort: async () => {}
          };
        }
      };
    }
  };
  return dir;
}
module.exports = { folder };
