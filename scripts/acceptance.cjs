/** @fileoverview Publica o mesmo roteiro do painel no terminal e na raiz do repositório. */
const fs = require("node:fs");
const path = require("node:path");
const { checks } = require("../src/ui/debug/modules/acceptance.js");
const version = require("../package.json").version;
/** @returns {string} Roteiro manual sem resultados de usuários. */
function markdown() {
  const rows = [
    "# Aceite do Rift Auto · " + version,
    "",
    "Abra **Debug e diagnóstico → Aceite da versão**. Marque os testes realizados, filtre por **Só pendentes** e use **Copiar relatório**. Cada navegador e versão guarda seu próprio progresso. O aceite oficial depende da revisão das evidências no [roadmap](ROADMAP.md#ondas).",
    "",
    "Comece pela sessão de 24 horas e use outro perfil de navegador para as interrupções. Antes de migrar, exporte os dados e confira a assinatura do ZIP conforme o [guia de publicação](docs/RELEASE.md). Use dados de teste e evite operações com recursos reais.",
    ""
  ];
  for (const wave of [1, 2, 3]) {
    rows.push(
      "## Onda " +
        wave +
        " · " +
        ["", "Estabilidade e compatibilidade", "Perfis e resiliência", "Interface e entrega"][wave],
      ""
    );
    for (const c of checks.filter((c) => c.wave === wave))
      rows.push("- [ ] **" + c.title + "** — " + c.guide);
    rows.push("");
  }
  rows.push(
    "## Evidências para o aceite",
    "",
    "Registre data, versão da extensão, navegador e versão, sistema, resultado esperado e observado, falha reproduzível e arquivo de evidência. Remova tokens, identificadores e dados da conta.",
    "",
    "| Hora | Memória | GPU e foco | Pausas e descartes | Erros e saldo |",
    "|---|---|---|---|---|",
    "| 0 h | | | | |",
    "| 2 h | | | | |",
    "| 6 h | | | | |",
    "| 24 h | | | | |",
    "",
    "[Instalação](docs/INSTALLATION.md) · [Navegadores](docs/COMPATIBILITY.md) · [Testes](docs/TESTING.md) · [Ensaio real](docs/TROUBLESHOOTING.md)",
    ""
  );
  return rows.join("\n");
}
if (require.main === module) {
  if (process.argv.includes("--write")) fs.writeFileSync(path.resolve(__dirname, "../ACEITE.md"), markdown());
  else console.log(markdown());
}
module.exports = { markdown };
