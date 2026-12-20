/** @fileoverview Revisões imutáveis. Somente as chaves publicadas pelo escritor são visíveis. */
const day = 86400000;
export const available = () => typeof globalThis.indexedDB?.open === "function";
/** @param {string} mode Acesso ao banco. @param {Function} operation Trabalho síncrono na transação.
 * @returns {Promise<unknown>} Resultado disponível somente após commit. */
function transact(mode, operation) {
  return new Promise((resolve, reject) => {
    const open = globalThis.indexedDB.open("rift-profile-revisions", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("versions");
    open.onerror = () => reject(open.error);
    let blocked = false;
    open.onblocked = () => {
      blocked = true;
      reject(Error("Feche as outras páginas da extensão e tente novamente."));
    };
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) {
        db.close();
        return;
      }
      try {
        const tx = db.transaction("versions", mode);
        let result;
        tx.oncomplete = () => resolve(result?.result);
        tx.onabort = () => reject(tx.error || Error("Histórico indisponível."));
        try {
          result = operation(tx.objectStore("versions"));
        } catch (error) {
          tx.abort();
          reject(error);
        }
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}
/** @param {object} entry Referência publicada. @param {number} [now] Relógio. @returns {boolean} Dentro do prazo. */
export function retained(entry, now = Date.now()) {
  return (
    (!entry.expires || entry.expires > now) && entry.at > now - day * (entry.kind === "Exclusão" ? 7 : 30)
  );
}
/** @param {object} journal Índice publicado pelo escritor único. @param {object} projection Cópia local.
 * @returns {Promise<object>} Última versão confirmada, com recuperação pela projeção em caso de limpeza do banco. */
export async function committedBook(journal, projection) {
  if (!journal.head || !available()) return projection;
  return (await transact("readonly", (s) => s.get(journal.head))) ?? projection;
}
/** @param {object} entry Versão selecionada. @returns {Promise<object>} Perfil anterior. */
export async function previous(entry) {
  if (!retained(entry)) throw Error("A versão expirou.");
  if (!entry.item && !available()) throw Error("O histórico requer acesso ao IndexedDB.");
  const item = entry.item ?? (await transact("readonly", (s) => s.get(entry.key)));
  if (!item || item.id !== entry.id) throw Error("Versão indisponível. Atualize o histórico.");
  return globalThis.structuredClone(item);
}
/** @param {object} old Último índice confirmado. @param {object[]} changes Alterações.
 * @param {object} book Estado projetado. @param {number} revision Revisão local.
 * @returns {Promise<object>} Índice que deve ser publicado junto com as preferências. */
export async function stage(old, changes, book, revision) {
  const now = Date.now(),
    disk = available(),
    entries = old.entries.filter((e) => retained(e, now));
  const nonce = disk ? globalThis.crypto.randomUUID() : String(revision);
  const writes = [];
  for (const { item, kind } of changes) {
    if (kind === "Exclusão") {
      for (let i = entries.length - 1; i >= 0; i--)
        if (entries[i].id === item.id) entries[i] = { ...entries[i], expires: now + 7 * day };
    }
    const last = entries.find((e) => e.id === item.id);
    if (kind === "Edição" && last?.kind === kind && now - last.at < 5000) continue;
    const key = nonce + ":" + item.id;
    entries.unshift({
      key,
      id: item.id,
      name: item.name,
      kind,
      at: now,
      revision,
      ...(disk ? {} : { item })
    });
    writes.push([key, item]);
  }
  const counts = new Map();
  const index = entries
    .filter((e) => {
      const count = (counts.get(e.id) || 0) + 1;
      counts.set(e.id, count);
      return count <= 30;
    })
    .slice(0, disk ? 1200 : 30);
  if (!disk) return { entries: index };
  const head = nonce + ":current";
  writes.push([head, book]);
  // A versão publicada permanece íntegra se a gravação local falhar.
  const keep = new Set([old.head, ...old.entries.map((e) => e.key)]);
  await transact("readwrite", (store) => {
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      for (const key of keys.result) if (!keep.has(key)) store.delete(key);
    };
    for (const [key, value] of writes) store.add(value, key);
  });
  return { head, entries: index };
}
