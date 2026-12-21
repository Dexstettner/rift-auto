/** @fileoverview Roteiro do painel, versão e pendências do repositório. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { checks, report } = require("../src/ui/debug/modules/acceptance.js");
const { markdown } = require("../scripts/acceptance.cjs");
const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8").replaceAll("\r\n", "\n");
test("roteiro do painel e ACEITE.md correspondem às pendências consolidadas das três ondas", () => {
  assert.equal(read("ACEITE.md"), markdown());
  assert.equal(new Set(checks.map((c) => c.id)).size, checks.length);
  const roadmap = read("ROADMAP.md").split("## 18. Roadmap em ondas")[1].split("## 19.")[0];
  const waves = roadmap.split(/^### Onda /m).slice(1);
  assert.equal(waves.length, 3);
  for (const [index, wave] of waves.entries()) {
    const sections = wave
      .split(/^#### /m)
      .slice(1)
      .filter((s) => !s.split("\n")[0].includes("beta."));
    const count = sections.join("\n").match(/^- \[ \]/gm)?.length ?? 0;
    assert.equal(checks.filter((c) => c.wave === index + 1).length, count, "Onda " + (index + 1));
  }
});
test("relatório inclui somente os itens do roteiro e a versão", () => {
  const done = new Set(["edge", "campo-externo"]);
  const text = report("teste", done);
  assert.equal(text.match(/^- \[x\]/gm).length, 1);
  assert.match(text, /\[x\] Onda 1 · Edge/);
  assert.doesNotMatch(text, /campo-externo/);
});
