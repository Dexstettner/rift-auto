/** @fileoverview Pendências de campo. As marcações são locais, sem efeito na automação ou na publicação. */
export const checks = [
  [
    "edge",
    1,
    "Edge",
    "Carregue a pasta em modo desenvolvedor. Confira serviço, painel, escolha da aba principal e retomada após reiniciar."
  ],
  [
    "brave",
    1,
    "Brave",
    "Carregue a pasta e verifique permissões, acesso ao jogo e retomada com as proteções habituais."
  ],
  [
    "vivaldi",
    1,
    "Vivaldi",
    "Carregue a pasta, alterne abas, suspenda a aba de teste e confirme a retomada sem duplicar operações."
  ],
  [
    "post",
    1,
    "Escrita com resposta perdida",
    "Em ambiente de teste, interrompa a resposta de uma operação. Confirme no histórico que o bot aguarda uma leitura nova e não repete o POST automaticamente."
  ],
  [
    "legacy",
    1,
    "Migração da 5.1.0",
    "Exporte um backup e registre o ID da extensão e o total de eventos recentes. Atualize manualmente na mesma pasta. Compare ID, perfil ativo, escala, limites e histórico."
  ],
  [
    "resume",
    2,
    "Retomada após congelamento",
    "Com duas abas de teste, congele a principal durante uma pendência. A nova principal deve respeitar o prazo e ler o personagem antes de autorizar outra escrita."
  ],
  [
    "power",
    2,
    "Controle de energia",
    "No modo Prolongado, ative a proteção por 30 minutos. Teste o encerramento manual, a expiração e a perda da aba principal em tentativas separadas."
  ],
  [
    "hours",
    2,
    "Sessão real de 24 horas",
    "Registre memória, modo de energia, GPU, foco, erros, saldo e pausas no início e após 2, 6 e 24 horas. Compare os relatórios da sessão."
  ],
  [
    "permission",
    2,
    "Permissão opcional",
    "Recuse, conceda e revogue a permissão de energia. Confira o aviso, a liberação da proteção e o monitor em um navegador sem suporte."
  ],
  [
    "layout",
    3,
    "Layout, teclado e leitor de tela",
    "Confira Chrome, Opera GX e Firefox em 100%, 110% e 125%. Percorra os menus com Tab, Enter e Esc. Verifique foco, leitura de rótulos, avisos, tooltips e rolagem."
  ],
  [
    "report",
    3,
    "Relatório por navegador",
    "Registre navegador, versão, sistema, duração, descarte de abas, retomadas e limitações. Anexe evidências sem credenciais e identifique falhas abertas."
  ]
].map(([id, wave, title, guide]) => ({ id, wave, title, guide }));
/** @param {string} version Versão instalada. @param {Set<string>} done Itens conferidos.
 * @returns {string} Relatório sem dados de conta. */
export function report(version, done) {
  return [
    "# Aceite local · Rift Auto " + version,
    "",
    ...checks.map((c) => "- [" + (done.has(c.id) ? "x" : " ") + "] Onda " + c.wave + " · " + c.title)
  ].join("\n");
}
