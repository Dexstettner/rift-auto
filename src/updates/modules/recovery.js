import { identity, decoder, limit, U } from "./archive.js";
import { hash } from "./download.js";
/** @param {FileSystemDirectoryHandle} dir Diretório autorizado. @param {string} name Arquivo local.
 * @returns {Promise<Uint8Array|null>} Conteúdo anterior ou ausência. */
async function read(dir, name) {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    if (file.size > limit) throw Error("Arquivo local grande demais para o backup.");
    return new Uint8Array(await file.arrayBuffer());
  } catch (e) {
    if (e.name === "NotFoundError") return null;
    throw e;
  }
}
/** @param {FileSystemDirectoryHandle} dir Pasta escolhida. @param {object} current Manifesto em execução. */
async function verifyFolder(dir, current) {
  const bytes = await read(dir, "manifest.json");
  if (!bytes) throw Error("Selecione a pasta da extensão que contém manifest.json.");
  identity(JSON.parse(decoder.decode(bytes)), current, U.installed(current));
  for (const name of ["background.js", "settings.html", "page-hook.js"])
    if (!(await read(dir, name))) throw Error("A pasta escolhida não contém a instalação completa.");
}
/** @param {FileSystemDirectoryHandle} dir Pasta de destino. @param {string} name Nome seguro.
 * @param {Uint8Array} bytes Conteúdo. Fecha a escrita e confere o resultado no disco. */
async function write(dir, name, bytes) {
  const handle = await dir.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes);
    await stream.close();
  } catch (e) {
    try {
      await stream.abort();
    } catch {}
    throw e;
  }
  const saved = await read(dir, name);
  if (!saved || (await hash(saved)) !== (await hash(bytes))) throw Error("Falha ao verificar " + name + ".");
}
/** @param {object} backup Cópia persistente e pasta original.
 * @returns {Promise<string[]>} Nomes ainda pendentes de recuperação. */
async function restore(backup) {
  const failed = [];
  for (const { name, before, after } of backup.entries) {
    try {
      const found = await read(backup.dir, name);
      if (!found && !before) continue;
      const digest = found && (await hash(found));
      if (before && digest === (await hash(before))) continue;
      if (found && (before || found.length) && digest !== after)
        throw Error("Arquivo alterado por outro processo.");
      if (before) await write(backup.dir, name, before);
      else await backup.dir.removeEntry(name);
    } catch {
      failed.push(name);
    }
  }
  return failed;
}
/** @param {object} job Pasta, versão, arquivos, persistência e callbacks da interface.
 * Mantém o manifesto por último e só retorna sucesso depois de reler todos os arquivos. */
async function apply({ dir, files, version, save, report }) {
  const entries = [];
  const expected = new Map();
  let size = 0;
  for (const name of [...Object.keys(files).filter((n) => n !== "manifest.json"), "manifest.json"]) {
    const before = await read(dir, name),
      after = await hash(files[name]);
    expected.set(name, after);
    if (before && (await hash(before)) === after) continue;
    size += before?.length || 0;
    if (size > limit * 3) throw Error("A cópia local excede o limite de segurança.");
    entries.push({ name, before, after });
  }
  if (entries.at(-1)?.name !== "manifest.json") throw Error("A pasta mudou durante a instalação.");
  const backup = { dir, entries, version };
  await save(backup);
  let attempted = 0;
  try {
    for (const [i, { name, before }] of entries.entries()) {
      report(50 + Math.floor((48 * i) / entries.length), "Gravando " + name + "…");
      if (name === "manifest.json") {
        // A pasta pode ter mudado desde a cópia, inclusive em arquivos antes idênticos.
        for (const [file, digest] of expected) {
          if (file === name) continue;
          const actual = await read(dir, file);
          if (!actual || (await hash(actual)) !== digest)
            throw Error("Arquivo divergente antes de concluir: " + file);
        }
      }
      const current = await read(dir, name);
      if (before ? !current || (await hash(current)) !== (await hash(before)) : current !== null)
        throw Error("Arquivo alterado durante a instalação: " + name);
      attempted = i + 1;
      await write(dir, name, files[name]);
    }
    await save(null);
  } catch (error) {
    report(50, "Restaurando a versão anterior…");
    const touched = { ...backup, entries: entries.slice(0, attempted) };
    const failed = await restore(touched);
    if (failed.length) {
      await save(touched);
      throw Error(
        "Recuperação pendente em " +
          failed.join(", ") +
          ". Desbloqueie os arquivos e clique em Recuperar instalação."
      );
    }
    await save(null);
    throw error;
  }
}
export { verifyFolder, apply, restore };
