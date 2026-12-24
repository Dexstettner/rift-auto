# Rift Auto 5.3.0-beta.4

- O diagnóstico da forja informa quantos lotes completos são bloqueados pelos limites individuais.
- A tela de Forja mostra os tipos com teto inferior ao geral e dá acesso direto aos controles em Orçamento e estratégias.
- Perfis e limites de consumo permanecem intactos.

# Rift Auto 5.3.0-beta.3

- Corrige o salto inicial da página de configurações e mantém os favoritos acessíveis abaixo do cabeçalho em telas estreitas.
- Adiciona uma verificação visual da área clicável da estrela de Debug e diagnóstico em 360 px.

# Rift Auto 5.3.0-beta.2

- Recarga automática por padrão, inclusive com o painel fechado e a janela minimizada. A preferência salva permanece válida.
- Remoção da recarga manual e da caixa de confirmação. O monitor verifica automaticamente o retorno do jogo.
- Controles de recuperação com altura uniforme e espaçamento entre progressão de alquimia e ações manuais.

# Rift Auto 5.3.0-beta.1

- Fusão em lote envia `includeSupreme: false`. Prismáticas e Supremas seguem nas ações individuais.
- Criação de até 100 peças por pedido com cálculo de material, espaço e demanda.
- Diagnóstico por aba, recuperação manual e recarga opcional com limites e histórico de sete dias.
- Duelos com prévia opcional, patentes, limites de honra, histórico recente e prioridades por missão.
- Destinos por tipo ou raridade, reserva de espaço para transferências e proteção de baús.

Recarga automática, criação em lote, comparação avançada e movimentação automática começam desligadas. Teste com um perfil de baixo consumo antes de aumentar os limites.

# Rift Auto 5.2.0

Versão estável que reúne as três ondas de melhorias das betas 1 a 25.

- Preferências com proteção contra edições simultâneas, perfis por classe, comparação, histórico e restauração.
- Controle da aba principal, reconciliação de operações pendentes, modos de energia e proteção temporária do sistema.
- Duelos automáticos persistentes, limites de consumo, diagnósticos e relatórios de sessão.
- Menu, busca e ajuda em uma única barra, categorias retráteis, favoritos, atalhos e switches adaptados a telas estreitas.
- Atualizações com verificação de assinatura e recuperação de arquivos.

**Atualização a partir da 5.1.0** — A nova permissão opcional de energia exige instalação manual. Exporte as preferências, pause o bot e faça uma cópia da pasta. Extraia o ZIP na mesma pasta e recarregue a extensão existente para preservar seu identificador e os dados locais.

# Rift Auto 5.2.0-beta.25

- Em painéis estreitos, os seletores de atributos, aprimoramento, forja e gemas passam para uma coluna. Os switches mantêm o tamanho e os textos podem quebrar linha.
- O teste visual verifica se cada switch da grade fica dentro da própria opção, inclusive em 360 px com escala de 130%.

# Rift Auto 5.2.0-beta.24

- Duelos automáticos ficam salvos no navegador. A aba principal retoma a estratégia e respeita a recarga. Uma luta sem confirmação, o limite de derrotas ou a meta de honra exigem reativação manual.
- Todos os seletores binários seguem o padrão da forja. Use ☰ para recolher o menu ou o título de cada categoria para ocultar seus links. Removemos o modo compacto e os números internos da simulação.
- A legenda explica os estados da aba por gravidade. A última recuperação indica uma leitura confirmada após falha ou uma reconciliação concluída.
- Ajustamos os limites do modo conservador, os avisos temporários, a versão no relatório de suporte e o envio de artefatos com Node 24.

# Rift Auto 5.2.0-beta.23

- Perfis salvos agora mostram Aplicar, Editar e comparar e Mais ações. Em telas estreitas, use o botão de três pontos. Esc fecha as ações adicionais.
- O painel de Debug volta a exibir o diagnóstico no início. O acompanhamento da homologação fica no ROADMAP.md.
- Os perfis salvos, vínculos e configurações de automação continuam inalterados.

# Rift Auto 5.2.0-beta.22

Candidata à versão estável · Aceite das três ondas

- Abra **Debug e diagnóstico → Aceite da versão** para conferir o roteiro por onda, filtrar pendências e copiar o relatório em Markdown. O progresso é local e separado por versão.
- O ensaio de atualização compara as preferências completas após a importação e testa os instaladores da beta.19 e da beta.21. A migração da 5.1.0 exige instalação manual.
- A versão continua em beta até que as validações de campo tenham evidências.

# Rift Auto 5.2.0-beta.21

Onda 3 · Retomada do farm, energia e memória

- A aba que não conseguir ler a reserva cede o controle e tenta novamente com espera progressiva de até 30 segundos.
- Confirmações simultâneas da mesma operação são agrupadas. Uma confirmação antiga não libera uma reserva nova.
- Foco e visibilidade respeitam a suspensão. O alarme de energia antecipado confere novamente a aba principal e mantém o prazo original.
- O histórico de disponibilidade trata alarmes duplicados e relógio atrasado.
- A pipeline simula 48 horas em cada modo e mede a memória do painel ao longo de 280 navegações. Consulte docs/TESTING.md para reproduzir.

# Rift Auto 5.2.0-beta.20

Onda 3 · Atualização assinada e recuperação

- O instalador verifica se há operações pendentes e confere os arquivos antes de gravar o manifesto. Em caso de conflito, tenta restaurar os arquivos que começou a gravar.
- O painel oferece links para o ZIP, o SHA-256 e a assinatura. Sem suporte à instalação assistida, use o caminho manual.
- A publicação testa o pacote assinado com o instalador da beta.19. A matriz visual local gera relatórios separados por navegador.
- Para migrar da 5.1.0, siga docs/INSTALLATION.md. A beta.19 usa o instalador anterior ao receber esta versão.

# Rift Auto 5.2.0-beta.19

Onda 3 · Acessibilidade, perfis, assinatura e documentação

- Menu lateral com rolagem separada e tabelas acessíveis por teclado. A pipeline executa o axe-core no painel e no popup.
- A ação **Copiar sobre ativo** exige confirmação do destino e preserva uma cópia. Para experimentar, use **Usar na sessão**.
- Esta versão inicia a transição para ZIPs assinados com Ed25519. A beta.18 ainda usa o fluxo anterior. A beta.19 exige assinatura válida nas próximas instalações assistidas, além da verificação SHA-256.
- A publicação inclui os anexos .zip, .zip.sha256 e .zip.sig. Para instalação manual, confira docs/RELEASE.md antes de extrair.
- README simplificado e novos guias de arquitetura, contratos, armazenamento, instalação, compatibilidade, testes, diagnóstico e publicação.

# Rift Auto 5.2.0-beta.18

Onda 3 · Testes visuais

- Playwright verifica 140 combinações de aba e tela, além do popup.
- Testes de alinhamento, escala, navegação por teclado e recuperação após falha de gravação.
- A CI e a publicação executam a suíte visual e guardam evidências por sete dias.
- Playwright é uma dependência de desenvolvimento. As permissões e as automações permanecem iguais às da beta.17.

# Rift Auto 5.2.0-beta.17

Onda 3 · Integração entre contextos

- Nove testes de integração com scripts compilados, duas janelas de configurações, background, conteúdo e página simulada.
- Verificação de conflitos de edição, recuperação após erro de gravação, restrições de origem, desligamento, DEBUG, expiração da sessão e reenvio de métricas.
- Novo comando `npm run test:integration`. A suíte completa já inclui esses testes.
- Sem mudanças na lógica de automação, nas preferências armazenadas ou nas permissões.

# Rift Auto 5.2.0-beta.16

Onda 3 · Contratos e cobertura

- Verificação estrita ampliada para energia, proteção contra suspensão, sessão e escopo da forja.
- Modos inválidos voltam ao ritmo equilibrado.
- A pipeline de testes e publicação verifica a cobertura dos oito módulos listados no tsconfig.
- Sete novos testes diretos dos contratos. Mesmas permissões da beta.15.

# Rift Auto 5.2.0-beta.15

Onda 3 · Relatórios de sessão e saúde

- Seletor de sessão na Visão geral, com indicadores de disponibilidade, cobertura e resultados.
- Tempos estimados entre alarmes. Lacunas ficam separadas do tempo indisponível.
- CSV e JSON incluem as novas colunas de saúde, forjas, perdas e erros HTTP.
- Sem novas permissões ou chamadas ao jogo.

# Rift Auto 5.2.0-beta.14

Onda 3 · Acessibilidade do painel e do popup

- Foco de teclado mais visível, acesso direto ao conteúdo e maior contraste no indicador de escala.
- Ajuda vinculada aos campos e grupos. É possível mover o ponteiro do ícone para a descrição e percorrer textos longos pelo teclado.
- Os gráficos de chamadas e ouro usam uma parada de Tab por gráfico. As setas horizontais mudam o intervalo selecionado.
- Os controles do bot no painel e no popup anunciam o texto visível. O popup ganhou título e região principal.
- Nenhuma mudança nas permissões da beta.13.

# Rift Auto 5.2.0-beta.13

Onda 3 · Feedback das operações

- Carregamento, ausência de dados, confirmação, aviso e erro seguem um padrão visual. Os indicadores de progresso respeitam a preferência por movimento reduzido.
- O inventário e a arena informam quando a aba está ausente, suspensa ou sem resposta. O painel mostra a perda de confirmação de uma escrita e exige uma nova consulta antes de liberar os controles.
- Estatísticas aguarda a leitura do histórico antes de liberar Atualizar. Resultados de filtros anteriores são descartados.
- Visão geral, Monitor, Diagnóstico, Energia, Perfis e Atualizações distinguem consultas vazias de falhas.
- O pacote preserva as permissões da beta.12.

# Rift Auto 5.2.0-beta.12

Onda 3 · Busca e atalhos

- Use **?** para ver os atalhos. Desative as teclas avulsas se preferir. Os comandos do painel respeitam a edição de texto.
- Abra a busca com o menu recolhido. Os resultados incluem títulos de seções expansíveis e revelam o campo correspondente sem acionar o controle.
- Desfaça uma mudança de navegação nesta aba com Alt + Shift + Z. A ação não altera perfis, inventário ou automações.
- O pacote mantém as permissões da beta.11.

# Rift Auto 5.2.0-beta.11

Onda 3 · Navegação e controles de energia

- Recolha o menu, marque seções favoritas e reduza espaçamentos com o modo compacto. O painel lembra as escolhas neste navegador.
- Volte ao topo com o botão que aparece durante a rolagem. A transição respeita a preferência por movimento reduzido.
- Os botões de ativação, encerramento e revogação em Execução e energia seguem o estilo do painel e a altura do seletor de duração.
- O pacote mantém as permissões da beta.10.

# Rift Auto 5.2.0-beta.10

Onda 3 · Formulários e salvamento

- O cabeçalho acompanha as gravações desta página, incluindo perfis, preferências avançadas, energia e o botão do bot. A confirmação aguarda o lote pendente. Bloqueio de perfil, conflito e erro têm mensagens distintas.
- Campos de texto, valores e seletores compartilham altura mínima, borda, preenchimento e foco de teclado. As caixas de seleção em Perfis mantêm o tamanho próprio.
- A atualização assistida a partir da beta.9 preserva o conjunto de permissões. Para instalações anteriores à beta.9, siga o procedimento manual abaixo com os arquivos da versão de destino.

# Rift Auto 5.2.0-beta.9

Onda 2 · Proteção de energia opcional em **Sistema → Execução e energia**. O modo Prolongado oferece uma solicitação temporária de 30 minutos a 24 horas. A ativação é manual, independente dos perfis e limitada à sessão. A permissão pode ser revogada no painel.

## Instalação manual a partir da beta.8

O instalador recusa mudanças de permissões, inclusive a inclusão opcional de `power`. Para instalações descompactadas da release, siga estes passos.

1. Exporte o backup, pause o bot, aguarde a fila terminar e guarde uma cópia da pasta atual.
2. Baixe o ZIP da beta.9 e o respectivo SHA-256 na mesma release. No CMD, execute `certutil -hashfile "%USERPROFILE%\Downloads\rift-auto-5.2.0-beta.9.zip" SHA256`. Interrompa se o resultado divergir do arquivo de verificação.
3. Extraia o conteúdo na mesma pasta carregada pelo navegador, com o manifest na raiz. Preserve a instalação e o perfil do navegador. Para desenvolvimento, aplique o patch no repositório e use o build local.
4. Recarregue a extensão pelo gerenciador, depois as páginas do jogo e das configurações. Confira versão, preferências, perfis e histórico antes de retomar.
5. Em navegadores compatíveis, teste recusar o pedido, ativar, pausar e revogar. Sem suporte, confira se o monitor continua disponível.

# Rift Auto 5.2.0-beta.8

Onda 2 · Execução prolongada. Pause o bot e recarregue as abas do jogo e das configurações após atualizar.

- Em **Sistema → Execução e energia**, escolha Econômico, Equilibrado ou Prolongado. Equilibrado mantém a frequência anterior.
- Um alarme independente acompanha a executora. A recuperação pede leituras e respeita a reconciliação de operações pendentes.
- A proteção contra descarte segue a aba principal quando disponível e pode ser desligada.
- A Visão geral mostra a saúde da execução. O histórico distingue atrasos locais, falhas de rede e interrupções observadas.
- A extensão mantém as mesmas permissões. O sistema operacional ainda pode suspender o computador.

# Rift Auto 5.2.0-beta.7

Onda 2 · Gerenciamento de perfis. Pause o bot e recarregue o jogo e as configurações após a atualização.

- Edite um rascunho e compare apenas os campos diferentes. O perfil ativo e os protegidos geram cópias manuais.
- Mescle modelos de um backup com escolha individual entre ignorar, copiar e substituir. A prévia mantém o estado do bot.
- Use um perfil temporário para todas as classes. Ao encerrar, as opções anteriores são restauradas com o bot desligado.
- Uma importação completa aguarda a confirmação da classe local antes da ativação automática.

# Rift Auto 5.2.0-beta.6

Onda 2 · Histórico e proteção dos perfis. Antes de atualizar, exporte as preferências na beta.5 e pause as automações. Recarregue as abas do jogo e das configurações.

- Favoritos aparecem primeiro. Perfis protegidos exigem desbloqueio antes de alterar as opções de execução.
- Renomear mantém as metas e as perdas de forja associadas ao modelo.
- Revise versões anteriores em **Perfis e backup**. A restauração exige confirmação e deixa o bot desligado.
- Recupere perfis excluídos por até sete dias como modelos manuais. O histórico permanece local.

# Rift Auto 5.2.0-beta.5

Primeira beta da Onda 2. As próximas entregas continuam no canal beta até a conclusão das três ondas.

- Abra as configurações para migrar os perfis existentes. A cópia anterior fica em **Perfis e backup**.
- **Duplicar** cria um modelo manual independente. **Exportar** salva apenas o modelo selecionado.
- **Importar JSON** aceita um perfil individual ou um backup completo. Revise a prévia antes de confirmar. A confirmação desliga o bot e guarda a cópia anterior à importação.
- O backup completo usa o formato V2. Backups V1 continuam legíveis. Antes de atualizar, exporte um backup com a beta.4 se pretender voltar a ela.

# Rift Auto 5.2.0-beta.4

Quarta beta da Onda 1. Pause o bot, aguarde o fim das operações e recarregue as abas do jogo e das configurações após atualizar.

- Os testes do instalador e a geração da release usam o fflate no Node.js 24. No Windows, execute `npm ci --ignore-scripts` antes de testar. A pipeline executa a suíte no Ubuntu e no Windows via CMD.
- O painel Debug identifica APIs indisponíveis e orienta a atualização manual quando necessário.
- O instalador e o build verificam a política de conteúdo, os hosts e as permissões da extensão.
- A ponte valida comandos e respostas, limita os campos enviados à página e filtra dados sensíveis nos logs.

# Rift Auto 5.2.0-beta.3

Terceira beta da Onda 1. Pause o bot e aguarde a fila ficar ociosa antes de instalar. Recarregue as abas do jogo e das configurações. A sequência antiga, mantida apenas na memória da aba, começa zerada nesta atualização.

- A Forja Superior mantém as perdas por personagem e perfil entre abas durante a sessão. Sem identificador, personagens da mesma classe compartilham a contagem no perfil.
- O simulador desconta gastos conhecidos, considera o orçamento do período e sinaliza chances, bloqueios e estimativas parciais.
- A prévia e a execução escolhem a próxima ação de alquimia com a mesma rotina.
- O catálogo das 24 operações centraliza respostas, efeitos no inventário e exceções de orçamento.

# Rift Auto 5.2.0-beta.2

Segunda beta da Onda 1. Pause o bot e aguarde a fila ficar ociosa antes da instalação. Recarregue as abas do jogo e das configurações depois de atualizar.

- O modo conservador devolve reservas de ações canceladas antes de chegar à página. O cancelamento afeta a hora original e não devolve o mesmo recurso duas vezes.
- Operações com resultado incerto mantêm a reserva e exigem uma nova leitura do personagem. A recuperação não reenvia o comando.
- A aba que assume o controle verifica a tentativa anterior mesmo após congelamento ou fechamento da principal. Duelos e missões também respeitam essa espera.
- A Visão geral e o Debug indicam quando o bot aguarda a confirmação do inventário.

# Rift Auto 5.2.0-beta.1

Primeira beta da Onda 1. Exporte um backup antes de atualizar e recarregue as abas do jogo e de configurações após a instalação.

- Alterações em campos diferentes são mescladas. Edições concorrentes do mesmo campo e prévias antigas são interrompidas com aviso.
- Aplicar outro modelo sobre o perfil ativo exige confirmação e preserva uma cópia manual. Backups com configurações divergentes para o perfil ativo são recusados.
- O indicador de presença deixa de presumir 30 minutos quando o jogo omite o limite de AFK.
- O popup e a Visão geral continuam disponíveis quando o navegador não oferece o relógio de sessão.

# Rift Auto 5.1.0

- Reservas e ocupação usa duas colunas adaptáveis, com os limites acima das opções de proteção e prioridade.
- A ajuda das configurações usa o mesmo ícone e balão nas abas, inclusive nas estratégias geradas dinamicamente. O teclado abre a ajuda pelo foco e Escape fecha o balão.

# Rift Auto 5.0.0

- Simulação, diagnóstico e ciclo do personagem usam o mesmo planejador. A prévia indica metas atingidas e mostra o próximo atributo que cabe no saldo livre.
- O catálogo de automações, os tempos de espera e os códigos de bloqueio ficam em um módulo comum.
- O build reúne os módulos internos nos mesmos arquivos da extensão. Os backups das séries 4.x e 5.x continuam legíveis.
- A validação inclui verificação gradual de tipos com JSDoc e testes de concorrência e respostas atrasadas.

# Rift Auto 4.8.1

- Duas opções independentes permitem apenas avisar quando a chance da roleta ou o custo confirmado divergem da previsão.
- O inspetor registra as duas divergências quando ocorrem na mesma resposta. Os demais bloqueios continuam ativos.

# Rift Auto 4.8.0

- Debug mostra condições, valores atuais e exigidos, fila e até 200 eventos da aba selecionada.
- O inspetor relaciona chamadas, falhas e alertas pelo número local da operação.
- Equipamentos inconsistentes ficam isolados. Divergências de custo confirmado ou roleta suspendem o consumo afetado.
- Relatório de suporte em JSON com metadados técnicos e categorias de log, sem mensagens livres ou corpos de rede.

# Rift Auto 4.7.0

- Duelos com desempenho por adversário e classe, risco comparativo e previsão de alvo e horário.
- Estratégia adaptativa opcional, exclusão por nome e pausa manualmente reversível após derrotas consecutivas.
- A seleção mantém a preferência por classe, a reserva de energia e a sessão sem limite obrigatório.

# Rift Auto 4.6.1

- O simulador consulta as chances ao abrir e detalha base, bônus de falhas e pergaminho por lote.
- A ausência de histórico mantém a estimativa parcial. A tabela diferencia consulta em andamento, falha e regra ausente.

# Rift Auto 4.6.0

- Inventário filtrável com destino previsto, motivo de proteção e ocupação da mochila.
- Reservas por tipo, nível e raridade para forja, aprimoramento e reciclagem.
- Simulação de materiais, ouro e chance por etapa com pergaminho opcional.
- Criação por demanda, meta ou menor estoque. Pausa por ocupação e prioridade opcional para forja.

# Rift Auto 4.5.1

- O seletor da aba, o título e os cartões usam a mesma grade. O espaço da barra de rolagem permanece reservado entre páginas.
- Menu por categoria, com páginas distintas para Atributos e Aprimoramento. Links antigos para Geral abrem Atributos.
- Escala global na Visão geral. Diagnóstico e exportações CSV e JSON em Ferramentas. A busca, os avisos e a restauração por seção acompanham a mudança.

# Rift Auto 4.5.0

- Visão geral da aba selecionada com alertas e diagnóstico local. O popup permanece igual.
- Comparação de sessões e relatórios de histórico, finanças, duelos e roletas. Exportação completa em CSV e JSON.
- Custos informados e estimados em colunas separadas. Roletas agrupadas por equipamento, destino e pergaminho, com sequências e intervalo de confiança de 95%.

# Rift Auto 4.4.0

- Ordem configurável, reserva de materiais, metas e simulação local do inventário.
- Limites por equipamento, critérios de ordenação da forja, economia de pergaminhos e pausa após falhas consecutivas.
- Espaçamento uniforme no início e no fim dos cartões, inclusive na Arena.

# Rift Auto 4.3.1

- Botões de Perfis e backup seguem o padrão do Debug. O indicador no cabeçalho liga e desliga o bot em sincronia com o popup.

# Rift Auto 4.3.0

- Perfis manuais ou por classe e avisos de conflitos por seção.
- Importação e exportação de preferências com prévia, restauração por seção, backup antes da atualização assistida e exportação das estatísticas em separado.
- O Debug aguarda a confirmação da nova aba principal e descarta respostas antigas em trocas rápidas de controle.

# Rift Auto 4.2.6

- O seletor da aba do jogo e o botão Atualizar ficam no cabeçalho fixo. Inventário, Duelos e Debug carregam ao abrir e acompanham a seleção.
- Em Estatísticas, o painel Desempenho da API reúne volume por rota, consultas evitadas, chamadas por minuto, média, mediana, P95, espera acumulada e erros por hora.
- As consultas de presets, regras e histórico de forja aproveitam dados válidos da sessão. O monitor e a alquimia ajustam a frequência de leitura quando há pouca atividade.

# Rift Auto 4.2.5

- Uma aba principal executa as automações. As demais aguardam o controle, com transferência manual pelo Debug.
- O painel de integridade identifica a aba executora, a fila, os horários das últimas operações e as pausas por falha.
- Falhas temporárias aplicam espera progressiva. A extensão pausa sem rede e compartilha o prazo de HTTP 429 entre abas.
- O bot verifica leituras atrasadas e reconcilia o inventário após conflito ou consumo incerto sem reenviar automaticamente o pedido.

# Rift Auto 4.2.4

- Busque pelo nome da configuração, mesmo sem acentos, e abra a seção com o resultado destacado.
- Use K, M e B nas reservas e limites de recursos. Os totais do fluxo de ouro exibem o valor exato ao passar o mouse.
- O console Debug tenta se reconectar à mesma aba após uma recarga.
- Acompanhe o tempo até a renovação diária das missões em Geral, Monitor e finanças e Debug.
- Consulte o planejamento em [ROADMAP.md](ROADMAP.md).

# Rift Auto 4.2.3

- A aba **Debug** reúne o modo DEBUG, a conferência de dados locais e o diagnóstico das automações.
- O console exibe mensagens do bot e do hook em tempo real, com horário, origem, busca e filtro por nível.
- Cada aba do jogo mantém até 300 mensagens em memória. É possível pausar a visualização, copiar o resultado filtrado e limpar o registro.

# Rift Auto 4.2.2

- O resgate de missões passa a funcionar sempre que o bot está ligado. A antiga preferência é ignorada.
- O bot usa as respostas do jogo para resgatar recompensas diárias e semanais concluídas e ainda não coletadas. Na aba oculta, mantém a consulta de apoio a cada dez minutos.
- Depois de todos os resgates, a extensão aguarda o horário de `dailyResetsAt` antes de processar novas missões. O diagnóstico mostra a renovação em horário local.

# Rift Auto 4.2.1

- Duelos agora continua sem limite de lutas até você parar ou a sessão ser interrompida. A reserva e a recarga de energia continuam valendo.
- Selecione Guerreiro, Clérigo e/ou Arqueiro. O bot aplica a estratégia dentro das classes preferidas e só considera outras quando não há adversários elegíveis nas classes selecionadas. Sem seleção, qualquer classe é aceita.
- O popup conta Duelos em **Automações habilitadas** enquanto a sessão estiver ativa, inclusive durante a recarga. A seleção de classes fica salva.

# Rift Auto 4.2.0

- A página **Duelos** exibe energia, honra, posição, taxa de vitória, adversários, gráfico dos últimos sete dias e histórico filtrável. O gráfico usa os registros disponíveis na resposta do jogo.
- A sessão automática é opcional. Selecione a aba, confira a arena, escolha o critério, defina a reserva de energia e o limite de lutas e confirme o início.
- O primeiro duelo pode ser imediato. O bot aguarda a reposição do custo após cada luta e verifica novamente a energia antes de desafiar. A sessão não compra energia nem atualiza adversários com cristais.
- Ao atingir o limite, mudar de personagem, perder a sessão ou receber uma resposta incerta, o ciclo para. Mantenha a aba do jogo aberta. Abas suspensas podem atrasar ações.
- Consultas à arena e desafios aparecem nas estatísticas de chamadas. O resultado esportivo fica no histórico de duelos.

# Rift Auto 4.1.0

- Em **Inventário e alquimia**, escolha os tipos de equipamento e a raridade máxima para destruição. O limite de nível do item é opcional.
- **Reciclar continuamente** permite destruir várias peças por ciclo, mesmo com XP cheio ou nível máximo. Sem essa opção, continua valendo o limite de uma peça a cada 30 segundos com pausa por XP cheio.
- **Criar continuamente** alterna entre tipos e raridades selecionados, respeitando o nível de alquimia e a reserva de fragmentos por raridade. A reciclagem poupa essas combinações enquanto a criação automática estiver ativa. A forja e o aprimoramento seguem seus próprios filtros.
- O ciclo executa até dez ações sequenciais por passagem. Cada operação depende da confirmação anterior. As novas opções de consumo começam desligadas.
- Em **Monitor e finanças**, consulte entradas, gastos e saldo de ouro por hora no gráfico de 24 horas.
- Em **Estatísticas**, as retiradas de gema feitas no jogo aparecem separadas por modalidade. Apenas tentativas com roleta contam para a sorte e as perdas.

Recarregue o jogo após atualizar. Antes de ativar a reciclagem contínua, revise os filtros e marque seus itens favoritos.

# Rift Auto 4.0.0

**Antes de retomar o bot, recarregue as abas do jogo e confira o limite da forja.** O limite indica a raridade máxima do resultado. Com Raro, a forja consome apenas itens Comuns e Incomuns. Para consumir Arcanos, selecione Celestial.

- O modo conservador limita gastos de ouro e consumo de peças, gemas e pergaminhos por hora, por bloco de seis horas ou por dia.
- Monitor e finanças mostra o saldo por hora, os equipamentos disponíveis e protegidos e os motivos de espera das automações.
- A proteção da forja permite selecionar raridades e tipos de equipamento para o Pergaminho da Biblioteca. A forja de auras tem uma opção própria.
- Estatísticas compara as chances das roletas com os resultados, separa falhas protegidas e agrupa operações pouco frequentes em Outros. Use a seta para expandir a lista.
- A extensão usa as respostas confirmadas pelo servidor para atualizar a mochila, o ouro e outros dados do personagem. Essa integração depende da estrutura da página do jogo.
- O código-fonte agora fica em `src/`. Para desenvolvimento, execute `npm run build` e carregue `dist/extension`. Para uso normal, instale o ZIP da extensão.

# Rift Auto 4.0.0-beta.4

- Código-fonte organizado por responsabilidade em src/.
- Para desenvolver, execute `npm run build` e carregue `dist/extension`. O ZIP instalável continua compatível com a beta.3.
- Verificação de nomes duplicados no empacotamento. Nenhuma mudança nas regras de automação ou nas permissões.

# Rift Auto 4.0.0-beta.3

- Estatísticas agrupa as operações menos frequentes em Outros. Use a seta para expandir a lista e filtrar o histórico por operação.
- A tela do jogo recebe o estado confirmado do personagem após as ações do bot. Respostas parciais podem exigir uma consulta de atualização.
- A sincronização depende da estrutura da página do jogo. Recarregue as abas do RiftStream após atualizar a extensão.

# Rift Auto 4.0.0-beta.2

- Em Orçamento e estratégias, a proteção da forja agora tem controles próprios para raridades, itens e prioridade. A forja de auras fica em uma linha separada.
- As opções selecionadas ganham destaque e a grade se adapta à largura disponível. As preferências salvas e as regras de consumo permanecem iguais.
- README simplificado com instruções de instalação, configuração e atualização.

# Rift Auto 4.0.0-beta.1

- O limite de forja passa a indicar o resultado máximo. Raro consome apenas Comuns e Incomuns. Para usar Arcanos, selecione Celestial. Revise o limite após atualizar.
- O modo conservador limita ouro previsto, peças, gemas e pergaminhos por hora, bloco de seis horas ou dia. As abas compartilham os limites do perfil.
- Monitor e finanças mostra o inventário, os motivos de espera e o fluxo de ouro observado por hora.
- Estatísticas compara sucessos esperados e reais por operação. Falhas protegidas têm filtro próprio.
- O Pergaminho da Biblioteca fica fora das gemas e requer autorização por destino e tipo de peça. Uma falha protegida interrompe a sequência e solicita um inventário atualizado.
- A forja opcional de auras aceita origens Épica, Lendária e Imortal. Todas as peças Arcanas de equipamento podem virar Celestiais.
- A reciclagem vai até Imortal. Evento conta como Épico. Use favoritos para preservar peças.
- A beta mantém as preferências e não ativa automaticamente o uso da Biblioteca, o monitoramento adicional, os novos limites ou a forja de auras.

# Rift Auto 3.7.3

- Unifica o ZIP e o SHA-256 para Chrome, Opera GX e Firefox. A pipeline valida as duas formas de inicialização.
- O instalador assistido exige a ponte 3.7.2 para quem usa a 3.7.1. Quem pulou a ponte pode extrair o ZIP diretamente na pasta atual e recarregar a extensão.
- No Firefox, use a instalação temporária manual.

# Rift Auto 3.7.2

- Prepara o instalador para validar o manifesto unificado das próximas releases sem ampliar permissões.
- Mantém os dois ZIPs nesta versão. A partir da próxima, o Firefox procura o mesmo arquivo que o Chromium.

# Rift Auto 3.7.1

- Restaura o manifesto Chromium na raiz e sincroniza os arquivos do projeto com os scripts de publicação para os dois navegadores.
- Verifica as versões do manifesto, do pacote npm e do arquivo de lock antes de gerar os ZIPs.
- Mantém o manifesto Firefox separado do manifesto de desenvolvimento.

# Rift Auto 3.7.0

- Inclui a limpeza e a revisão de dependências da versão 3.6.10.
- Corrige a inicialização no Firefox com uma página de fundo MV3 e dependências carregadas em ordem.
- Gera ZIPs e hashes separados para Chromium e Firefox. Cada navegador identifica o arquivo adequado nas releases do GitHub.
- No Firefox, a instalação do ZIP sem assinatura é temporária e a atualização é manual.

# Rift Auto 3.6.10

- Uniformiza as chamadas das automações e remove parâmetros, funções e dados intermediários sem uso.
- Interrompe os temporizadores dos painéis ocultos e descarta respostas de presença superadas.
- Remove a permissão direta da extensão para o domínio da API do jogo. O hook continua enviando as chamadas pelo contexto da página.
- Amplia as verificações de JSDoc, ESLint, permissões e dependências na integração contínua.
- Após atualizar, reabra Configurações e recarregue as abas do jogo antes de religar o bot.

# Rift Auto 3.6.9

- Reduz leituras repetidas do IndexedDB e monta somente as linhas da página atual do histórico.
- Mostra o ritmo das consultas de personagem, os atrasos de agendamento e o foco da página no envio.
- Preserva o primeiro registro de cada chave e contabiliza reenvios ignorados sem fundir chamadas distintas.
- Mantém as configurações e a estrutura do histórico anterior. Recarregue as abas do jogo para iniciar as medições.

# Rift Auto 3.6.8

- Unifica as consultas periódicas e de recuperação por personagem e recurso. Descarta respostas vencidas ou de uma sessão anterior.
- Reavalia os prazos ao retomar a aba, sem acumular consultas atrasadas ou repetir automaticamente uma escrita por timeout.
- Agrupa eventos de proteção da mesma aba e separa o registro de versão do relógio de sessão.
- Documenta o efeito de foco, visibilidade, congelamento e composição gráfica sobre a execução do bot.
- Recarregue as abas do jogo após a atualização para ativar o protocolo atualizado de mensagens.

# Rift Auto 3.6.7

- Centraliza o catálogo de pergaminhos, os controles de preferências e os estilos da página de configurações.
- Separa a conexão com o jogo da apresentação do inventário e divide estatísticas em filtros, gráficos e histórico.
- Impede que uma falha de leitura antiga apague o painel após uma troca de filtro.
- Amplia a verificação de indentação para JavaScript, HTML e CSS próprios.

# Rift Auto 3.6.6

- Corrige a interrupção da forja e de outras automações quando o catálogo RiftRoutes está indisponível no contexto isolado.
- Mantém a validação dos comandos no hook e os nomes em português no histórico. O log de depuração da automação identifica cada operação pelo código do comando.
- Após atualizar, recarregue todas as abas do jogo antes de religar o bot.

# Rift Auto 3.6.5

- Compartilha travas, rotação de candidatos, tratamento HTTP e logs entre automações.
- Centraliza a validação do saldo disponível e da reserva de ouro.
- Move a execução da forja para o módulo que monta os lotes e preserva as reservas de itens quando o resultado é incerto.
- Interrompe o aprimoramento quando os dados da prévia ficam desatualizados. A rotação dos atributos avança após sucesso.
- Adota indentação de dois espaços nos módulos refatorados e verifica a formatação na pipeline.

# Rift Auto 3.6.4

- Separa sessão do personagem, rastreamento de inventário e fila de requisições em três módulos.
- Ignora avisos de troca duplicados, respostas atrasadas e revisões de inventário anteriores à atual.
- Cancela a espera local e descarta operações na fila ao pausar, trocar de personagem ou expirar a sessão.
- Libera a fila quando o envio de uma mensagem falha. Remove temporizadores de recuperação após uma leitura válida.
- Mantém as preferências e o formato do histórico. Recarregue as abas do jogo após atualizar.

# Rift Auto 3.6.3

- Centraliza os 20 comandos e as duas consultas periódicas no mesmo catálogo usado pelo histórico.
- Inicia o hook pelo Manifest V3 e remove a injeção de scripts e URLs pelo HTML.
- Mantém os metadados de XHR fora do objeto da página e suspende a sessão após o primeiro 401 da API oficial.
- Mantém os dados locais e os filtros. Recarregue as abas do jogo depois da atualização.

# Rift Auto 3.6.2

- Centraliza os valores padrão, a leitura de preferências e as regras de raridade na interface e na automação.
- Corrige diferenças ao tratar raridades fracionárias, inválidas e de Evento para pergaminhos.
- Preserva alterações recebidas durante a leitura inicial e grava somente o campo ou grupo editado.
- Migra a escala e as chaves antigas de gemas. A assinatura das preferências pode mudar pela renomeação das chaves.
- Remove código sem uso e adiciona ESLint à validação e à publicação com Node.js 24.

# Rift Auto 3.6.1

- Promove a versão homologada 3.6.1-beta.2 ao canal estável, sem novas permissões ou mudanças nas automações.
- Exibe a versão, o tempo com o bot ligado e o número de automações habilitadas no popup.
- Retoma a última seção das configurações e exibe a confirmação de atualização com um link para as notas da versão.
- Mostra o tempo médio de resposta, a última operação e o resultado HTTP em Estatísticas.
- Mostra a próxima verificação agendada e permite copiar um resumo para comparar preferências e histórico.

Para atualizar a partir da 3.6.0 ou das betas, acesse **Sobre e atualizações → Verificar agora → Atualizar agora**. Recarregue o jogo antes de religar o bot.

# Rift Auto 3.6.1-beta.2

- Mostra o tempo médio de resposta, a última operação e o resultado HTTP da amostra em Estatísticas.
- Exibe a próxima verificação automática a partir do alarme agendado no navegador.
- Permite gerar e copiar um resumo local de preferências e do histórico de sete dias para conferir atualizações. O resumo não é um backup.
- Mantém o instalador, a retenção de eventos e a gravação das preferências da beta 1.

# Rift Auto 3.6.1-beta.1

- Exibe a versão instalada no popup e no cabeçalho das configurações.
- Mostra o tempo com o bot ligado na sessão do navegador e o número de automações habilitadas.
- Restaura a última seção das configurações e respeita links diretos.
- Mostra a versão anterior e a atual após uma atualização, com botão para dispensar o aviso e link para a release.

# Rift Auto 3.6.0

- Adiciona instalação assistida pela página de configurações para versões futuras, com referência à pasta no IndexedDB e autorização de escrita pelo navegador.
- Exibe NEW no ícone e um atalho para a atualização no popup. O canal estável consulta releases/latest.
- Confere SHA-256 e valida o conteúdo da release antes de descompactar e gravar os arquivos. Inclui fflate sob licença MIT.
- Pausa a automação antes da gravação, preserva um backup temporário, verifica os arquivos no disco e grava o manifesto por último. Em caso de erro, tenta restaurar e não recarrega a extensão.
- Acesso adicional a release-assets.githubusercontent.com para receber os arquivos do GitHub. Instale a 3.6.0 manualmente, recarregue as abas do jogo e religue o bot.

# Rift Auto 3.5.0

- Adiciona Sobre e atualizações com consulta pública de releases do GitHub, canal estável ou beta e verificação manual ou periódica.
- Exibe o aviso NOVO apenas para versões posteriores com ZIP disponível. Permite ignorar e restaurar avisos, ler notas e baixar o pacote.
- Mantém a instalação manual, sem executável externo. O acesso a api.github.com é usado apenas para consultar releases.
- Publica o pacote e o SHA-256 via GitHub Actions após validar a tag e executar os testes com Node.js 24.

# Rift Auto 3.4.0

- Sincroniza o título e o ponto do favicon com a atividade observada nas respostas aceitas do personagem.
- Inclui um painel por aba em Estatísticas e Inventário e alquimia, com tempo restante, limite de AFK e horários de atividade e sincronização.
- Sinaliza leituras desatualizadas após dois minutos e restaura os indicadores nativos na pausa, na troca de personagem ou após erro 401.
- Reaproveita as respostas existentes sem alterar a frequência das chamadas ao jogo.

# Rift Auto 3.3.0

- O painel usa Forja Superior e agrupa as chamadas sem classificação em Outros.
- Limpar histórico apaga todos os eventos do perfil após confirmação e impede que novas tentativas de gravação restaurem registros antigos.
- A pipeline de testes usa checkout e setup-node v7 com Node.js 24.
- Documenta os indicadores do jogo sem alterar a automação.

# Rift Auto 3.2.0

- Separa Forja e High Forge nos filtros, gráficos e histórico, preservando as forjas antigas em categoria própria.
- Calcula as taxas de sucesso e perda de High Forge apenas sobre roletas com resultado conhecido. Erros continuam visíveis separadamente.

# Rift Auto 3.1.0

- Estatísticas ganha filtros por cartão, linha de operação e resultado do evento.
- O histórico local passa de 24 horas para sete dias, com janelas de 1 h, 6 h, 24 h e 7 dias.
- A amostra começa em zero para incluir todo o período. A tabela mantém todos os registros da janela quando um limite é definido.
- O gráfico inclui escala vertical, grade pontilhada e marca para intervalos sem chamadas. As linhas exibem taxas de perda e erro quando há ocorrências.
- A indicação de roleta fica restrita à Forja e às gemas Suprema e Prismática.

# Rift Auto 3.0.2

- O painel verifica a conexão antes de atualizar o personagem e oferece recuperação quando a aba deixa de responder.
- O bot solicita proteção contra descarte automático enquanto está ligado e reavalia as consultas ao retomar a página.
- Estatísticas exibe o total filtrado de 24 horas, o tamanho da amostra e os horários da última chamada e da atualização do painel.
- O histórico reabre o banco após desconexão e tenta salvar eventos novamente com chave única. Nenhuma ação de inventário é reenviada por essa recuperação.

# Rift Auto 3.0.1

- Corrigido o manifesto para Chrome e Opera GX. O serviço de estatísticas importa history.js diretamente no service worker.
- O validador rejeita background.scripts no pacote Chromium MV3.

# Rift Auto 3.0.0

- Ajuda contextual para cada controle de orçamento, estratégias, inventário e alquimia.
- Estatísticas de chamadas por tipo, últimas N operações, taxas de sucesso, erro e perda na roleta.
- Gráficos por hora e operação. Registro local paginado de erros das últimas 24 horas.
- Armazenamento local IndexedDB e permissão alarms para expiração periódica.

# Rift Auto 2.6.0

- Popup com interruptor geral persistente e acesso à página de configurações.
- Configurações em aba própria. Painel de inventário com seleção da aba do jogo.
- Atualização do personagem via HTTP. Removida a observação de WebSocket.
- Forja de Celestial liberada nos quatro slots. Celestial continua sendo a última raridade.
- Removida a venda de itens da interface, fila de operações e camada HTTP.

# Rift Auto 2.5.0

No popup, com o jogo aberto na aba ativa, use Inventário, alquimia e estatísticas → Atualizar personagem. O painel compara força com gemas simuladas, organiza os baús, vende um item por confirmação e permite criar com fragmentos ou subir alquimia. As estatísticas são desta aba e zeram ao recarregá-la. A variação de ouro é observada entre respostas e pode incluir recompensas externas.

Em Orçamento e estratégias, a reciclagem automática vem desligada. Quando ativada, consome permanentemente um item comum ou incomum de menor nível nos slots escolhidos, no máximo um por 30 s por aba, até encher XP. O avanço automático de nível usa a reserva de ouro. Os presets são consultados antes do consumo e mantidos por até 60 s, com invalidação após mudanças manuais observadas na aba. Se a consulta falhar, a seleção de doadores é bloqueada. Use uma única aba para evitar concorrência.

Os ZIPs são cumulativos. Carregue somente uma versão no navegador. As regras seguem o cliente fornecido e os testes simulam respostas locais.

# Rift Auto 2.4.0

Abra Orçamento e estratégias para escolher reserva, chance mínima da forja de equipamento, lote de 1–30 doadores e filtros de gemas baixas. O modo filtrado exige tipos marcados. Com reserva ativa, atributos sobem um nível por vez. Custo e chance de forja são estimativas do cliente. Se a chance mínima for positiva, a seleção automática usa o menor pergaminho permitido suficiente. O WebSocket existente alimenta a extensão após confirmação HTTP da classe, com consulta periódica se os dados ficarem antigos.

# Rift Auto 2.3.1

Marque explicitamente os slots, tipos de gemas altas e atributos desejados. Seleção vazia pausa o recurso. Forja e aprimoramento preservam gemas e sigilos. Celestial é terminal e a forja 7→8 segue o cliente (arma e anel). A extensão distingue perdas e monitora mudanças em presets e alquimia. Após 401, faça login e recarregue a aba.

# Changelog — 2.3.0

## Versão 2.3.0

- Removida completamente a funcionalidade experimental de remoção manual de gemas do popup, content script, estado e bridge. Comandos antigos são rejeitados, sem envio HTTP.
- Separadas as automações de Supremas (4 Perfeitas, `fromTier: 0`) e Prismáticas (4 Supremas, `fromTier: 5`), com toggles, filtros, índices de rotação e uso de pergaminho independentes.
- Preservada a serialização de mutações e a reutilização de snapshots. O segundo estágio, quando ativo, lê o inventário após o primeiro.
- Preferências legadas servem de fallback apenas onde não existe configuração nova. Seleções explícitas, inclusive false, são preservadas.
- Na prioridade global de pergaminhos, cada estágio pode optar por não usar pergaminho.
- Testes: 41 aprovados; 17 arquivos JavaScript com sintaxe válida; Manifest V3 válido. Testes simulados, sem executar o jogo real.

## Versão 2.2.1 (histórico)

## Correção 2.2.1

- Corrige HTTP 400 em /unsocket: o DTO recebe `gamble: true` (booleano), não `1` (número).
- Remove a indicação incorreta de 100% no popup. A tentativa custa o dobro, sem pergaminho, e a gema pode ser perdida.
- Exibe `chance`, `kept` e detalhes de erros de validação quando retornados pela API.

## Versão 2.2.0

Base: arquivos obtidos da branch `main` de `Dexstettner/rift-auto`, referência retornada pelo GitHub `087af93b65443081e4ea10a222c39d9608736514` (versão anterior 2.1.2). Os 29 blobs originais foram verificados por SHA-1 antes das alterações.

## Novidades

- Forja Celestial habilitada para arma, armadura, capacete e anel; validação de raridade, seleção de lotes e opções de pergaminho atualizadas.
- Filtro de slots exclusivo da forja (`fuseSlotsEnabled`), independente de aprimoramento. Ausência de seleção continua significando todos os slots.
- Remoção **manual e experimental** de gemas: seletor de equipamento equipado, índice começando em zero, confirmação explícita e status HTTP. A bridge usa exclusivamente `POST /api/me/items/{itemId}/unsocket` com `{index, gamble: true, scrollItemId: null}`. Não há repetição automática.
- Resgate automático desativa a própria preferência persistida após confirmação de todas as diárias e semanais concluídas e resgatadas.

## Revisão de código: problemas encontrados e correções

| Problema | Efeito possível | Correção |
| --- | --- | --- |
| Época de GET inferida na chegada, não no início | Inventário do personagem anterior usado após switch | Captura de época e revisão antes de fetch/XHR; bloqueio durante switch; rejeição de respostas obsoletas |
| Fluxos de inventário concorrentes e fila que revalidava somente época | Lotes ou doadores consumidos por outra automação | Coordenador sequencial, montagem de um lote de forja por vez e validação pré-envio de IDs, raridades, slots, favoritos, alvos e configurações |
| POST de fuse/supreme/enhance descartava inventário completo | Requisições desnecessárias, saldo estimado e reutilização de IDs antigos | Aplicação de snapshot direto ou aninhado antes de resolver a bridge; aprimoramento e gemas consultam saldo/itens atualizados |
| Resultado parcial, falha de rede ou timeout com resultado incerto | Repetição de operação possivelmente já executada | Invalidação do snapshot, reconciliação com GET e bloqueio de mutações enquanto operação anterior está em trânsito no hook |
| Resposta "Item não encontrado." | Repetição do mesmo grupo de IDs | Quarentena dos IDs envolvidos até desaparecerem do inventário ou mudar personagem, além de nova consulta |
| Reservas de pergaminhos em pilha não eram exclusivas, e consumíveis podiam aparecer duplicados | Uso repetido de pergaminho inexistente ou contagem inflada | Reserva exclusiva por ID, deduplicação e leitura da quantidade atualizada após cada operação |
| Missões selecionadas uma única vez, sem desligamento | Claims redundantes e polling contínuo | Resposta /claim recalcula elegibilidade; desativa somente com listas válidas e não vazias, todas concluídas e resgatadas; não usa ready |
| Popup gravava todas as preferências a cada mudança | Preferências antigas podiam sobrescrever autoMissions desativado | Gravação somente da preferência alterada e sincronização visual da flag de missões |
| Token capturado de qualquer origem | Cabeçalho incorreto enviado à API do jogo | Captura restrita ao domínio e prefixo da API oficial; nenhuma credencial enviada ao popup |
| XHR acumulava listeners e lia responseText indiscriminadamente | Processamento duplicado ou exceção em responseType=json | Listener loadend de uso único, leitura JSON/texto segura e contabilidade de finalização |
| Inventários de gemas duplicados e tentativa cega de tiers altos | Contagem errada e POST desnecessário | Preferência pela representação gems, fallback quando aplicável e checagem de quantidade antes de supreme |
| Polling de personagem quando todas as automações estavam desativadas | GET desnecessários em aba oculta | Ativação condicionada aos toggles; parada imediata de polling de missões ao desligar |
| APIs Firefox baseadas em Promise recebiam callback | Carregamento e gravação inconsistentes | Caminho Promise separado quando browser.storage.local está disponível |

## Validação da versão anterior (histórico)

- `npm run check`: 17 arquivos JavaScript com sintaxe válida.
- `npm run validate:manifest`: Manifest V3 válido, versão 2.2.1.
- `npm test`: 34 testes aprovados. Inclui testes de Celestial, filtro de slots, conclusão de missões, snapshots de fuse/enhance/supreme, quarentena, switch, token de outra origem, payload de unsocket e rejeição de índice/revisão inválidos.
- Sem dependências adicionais e sem alterações enviadas ao GitHub.

## Limitações e decisões

- Testes executados com Node.js e respostas simuladas. Não houve sessão autenticada, chamadas reais à API nem teste de instalação/navegação em Opera GX, Chrome ou Firefox.
- A validação de troca de personagem e a fila protegem esta instância da extensão no navegador. Uma operação já enviada pode ser processada no servidor mesmo que o personagem seja trocado ou a resposta expire; múltiplas abas/instâncias não compartilham a fila.
- Para evitar repetir lotes indefinidamente, uma passagem por snapshot limita a forja a 20 lotes, aprimoramento a 20 passagens e atributos a 50 tentativas. Novos snapshots permitem novas passagens.
- Ao reativar após reset de missões, o usuário precisa ligar a opção manualmente. Ausência de seleção de equipamentos na forja segue o comportamento já existente em aprimoramento.
- A quarentena pode bloquear itens válidos do mesmo lote quando o servidor não identifica qual ID faltou. Ela é limpa ao ID desaparecer de um snapshot válido ou ao trocar personagem.
