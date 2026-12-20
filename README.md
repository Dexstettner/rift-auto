<p align="center">
  <img src="./repository-assets/banner.gif" alt="Auto Rift" width="100%">
</p>

# Rift Auto

Extensão para automatizar forja, aprimoramento, gemas, atributos, missões e alquimia no RiftStream.

## Instalação

Baixe o ZIP da extensão em [Releases](https://github.com/Dexstettner/rift-auto/releases). Escolha o arquivo `rift-auto-<versão>.zip`.

- **Chrome e Opera GX** — Extraia o ZIP em uma pasta fixa. Abra a página de extensões, ative o modo de desenvolvedor e carregue a pasta que contém `manifest.json`.
- **Firefox** — Abra `about:debugging#/runtime/this-firefox`, clique em **Carregar extensão temporária** e selecione o ZIP. Repita após reiniciar o navegador.

## Visão geral

Ajuste a **Escala da página** na Visão geral. Ela vale para todas as seções. Os links antigos para `#geral` abrem **Personagem → Atributos**, onde também está o contador de missões. Em **Equipamentos → Aprimoramento**, escolha os equipamentos e o limite dos doadores. **Sistema → Perfis e backup** permite restaurar cada seção separadamente.

Acompanhe na aba selecionada a classe, a conexão, o saldo, a mochila, as missões e o próximo duelo. O diagnóstico detalhado depende da aba principal. O painel usa leituras locais e sinaliza inventário com mais de 90 segundos.

Nos relatórios, escolha **Sessões**, **Histórico**, **Finanças**, **Roletas** ou **Duelos**. O diagnóstico e suas exportações ficam em **Ferramentas → Debug e diagnóstico**. CSV e JSON incluem todas as páginas. O diagnóstico é atual. Os demais relatórios reúnem os últimos sete dias do navegador, com até 200 sessões. Uma sessão começa ao ligar o bot ou iniciar o navegador com ele ligado. A duração inclui períodos sem atividade. Se o navegador fechar sem desligar o bot, a última leitura de saldo ou de saúde aproxima o fim da sessão.

Em **Visão geral → Relatórios → Sessões**, selecione uma execução ou acompanhe a mais recente. A cobertura indica quanto da duração foi observado. A disponibilidade usa somente esse período e inclui espera normal. Cada intervalo herda o estado do alarme anterior se o ritmo for o mesmo e o intervalo não ultrapassar 1,5 vez o previsto. O restante fica sem dados. Sessões antigas sem medições mostram um traço no tempo operacional.

As durações exportadas usam segundos. O atraso máximo é local, em milissegundos. Recuperações são tentativas de leitura identificadas entre consultas. Várias tentativas podem aparecer como uma. Forjas comuns e superiores são categorias separadas de tentativas com resposta válida. Falhas protegidas entram nas roletas, sem contar como perdas. Erros HTTP são parte do total de erros. Limpar o histórico de operações reduz as contagens, mas preserva os agregados de saúde e de saldo.

O ouro por hora usa a variação líquida entre leituras próximas do mesmo personagem. Gastos confirmados exigem um valor explícito na resposta. Estimativas não são somadas ao gasto confirmado. O saldo sem origem é uma aproximação por hora. Dados antigos podem não ter o detalhamento da 4.5.0.

## Primeiros passos

1. Recarregue o jogo e abra **Personagem**.
2. Marque como favoritos os itens que deseja preservar.
3. No ícone da extensão, abra **Configurações** e escolha as automações.
4. Ligue o bot pelo ícone. Confira o inventário e o saldo em **Monitor e finanças**. Consulte os motivos de espera em **Debug**.

**O limite da forja indica o resultado máximo.** Com **Raro**, a forja consome apenas itens Comuns e Incomuns. Aprimoramento e reciclagem têm limites próprios.

Em **Orçamento e estratégias**, configure os limites de gastos e o Pergaminho da Biblioteca. Para proteger itens, ative o pergaminho e escolha pelo menos uma raridade de destino e um tipo de item. A forja de auras é independente.

## Navegação

Clique na estrela ao lado de uma seção para movê-la para **Favoritos**. Clique de novo para devolvê-la à categoria original. **Recolher menu** mantém os favoritos acessíveis e amplia a área de conteúdo. Use **Abrir menu** para recuperar a busca e as categorias.

**Compacto** reduz os espaçamentos sem mudar a escala. O botão **↑ Topo** aparece ao rolar a página. Essas preferências de navegação são locais, compartilhadas entre as abas de configurações e independentes dos perfis e backups.

### Navegação por teclado

Use **Ir para a seção atual** no início do painel para pular o menu. Ao focar um ícone de ajuda, pressione **Esc** para fechar a descrição. Se ela tiver rolagem, use as setas verticais, Page Up ou Page Down.

Nos gráficos de chamadas e de ouro, use **Tab** para entrar e sair, **←** e **→** para examinar os intervalos e **Home** ou **End** para ir às extremidades. O foco permanece na posição selecionada durante a atualização dos dados.

### Atalhos no painel

Clique em **?** ao lado da busca para consultar os atalhos ou desativar as teclas avulsas. Eles funcionam fora de campos de edição.

| Tecla | Ação |
| --- | --- |
| `/` ou `Alt + Shift + F` | Buscar sem alterar o estado salvo do menu |
| `↑`, `↓` e `Enter` | Percorrer e abrir resultados, incluindo seções recolhidas |
| `Esc` | Sair da busca ou fechar a ajuda |
| `Alt + Shift + 1/2/3/4` | Visão geral, Perfis e backup, Inventário e alquimia ou Estatísticas |
| `Alt + Shift + Z` | Desfazer a última alteração de menu, favorito ou modo compacto nesta aba |
| `?` | Mostrar os atalhos |

O navegador e o sistema podem reservar combinações de teclas. As mesmas páginas continuam acessíveis pelo menu.

## Mensagens do painel

Durante a consulta, o painel indica o que está carregando. Se não houver registros, confira a janela de tempo e os filtros. Avisos de leitura antiga identificam dados que precisam de atualização.

Se uma ação do inventário ficar **sem confirmação**, use **Atualizar** e confira o resultado antes de tentar novamente. O painel não repete o comando automaticamente.

## Salvamento

O indicador abaixo de **Rift Auto** acompanha as gravações iniciadas nesta página. Aguarde **Alterações salvas** antes de fechar. O indicador descreve o último lote de gravações. Rascunhos de perfis continuam exigindo confirmação pelo botão correspondente.

Em caso de conflito, confira o valor atual antes de editar novamente. Se a edição estiver bloqueada, verifique a proteção do perfil e as sessões temporárias em **Perfis e backup**.

## Execução e energia

Em **Sistema → Execução e energia**, escolha a política desta instalação. A escolha é independente dos perfis de personagem.

| Modo | Personagem | Monitor da aba | Monitor independente | Proteção inicial |
|---|---:|---:|---:|---|
| Econômico | 60 s | 60 s | 5 min | Desligada |
| Equilibrado (padrão) | 20 s | 15 s | 2 min | Ligada |
| Prolongado | 20 s | 15 s | 1 min | Ligada |

Os intervalos de consulta são de referência. O bot pode aproveitar respostas recentes, reduzir leituras ociosas e esperar após erros. As missões em segundo plano mantêm 10 minutos e respeitam o reset informado pelo jogo. Ao trocar de modo, a proteção volta ao padrão da tabela. Você pode ajustá-la separadamente.

Quando o navegador permite, a extensão protege somente a executora contra descarte automático. Ao pausar ou transferir o controle, ela desfaz apenas a proteção que aplicou. Isso pode aumentar o uso de memória. No modo **Prolongado**, com o bot ligado e uma única aba principal, escolha de 30 minutos a 24 horas e clique em **Ativar por tempo limitado**. Autorize o acesso opcional à energia se desejar. Em navegadores compatíveis, a solicitação mantém o sistema ativo e permite que a tela apague. O consumo de bateria pode aumentar. O navegador ainda pode limitar abas e o sistema pode impor suspensão.

Use **Encerrar agora** para liberar a proteção ou **Revogar permissão** para também retirar o acesso. A proteção termina ao pausar, sair do modo Prolongado, detectar perda ou troca da executora ou atingir o prazo. Verificações e alarmes podem atrasar. Reiniciar o navegador exige nova ativação. Sem a API ou sem permissão, o monitor continua funcionando.

**Migração da beta.8 para a beta.9** · A nova permissão opcional exige atualização manual. Confira o procedimento no [histórico de versões](CHANGELOG.md#rift-auto-520-beta9).

A Visão geral mostra o último diagnóstico. O painel de energia guarda até 100 mudanças de estado e 1.440 verificações das últimas 24 horas. O percentual representa a fração de verificações agendadas em que a executora respondeu em condição operacional, inclusive ociosa. Leituras manuais e períodos sem medições não entram no percentual. Atrasos locais repetidos sugerem limitação de temporizadores. Eles não comprovam a causa nem o progresso do personagem.

## Execução em várias abas

Com o bot ligado, uma aba autenticada por perfil e origem do jogo assume as automações. As demais ficam em observação. Em **Debug → Integridade das automações**, confira a aba principal ou clique em **Assumir controle**. A transferência interrompe a sessão de duelos anterior. Se a aba fechar, outra elegível pode assumir. Sem suporte a Web Locks o bot mantém a execução bloqueada.

A partir da 5.2.0-beta.2, cada operação de escrita do bot registra uma pendência local antes do envio à página. Se a aba fechar, congelar ou perder a resposta, a próxima executora aguarda o prazo da tentativa e consulta o personagem antes de voltar a executar ações. A Visão geral e o Debug mostram a pausa. Se a rede estiver indisponível, a espera pode se prolongar.

O modo conservador devolve o orçamento reservado quando a extensão cancela a ação antes de enviá-la à página. Depois do envio, a tentativa continua contando para o limite, inclusive se o resultado ficar incerto. O fluxo de ouro usa as variações observadas no saldo.

O painel mostra a fila, o último ciclo, a última resposta, a última ação bem-sucedida e as pausas. Após 90 segundos sem atualizar o personagem, se uma automação precisar dele, o bot tenta uma leitura de recuperação. O navegador pode atrasar a verificação em abas suspensas.

O bot aguarda a volta da rede e aplica intervalos crescentes em falhas temporárias. Três respostas 400 seguidas pausam a operação por cinco minutos. Em 429, a espera vale para todas as chamadas do bot no perfil e respeita Retry-After quando disponível. Em 401, entre novamente e recarregue a aba afetada. Depois de um consumo incerto, aguarde a atualização dos dados antes de agir manualmente.

## Atalhos nas configurações

O cabeçalho fixo mantém a aba selecionada ao navegar. Inventário e alquimia, Duelos e Debug carregam automaticamente ao abrir. **Atualizar** repete a leitura da seção atual e atualiza a lista de abas. A seleção não transfere o controle das automações. Se houver várias abas, a principal é a primeira escolha. Se a selecionada fechar, escolha outra explicitamente.

Use a busca acima do menu. A pesquisa ignora acentos. Use as setas para escolher e Enter para abrir o resultado. A busca não ativa a opção.

Nas reservas de ouro e fragmentos e nos limites de recursos, digite um inteiro ou use K (mil), M (milhão) e B (bilhão). Exemplo: `1,5M` equivale a `1500000`. Clique para editar o número inteiro. Valores inválidos mantêm a preferência anterior. Nos totais do fluxo de ouro, passe o mouse para conferir o valor exato.

## Decisões e simulação

Em **Orçamento e estratégias**, use 1 para executar primeiro. Empates mantêm a ordem da lista. A reserva opcional protege materiais mesmo com lotes incompletos ou durante pausas. Exceções por equipamento só restringem os limites globais. A Biblioteca continua exigindo tipo e destino habilitados.

As metas usam o estoque ou valor observado, inclusive itens que você já possui. O saldo de ouro interrompe apenas atributos ao atingir ou cruzar o limite. Use a reserva de ouro para impedir gastos antecipadamente. As conclusões ficam salvas por classe, perfil e valor. A sequência de perdas da Forja Superior inclui falhas protegidas. Uma vitória na roleta zera a sequência. Forjas comuns, erros e resultados incertos não alteram a contagem.

Cada personagem e perfil mantém sua sequência ao recarregar ou transferir a aba. A extensão usa o identificador e a classe informados pelo jogo. Se faltar o identificador, a contagem é compartilhada pela classe no mesmo perfil. O botão em **Orçamento e estratégias → Metas e pausas** zera todas as sequências após confirmação. O início de uma nova sessão do navegador também as redefine. Alterar o limite ou desligar o bot preserva as contagens.

Em **Inventário e alquimia**, atualize e abra **Simular consumo do inventário**. A prévia usa o estoque atual e não executa ações. Os valores são estimativas. A prévia identifica a leitura do inventário e a revisão das preferências, sinaliza metas sem gravá-las e desconta os custos conhecidos por prioridade. O modo conservador inclui o uso já registrado no período. A projeção mostra o próximo atributo, uma tentativa por tipo de gema alta, um lote por alvo de aprimoramento e a próxima ação de alquimia. A forja considera até 20 lotes do estoque e para na primeira roleta. A chance usa apenas dados locais ainda válidos. Sem dados suficientes, o painel indica a consulta pendente ou o valor parcial. Novos itens e ganhos futuros ficam fora da conta.

## Perfis e backup

**Editar e comparar** abre um rascunho independente. Escolha outro perfil, marque **Só diferenças** e busque uma opção pelo nome. Revise antes de confirmar. Perfis ativos e protegidos geram uma cópia manual. A edição de modelos inativos preserva o estado do bot. Fechar a página descarta o rascunho.

**Mesclar perfis de um backup** permite ignorar, copiar ou substituir as opções de cada modelo. A cópia recebe outro identificador e fica sem classe. A substituição mantém nome e vínculo locais. Conflitos ambíguos, perfis protegidos e o perfil em uso permitem apenas ignorar ou copiar. O backup anterior fica disponível para restauração. Ao importar um arquivo completo por **Importar JSON**, a configuração geral é aplicada e a classe precisa ser confirmada pelo jogo.

**Usar na sessão** requer o bot pausado, fila livre e acesso a `storage.session`. A escolha vale para todas as classes neste navegador. Confira os limites antes de ligar o bot. Durante a sessão, as alterações de modelos e de opções de execução ficam bloqueadas. Escala e DEBUG continuam editáveis. O backup preserva as opções permanentes. **Encerrar sessão e restaurar opções** e a expiração da sessão restauram as preferências anteriores com o bot desligado. O fechamento da página de configurações não encerra a sessão.

Em **Perfis e backup**, use **Favoritar** para colocar um perfil no início da lista. **Proteger** bloqueia edição, renomeação, desvinculação, exclusão e substituição por importação. Enquanto o modelo protegido estiver ativo, desproteja-o antes de mudar suas opções. Escala e DEBUG continuam globais. A proteção evita alterações acidentais e não exige senha.

**Renomear** mantém a classe, as metas e a sequência de perdas da sessão. Para desfazer uma edição, escolha uma versão em **Histórico de perfis**, clique em **Revisar restauração** e confirme as diferenças. A confirmação desliga o bot. Um perfil excluído retorna como manual, com o mesmo identificador. Se o nome já estiver ocupado, renomeie o outro modelo primeiro.

O histórico fica neste navegador, fora do JSON. O limite é de 30 revisões por perfil em 30 dias, com até 1.200 registros no total. Edições rápidas em cinco segundos compartilham uma revisão. Exclusões ficam disponíveis por até sete dias. Sem a API IndexedDB, o histórico local guarda até 30 revisões no total. Se o banco estiver presente e a transação falhar, a gravação é interrompida.

Ao abrir as configurações na beta.5, os modelos antigos recebem identificadores únicos. Em **Revisar cópia anterior à migração**, é possível recuperar as preferências anteriores. A restauração mantém o formato atual.

Use **Duplicar** para criar uma cópia manual independente. **Exportar** na linha do perfil gera um JSON sem vínculo de classe, escala ou DEBUG. Em **Importar JSON**, nomes repetidos ganham um sufixo, sem substituir o modelo existente.

**Exportar preferências** salva o conjunto completo no formato V2. A importação completa substitui o conjunto após confirmação. **Revisar cópia anterior à importação** recupera o último estado substituído. Esse backup é independente dos backups de migração e atualização. O formato V1 continua aceito. Guarde um arquivo V1 se precisar voltar à beta.4.

Salve as preferências atuais como um modelo manual ou vincule o modelo a uma classe. A aba principal aguarda a confirmação da classe pelo jogo. Personagens da mesma classe compartilham o perfil no mesmo navegador. Ao mudar para uma classe sem vínculo, o bot recupera as preferências gerais.

Ao aplicar outro modelo sobre um perfil ativo, confira a prévia. A versão anterior fica salva como cópia manual e pode ser reaplicada. Reserve uma das 40 vagas para essa cópia. A escala e o modo DEBUG permanecem globais ao aplicar modelos. Se o JSON trouxer configurações diferentes para o perfil ativo e para a seção principal, a importação será interrompida.

Se duas janelas alterarem o mesmo limite, confira o valor salvo antes de repetir a edição. Campos diferentes são mesclados. Reabra as configurações e recarregue as abas do jogo depois de atualizar a extensão.

Confira os avisos por seção antes de ligar o bot. A importação de JSON e a restauração mostram as diferenças e deixam o bot desligado após a confirmação. Exporte as estatísticas em separado. A partir da 4.3.0, cada atualização assistida substitui o backup local anterior de preferências.

## Debug

Em **Ferramentas → Debug e diagnóstico**, consulte o diagnóstico das automações e gere um resumo dos dados locais. Para acompanhar as mensagens da extensão, ative **Modo DEBUG** e selecione a aba do jogo. Ao recarregar o jogo, o console tenta se reconectar à mesma aba. Se ela for fechada, escolha outra no cabeçalho.

Cada aba guarda em memória até 300 mensagens do bot e do hook. Recarregar ou fechar a aba apaga o registro. **Pausar visualização** mantém a coleta ativa. **Copiar** inclui apenas as mensagens visíveis e **Limpar** apaga todo o registro da aba selecionada. Confira o texto antes de compartilhá-lo.

### Diagnóstico e suporte

Escolha a aba do jogo e use **Atualizar**. Expanda **Condições avaliadas** para comparar valores atuais e exigidos até o primeiro impedimento de cada automação. O inspetor mostra até 200 eventos recentes em memória, incluindo cancelamentos locais. O número da chamada permite localizar um alerta. As perdas na roleta têm filtro próprio.

Peças sem dados obrigatórios, com tipo desconhecido ou raridade inválida ficam isoladas até uma leitura válida. Se o servidor informar custo diferente do previsto, alterar a chance ou omitir dados obrigatórios de uma roleta, o bot suspende as próximas tentativas correspondentes. O gasto anterior já ocorreu. Confira o inventário antes de usar **Liberar bloqueio**. A troca de personagem ou recarga do jogo limpa os bloqueios locais.

Em **Integridade e suporte → Apenas avisar, sem bloquear**, você pode marcar a divergência de chance, a de custo ou ambas. As duas opções começam desmarcadas. Marcar uma delas converte os bloqueios correspondentes em avisos e permite retomar o consumo. Desmarcar volta a bloquear novas divergências. Uma roleta inesperada, um resultado incompleto ou um custo inválido continuam bloqueando o consumo afetado.

**Baixar relatório de suporte** gera um JSON local da última leitura, com versão, família e versão principal do navegador, preferências técnicas, verificações, filas, chamadas e falhas. Os últimos 100 logs do modo DEBUG aparecem por categoria, horário, origem e severidade. O relatório omite nomes, credenciais, URLs, mensagens livres e corpos de rede. Nada é enviado automaticamente.

## Desempenho da API

Em **Estatísticas → Desempenho da API**, escolha o período, a origem e a visibilidade. O painel usa toda a janela selecionada e compara as duas metades por rota. Os dados de origem e as consultas evitadas começam na 4.2.6. O histórico anterior continua nas estatísticas usuais. A espera somada pode incluir chamadas simultâneas.

Presets são compartilhados entre consultas concorrentes na mesma aba, expiram em um minuto e são invalidados durante edições. A forja reutiliza regras por até 30 minutos e histórico por até 15 segundos. Uma tentativa invalida o histórico anterior. A alquimia ociosa reavalia em até 90 segundos ou antes se detectar mudança nos recursos observados. Com apenas o monitor ativo, as leituras de apoio do personagem podem passar de 20 para 60 segundos.

## Missões

Em **Atributos**, **Monitor e finanças** e **Debug e diagnóstico**, o contador usa a última renovação diária informada pelo jogo. Quando o prazo termina, aguarda nova leitura sem inventar um horário.

Com o bot ligado, as recompensas diárias e semanais são resgatadas automaticamente. A extensão acompanha as respostas de `/missions` e reaproveita os dados de `/claim`. Na aba oculta, consulta as missões a cada dez minutos. Após todos os resgates, aguarda o horário de `dailyResetsAt` informado pelo jogo.

## Alquimia

Em **Inventário e alquimia**, escolha os tipos e limites de destruição antes de ativar a reciclagem. **Reciclar continuamente** permite várias destruições mesmo com XP cheio. Com o limite de nível em zero, qualquer nível é elegível.

Para criar automaticamente, escolha os tipos e raridades de saída, defina a reserva de fragmentos e ative **Criar continuamente**. O rodízio continua sendo o padrão. Por demanda, o bot completa lotes de forja já iniciados com peças disponíveis. A meta conta peças não equipadas por tipo e raridade, incluindo as protegidas. O modo de menor estoque prioriza a combinação menos abundante. A reciclagem exclui as combinações marcadas durante a criação automática. Confira também os filtros de forja e aprimoramento.

Em **Inventário e alquimia**, filtre as peças e confira o destino previsto antes de ativar as automações. As reservas protegem materiais da forja, do aprimoramento e da reciclagem. A comparação com o equipado usa o nível. As melhores peças são ordenadas por raridade e depois por nível.

O simulador consulta as chances ao abrir e reutiliza as regras por 30 minutos e o histórico por 15 segundos. Sem histórico válido, o valor parcial considera só a base e o pergaminho. Use **Atualizar** para repetir a leitura. A estimativa supõe sucesso na primeira tentativa de cada lote e usa o nível informado para peças de base ausentes. O pergaminho é hipotético. A simulação não gasta recursos.

Ao atingir o percentual de ocupação configurado, a criação automática pausa e a forja pode ganhar prioridade. Sem capacidade conhecida, um limite ativo também pausa a criação. Não há venda automática.

## Duelos

Com o jogo aberto e o bot ligado, entre em **Duelos**. O painel consulta a arena ao abrir. Escolha as classes preferidas, o critério de seleção e a energia a preservar. Outras classes só entram na seleção quando nenhuma das marcadas está disponível. Sem seleção, todas participam. **Iniciar sessão** pode consumir energia imediatamente. Uma derrota pode reduzir sua honra.

A sessão é contínua. A próxima luta aguarda a reposição da energia gasta. O popup conta Duelos como uma automação enquanto a sessão estiver ativa. Você pode fechar as configurações. Para encerrar, use **Parar** ou desligue o bot. Recarregar a aba do jogo ou trocar de personagem também encerra a sessão. A aba do jogo reúne até 500 resultados do histórico do servidor e dos combates observados. A troca de personagem ou recarga limpa o registro em memória. O painel agrupa nomes iguais e indica classes desconhecidas.

A estratégia **Adaptativa** compara o ganho e a perda de honra, considerando diferenças relativas de nível, poder, honra e até cinco ataques recentes contra cada adversário. É uma classificação de risco, sem percentual de vitória. O alvo e o horário previstos podem mudar na consulta antes do combate.

Separe nomes completos por vírgula para excluir adversários em todas as classes. A lista, o critério de seleção, a reserva e a pausa ficam salvos neste navegador, fora dos backups de perfis. A sessão usa a lista confirmada no início. Defina quantas derrotas consecutivas em ataques devem pausar a sessão. Zero mantém a sessão contínua. Para retomar, clique em **Iniciar sessão**.

## Atualização

Pause o bot. Em **Sobre e atualizações**, clique em **Verificar agora**. Para testar pré-lançamentos, selecione **Estável e beta**.

No Chrome e Opera GX, use **Atualizar agora** e autorize a pasta instalada. No Firefox, carregue o novo ZIP manualmente. Recarregue o jogo antes de retomar.

[Histórico de alterações](CHANGELOG.md)

[Planejamento das próximas versões](ROADMAP.md)

## Desenvolvimento

Use Node.js 24. Execute `npm ci --ignore-scripts` e `npm run build`. Carregue **dist/extension** no navegador. Após editar o código, repita o build e recarregue a extensão e o jogo.

| Pasta | Conteúdo |
| --- | --- |
| `src/automation` | Regras e ações do bot |
| `src/content` | Integração com o jogo, sessão e inventário |
| `src/background` | Processamento em segundo plano |
| `src/shared` | Rotas, histórico, armazenamento e utilitários |
| `src/ui` | Popup, configurações e estatísticas |
| `src/updates` | Verificação e instalação de versões |
| `src/assets` e `src/vendor` | Imagens e bibliotecas externas |
| `scripts` e `tests` | Build, validação, publicação e testes |

O build usa esbuild para agrupar os módulos internos de cada pasta `modules/` nas entradas que os importam. O navegador recebe scripts clássicos em uma única pasta, compatível com o atualizador. Use nomes únicos e referencie os arquivos pelo nome final no manifesto e no HTML. A pasta `dist/extension` é recriada a cada build.

O arquivo `src/shared/modules/policy.js` reúne o catálogo, os intervalos em milissegundos e os códigos de bloqueio. O comando `npm run check` valida a sintaxe e aplica `checkJs` aos módulos listados em `tsconfig.check.json`.

Antes de publicar, rode `npm run lint`, `npm run validate:manifest`, `npm run check` e `npm run test:coverage`.

### Testes visuais

Com Node 24 e as dependências instaladas, execute no CMD:

```cmd
npx playwright install --only-shell chromium && npm run test:visual
```

O Playwright abre os arquivos compilados no Chromium com APIs da extensão simuladas e bloqueia tráfego HTTP. Use a variável opcional `RIFT_CHROMIUM_PATH` para apontar para um executável Chromium local compatível. Os testes funcionais continuam independentes da instalação do navegador.

A matriz cobre 14 seções em dez configurações e o popup. Verifica escalas internas de 90%, 100%, 110%, 125% e 130%, janelas estreitas e duas simulações de DPI. A tolerância de alinhamento é de um pixel CSS. Em 110%, compara a imagem da marca e do estado de salvamento entre abas na mesma execução. Também verifica a restauração da escala após falha de gravação.

Consulte `dist/visual/resultados.json` e os PNGs. Os workflows de CI e publicação retêm essas evidências por sete dias. O teste não substitui comparação visual com versões anteriores, DPI nativo do Windows ou validação com a extensão instalada.

### Integração entre contextos

Use `npm run test:integration` para compilar e executar apenas os testes de comunicação. Os comandos `npm test` e `npm run test:coverage` também os executam.

A suíte carrega os scripts distribuídos em contextos Node separados. Dois painéis compartilham armazenamento com o background e a aba simulada. A página recebe cópias das mensagens do conteúdo. Os testes usam IndexedDB em memória e respostas HTTP locais, sem login ou chamadas ao jogo. A simulação cobre callbacks do Chrome na leitura de preferências e Promises. O ciclo de vida do navegador e a interface ainda exigem validação em navegador real.

### Cobertura dos contratos

Use a versão atual do Node 24 com suporte a `--test-coverage-include-all`. O comando `npm run test:coverage` compila a extensão e roda a suíte completa. A cobertura é agregada apenas para os arquivos explícitos de `include` em `tsconfig.check.json`, inclusive fontes nunca carregadas. O mínimo é 95% para linhas e funções e 85% para ramificações. A pipeline falha ao ficar abaixo de qualquer limite.

Ao incluir um módulo, verifique seus tipos com `npm run check:types` e teste a fonte diretamente. Testes executados sobre o pacote em `dist` continuam na suíte, mas o Node pode atribuir a execução apenas ao pacote. Para rodar a suíte sem instrumentação, use `npm test`.

### Testes no Windows

Na raiz do projeto, use o CMD com Node.js 24.

```cmd
npm ci --ignore-scripts && npm test
```

O build, os testes do instalador e a geração da release usam as dependências do projeto. A criação e a conferência dos arquivos ZIP dispensam instalar zip.exe ou unzip.exe. Em **Debug**, confira as APIs disponíveis antes de testar a instalação assistida.
