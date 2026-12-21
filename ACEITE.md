# Aceite do Rift Auto · 5.2.0-beta.22

Abra **Debug e diagnóstico → Aceite da versão**. Marque os testes realizados, filtre por **Só pendentes** e use **Copiar relatório**. Cada navegador e versão guarda seu próprio progresso. O aceite oficial depende da revisão das evidências no [roadmap](ROADMAP.md#ondas).

Comece pela sessão de 24 horas e use outro perfil de navegador para as interrupções. Antes de migrar, exporte os dados e confira a assinatura do ZIP conforme o [guia de publicação](docs/RELEASE.md). Use dados de teste e evite operações com recursos reais.

## Onda 1 · Estabilidade e compatibilidade

- [ ] **Edge** — Carregue a pasta em modo desenvolvedor. Confira serviço, painel, escolha da aba principal e retomada após reiniciar.
- [ ] **Brave** — Carregue a pasta e verifique permissões, acesso ao jogo e retomada com as proteções habituais.
- [ ] **Vivaldi** — Carregue a pasta, alterne abas, suspenda a aba de teste e confirme a retomada sem duplicar operações.
- [ ] **Escrita com resposta perdida** — Em ambiente de teste, interrompa a resposta de uma operação. Confirme no histórico que o bot aguarda uma leitura nova e não repete o POST automaticamente.
- [ ] **Migração da 5.1.0** — Exporte um backup e registre o ID da extensão e o total de eventos recentes. Atualize manualmente na mesma pasta. Compare ID, perfil ativo, escala, limites e histórico.

## Onda 2 · Perfis e resiliência

- [ ] **Retomada após congelamento** — Com duas abas de teste, congele a principal durante uma pendência. A nova principal deve respeitar o prazo e ler o personagem antes de autorizar outra escrita.
- [ ] **Controle de energia** — No modo Prolongado, ative a proteção por 30 minutos. Teste o encerramento manual, a expiração e a perda da aba principal em tentativas separadas.
- [ ] **Sessão real de 24 horas** — Registre memória, modo de energia, GPU, foco, erros, saldo e pausas no início e após 2, 6 e 24 horas. Compare os relatórios da sessão.
- [ ] **Permissão opcional** — Recuse, conceda e revogue a permissão de energia. Confira o aviso, a liberação da proteção e o monitor em um navegador sem suporte.

## Onda 3 · Interface e entrega

- [ ] **Layout, teclado e leitor de tela** — Confira Chrome, Opera GX e Firefox em 100%, 110% e 125%. Percorra os menus com Tab, Enter e Esc. Verifique foco, leitura de rótulos, avisos, tooltips e rolagem.
- [ ] **Relatório por navegador** — Registre navegador, versão, sistema, duração, descarte de abas, retomadas e limitações. Anexe evidências sem credenciais e identifique falhas abertas.

## Evidências para o aceite

Registre data, versão da extensão, navegador e versão, sistema, resultado esperado e observado, falha reproduzível e arquivo de evidência. Remova tokens, identificadores e dados da conta.

| Hora | Memória | GPU e foco | Pausas e descartes | Erros e saldo |
|---|---|---|---|---|
| 0 h | | | | |
| 2 h | | | | |
| 6 h | | | | |
| 24 h | | | | |

[Instalação](docs/INSTALLATION.md) · [Navegadores](docs/COMPATIBILITY.md) · [Testes](docs/TESTING.md) · [Ensaio real](docs/TROUBLESHOOTING.md)
