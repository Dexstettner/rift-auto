/** @fileoverview Legenda compartilhada entre a visão geral, a energia e o diagnóstico. */
const groups = [
  [
    "ok",
    "Duelos ativos · Aguardando recarga do duelo",
    "A arena executa ciclos próprios. A espera pela energia ou por adversários é normal."
  ],
  [
    "ok",
    "Principal · Normal",
    "A principal executa as automações. Normal indica que a última verificação não detectou atrasos."
  ],
  [
    "idle",
    "Observadora · Ociosa",
    "Uma observadora aguarda o controle. Uma aba ociosa não precisa consultar o personagem agora."
  ],
  [
    "idle",
    "Bot desligado · Jogo fechado",
    "Ligue o bot e mantenha uma aba do jogo aberta para executar as automações."
  ],
  [
    "idle",
    "Aguardando verificação · Aguardando executora · Transferência de controle",
    "O monitor aguarda a próxima amostra ou a escolha da aba principal."
  ],
  [
    "warn",
    "Atraso leve · Atraso elevado · Verificação atrasada",
    "O temporizador atrasou mais de 5 ou 15 segundos, ou a amostra do monitor perdeu a validade."
  ],
  [
    "warn",
    "Possível limitação de temporizadores",
    "Houve pelo menos dois atrasos acima de 40 segundos. Confira a economia de energia do navegador."
  ],
  [
    "warn",
    "Recuperando leitura · Reconciliando operação",
    "Após 90 segundos sem dados ou uma ação pendente, o bot consulta o personagem. A última recuperação só registra uma leitura aceita ou uma reconciliação concluída."
  ],
  [
    "warn",
    "Limite da API · Falha de rede ou servidor",
    "Aguarde o intervalo de recuperação antes de repetir a operação."
  ],
  ["warn", "Aguardando autenticação", "Entre no jogo para liberar a execução."],
  [
    "error",
    "Suspensa · Aba congelada · Aba descartada",
    "O navegador interrompeu a aba. Abra-a novamente e confira a proteção contra descarte."
  ],
  ["error", "Sem conexão · Sessão expirada", "Confira a rede e entre novamente no jogo."],
  [
    "error",
    "Sem resposta da extensão · Intervenção necessária",
    "A extensão não respondeu ou a leitura está parada há mais de cinco minutos. Confira a aba e recarregue o jogo."
  ],
  [
    "error",
    "Trava indisponível · Identificadores indisponíveis",
    "O navegador não oferece os recursos necessários para garantir uma única execução."
  ]
];
/** @param {HTMLElement} target Texto de estado. @param {string} status Nome da condição observada. */
export function tone(target, status) {
  if (target?.dataset)
    target.dataset.severity =
      groups.find(([, labels]) => labels.split(" · ").includes(status))?.[0] ?? "idle";
}
/** @param {HTMLElement} target Área ao lado da leitura de estado. */
export function legend(target) {
  if (!target?.after) return;
  const details = document.createElement("details"),
    summary = document.createElement("summary");
  details.className = "statusGuide";
  summary.textContent = "Como interpretar os estados da aba?";
  details.append(summary);
  for (const [level, labels, description] of groups) {
    const row = document.createElement("p"),
      title = document.createElement("strong");
    title.dataset.severity = level;
    title.textContent = labels;
    row.append(title, " — " + description);
    details.append(row);
  }
  target.after(details);
}
