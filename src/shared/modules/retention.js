import { DAY } from "./history-schema.js";
/** Lê apenas o sufixo novo de uma janela. Uma inclusão atrasada,
 * limpeza ou troca de período exige reconstruir o conjunto.
 * @param {IDBObjectStore} store Eventos e metadados na mesma transação.
 * @param {object} cache Estado privado desta leitura do painel.
 * @param {number} cutoff Limite inferior exclusivo.
 * @param {number} hours Janela selecionada.
 * @returns {Function} Obtém os dados após a confirmação da leitura.
 */
function readPanel(store, cache, cutoff, hours) {
  const marker = store.get("last-clear");
  let read,
    base = [],
    meta;
  marker.onsuccess = () => {
    meta = marker.result ?? {};
    const reuse =
      cache.hours === hours &&
      cache.cutoff <= cutoff &&
      cache.generation === meta.generation &&
      cache.clearedAt === meta.clearedAt;
    if (reuse) {
      base = cache.rows;
      let i = 0;
      while (i < base.length && base[i].at <= cutoff) i++;
      if (i) base = base.slice(i);
      if (cache.latest === meta.latest) return;
      if (base.length && base.at(-1).at !== cache.latest) base = [];
    }
    const after = Math.max(cutoff, base.at(-1)?.at ?? cutoff);
    read = store.index("at").getAll(IDBKeyRange.lowerBound(after, true));
  };
  return () => {
    const rows = read ? (base.length ? base.concat(read.result) : read.result) : base;
    Object.assign(cache, {
      rows,
      cutoff,
      hours,
      latest: meta.latest,
      generation: meta.generation,
      clearedAt: meta.clearedAt,
      duplicates: meta.duplicates ?? 0
    });
    return rows;
  };
}

/** Grava somente a primeira entrega de uma chave e contabiliza reenvios.
 * @param {IDBObjectStore} store Armazenamento transacional.
 * @param {object} row Evento normalizado.
 * @param {string} [key] Identificador estável da entrega.
 */
function append(store, row, key) {
  const marker = store.get("last-clear");
  marker.onsuccess = () => {
    const meta = marker.result ?? {};
    if (row.at <= meta.clearedAt) return;
    const commit = (duplicate) => {
      if (duplicate) meta.duplicates = (meta.duplicates ?? 0) + 1;
      else {
        if (key) store.put(row, key);
        else store.add(row);
        // A primeira escrita também invalida o cache herdado da 3.6.8.
        if (meta.latest === undefined || row.at <= meta.latest) meta.generation = (meta.generation ?? 0) + 1;
        meta.latest = Math.max(meta.latest ?? 0, row.at);
      }
      store.put(meta, "last-clear");
    };
    if (!key) return commit(false);
    const previous = store.get(key);
    previous.onsuccess = () => commit(previous.result !== undefined);
  };
}

let connection;
/** @returns {Promise<IDBDatabase>} Banco privado da origem da extensão. */
function open() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const req = indexedDB.open("rift-auto-history", 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("calls", { autoIncrement: true }).createIndex("at", "at");
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          connection = null;
        };
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        connection = null;
        reject(req.error);
      };
    });
  return connection;
}
/** @param {string} action Operação local. @param {object} [row] Evento normalizado ou cache opcional da leitura.
 * @param {string} [key] Chave estável para reenvio do mesmo evento.
 * @param {number} hours Janela da consulta em horas.
 * @returns {Promise<object[]|undefined>} Leituras sempre excluem registros vencidos. */
async function transact(action, row, key, hours = 24) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("calls", action === "read" ? "readonly" : "readwrite");
    const store = tx.objectStore("calls"),
      index = store.index("at"),
      cutoff = Date.now() - (action === "read" ? hours * 3600000 : 7 * DAY);
    let read, finish;
    if (action === "read" && row) finish = readPanel(store, row, cutoff, hours);
    else if (action === "read") read = index.getAll(IDBKeyRange.lowerBound(cutoff, true));
    else if (action === "clear") {
      // Sem o campo "at", o marcador fica fora do índice de eventos.
      store.clear();
      store.put({ clearedAt: Date.now() }, "last-clear");
    } else if (action === "append") {
      append(store, row, key);
    } else if (action === "expire") {
      const cursor = index.openCursor(IDBKeyRange.upperBound(cutoff));
      cursor.onsuccess = () => {
        if (cursor.result) {
          cursor.result.delete();
          cursor.result.continue();
        }
      };
    }
    tx.oncomplete = () => resolve(finish ? finish() : read?.result);
    tx.onabort = () => reject(tx.error || Error("Histórico indisponível"));
  });
}
export { transact };
