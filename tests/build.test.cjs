/** @fileoverview Verifica a montagem do pacote distribuído sem depender de caminhos do sistema. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { collect, emit } = require("../scripts/build.cjs");

/** @param {object} t Contexto do teste. @returns {string} Raiz temporária para os módulos. */
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rift-build-"));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  for (const sub of ["ui", "shared"]) fs.mkdirSync(path.join(dir, sub));
  return dir;
}

test("build rejeita colisões entre pastas inclusive no Windows", (t) => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, "ui", "panel.js"), "");
  fs.writeFileSync(path.join(dir, "shared", "Panel.js"), "");
  assert.throws(() => collect(dir), /Nome duplicado/);
});

test("build bloqueia nomes reservados e extensões incompatíveis", (t) => {
  const dir = fixture(t);
  for (const name of ["CON.js", "extras.zip", "helper.min.js"]) {
    if (process.platform === "win32" && name === "CON.js") continue;
    const file = path.join(dir, "ui", name);
    fs.writeFileSync(file, "");
    assert.throws(() => collect(dir), /incompatível/);
    fs.unlinkSync(file);
  }
});

test("build reproduz os arquivos públicos sem subpastas, módulos soltos ou resíduos", (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "rift-emit-"));
  t.after(() => fs.rmSync(out, { force: true, recursive: true }));
  const files = collect(path.resolve(__dirname, "../src"));
  const dir = path.resolve(__dirname, "../dist/extension");
  assert.deepEqual(fs.readdirSync(dir).sort(), [...files.keys()].sort());
  emit(files, out);
  for (const [name, source] of files) {
    const original = fs.readFileSync(source),
      built = fs.readFileSync(path.join(dir, name));
    if (name.endsWith(".js") && /^import\s/m.test(original.toString())) {
      assert.doesNotMatch(built.toString(), /^\s*(?:import|export)\s/m);
      assert.deepEqual(built, fs.readFileSync(path.join(out, name)), name);
    } else assert.deepEqual(built, original, name);
  }
});
