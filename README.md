# Rift Auto 4.0.0-beta.1

Extensão Manifest V3 para o RiftStream. O popup tem um interruptor geral e um atalho para **Configurações**. A página abre em uma aba própria e salva as mudanças no armazenamento local da extensão.

## Guia da beta

Com o bot pausado, configure **Orçamento e estratégias**. Os controles novos começam desligados. Para observar sem consumir, desative as automações de escrita, marque **Monitorar sem automações de consumo** e ligue o bot. O controle de monitoramento solicita leituras mesmo sem automações e não desliga as que já estiverem selecionadas.

### Limites por período

O modo conservador reserva ouro estimado, peças, gemas e pergaminhos **antes** da operação automática. O valor zero impede o uso daquele recurso. Se o custo necessário não estiver disponível ou o serviço falhar, a ação é interrompida. A reserva mínima de ouro continua valendo. Atributos sobem um ponto por tentativa. O custo da forja é calculado com os níveis dos itens e pode divergir do débito do servidor.

As abas compartilham as reservas em armazenamento local. Os períodos seguem o relógio local. No modo de seis horas, os blocos começam às 00h, 06h, 12h e 18h. Trocar o período reaproveita as horas já contabilizadas. O contador mede exposição por tentativa e inclui falhas, respostas incertas, cancelamentos após a autorização e itens preservados. Em combinações em lote, cada etapa soma três gemas. Ações manuais e gastos feitos diretamente no site ficam fora dos limites.

### Inventário, diagnóstico e saldo

A última aba que atualizou o monitor fornece o diagnóstico. Equipamentos em espera incluem reservas pendentes e peças sem confirmação de presets. Os elegíveis são o subconjunto dos disponíveis que forma lotes completos segundo slot e raridade, antes da análise de preço e probabilidade. Os dados antigos recebem indicação ao reabrir o painel. A atualização manual continua disponível em **Inventário e alquimia**.

O painel mostra a hora atual e as 23 anteriores com leitura ou reserva. As entradas e saídas são diferenças entre saldos confirmados. Ganhos e gastos simultâneos podem se compensar. Recarregar, alternar abas de origem, trocar o personagem ou ficar cinco minutos sem leitura reinicia a referência. A primeira leitura não é receita. Os agregados são mantidos por até 168 blocos horários, com expiração ao gravar. Limpar o histórico de chamadas não zera o orçamento.

### Sorte e proteção

Em **Estatísticas**, o número esperado de sucessos é a soma das chances informadas pelo jogo para a amostra. A taxa esperada é a média dessas chances. A taxa real usa as mesmas tentativas. Erros e registros sem probabilidade ficam fora da comparação. As falhas protegidas entram como tentativas sem sucesso e ficam separadas das perdas de peças.

A Biblioteca exige ativação, pelo menos uma raridade de destino e um tipo autorizado. Se houver dois pergaminhos compatíveis, a prioridade padrão é Sorte. O filtro de chance mínima pode impedir a tentativa. O uso de proteção reduz a chance em cinco pontos percentuais e não protege ouro nem pergaminho. A opção de auras depende da forja geral, respeita a raridade máxima e exclui auras VIP e promocionais. Não há automação de duelos nem bloqueio adicional por exclusividade.

## Pacote único

Use o projeto completo no Git. A release publica apenas `rift-auto-4.0.0-beta.1.zip` e o SHA-256. O mesmo manifesto declara o service worker para Chromium e os scripts em ordem para Firefox. O arquivo de instalação contém apenas os arquivos de execução.

### Migração

Para usar a instalação assistida a partir da 3.7.1, instale primeiro a 3.7.2 enquanto ela for a última release. Se a 4.0.0-beta.1 já estiver disponível, pause o bot, extraia o ZIP universal na pasta atual, recarregue a extensão e depois a aba do jogo. Mantenha o perfil e a pasta de instalação.

### Firefox

Em `about:debugging#/runtime/this-firefox`, clique em **Carregar extensão temporária** e selecione o ZIP universal ou o manifesto extraído. O pacote não é assinado. Repita a instalação após reiniciar o Firefox. A verificação de releases aponta para o ZIP comum. Para atualizar uma pasta extraída, pause o bot, substitua os arquivos e recarregue a extensão e o jogo.

## Atualizar para a beta no Chrome e Opera GX

Pause o bot e aguarde as operações em andamento. Abra **Sobre e atualizações**, selecione **Estável e beta**, clique em **Verificar agora** e depois em **Atualizar agora**. Autorize a escrita na pasta instalada. Após a recarga, confira a versão 4.0.0-beta.1. Recarregue o jogo antes de religar o bot.

### Execução das automações

O script isolado monta os nomes das mensagens sem acessar o catálogo da página. O hook em `MAIN` valida os comandos e escolhe os endpoints. Recarregue todas as abas do jogo após atualizar para encerrar os scripts da versão anterior.

O módulo `automation.js` controla as travas, a rotação de candidatos e a resposta das chamadas. A forja monta um lote por vez em `fusion.js`. O planejamento e a validação antes do envio consultam o saldo disponível em `planner.js`.

Quando o resultado de uma alteração é incerto, o bot aguarda uma leitura atual do inventário antes de enviar outra operação de consumo. A reserva temporária de cada item também possui um prazo de expiração. Gemas Supremas e Prismáticas mantêm filtros e índices independentes. Com reserva de ouro configurada, uma fusão de gema de tier alto sem custo conhecido é ignorada.

### Sessão, inventário e fila de requisições

O manifesto carrega os três módulos antes de `content-state.js`, que cria uma instância por aba e fornece o contexto das automações.

- `character-session.js` controla pausa, retomada, expiração e troca de personagem. Uma troca já processada não reinicia a sessão.
- `inventory-tracker.js` acompanha reservas e itens consumidos ou rejeitados. O inventário só aceita respostas atuais.
- `request-manager.js` envia uma operação por vez e associa cada resposta ao pedido e ao personagem de origem. Uma pausa cancela a espera local e o trabalho ainda na fila. Uma requisição já enviada pode ter sido processada no servidor.

Depois de uma atualização, recarregue a aba do jogo. Se uma alteração de inventário ficar sem confirmação, aguarde uma nova leitura antes de repetir a ação.

### Rotas e inicialização

O manifesto carrega `routes.js` e `page-hook.js` no contexto MAIN em `document_start`. A automação e as preferências ficam no contexto isolado. Após atualizar, recarregue cada aba do jogo para substituir o hook anterior. Depois de religar o bot, use **Atualizar personagem** e confira a nova chamada em **Estatísticas**.

O catálogo de `routes.js` define os métodos, caminhos, validações e nomes de operações usados pelo hook e pelo histórico. Para incluir uma operação, registre o comando, valide seus parâmetros em `resolve` e atualize os testes de contrato. As categorias exclusivas do histórico não aceitam comandos.

### Dependências e permissões

Os ciclos de gemas, aprimoramento, atributos e forja recebem a época do personagem, o contexto e as travas. Cada ciclo consulta os dados atuais no contexto. Uma troca ou invalidação interrompe o uso do inventário anterior.

Em Configurações, `panel-lifecycle.js` carrega antes de `presence-panel.js` e `insights.js`. O painel de presença usa o relógio de 1 s e a consulta local de 5 s apenas em Inventário e Estatísticas. Estatísticas também usa uma leitura a cada 15 s. Ao ocultar a página, os painéis liberam os temporizadores e descartam leituras pendentes. Ao voltar, atualizam os dados sem repetir ciclos perdidos.

| Acesso | Uso |
| --- | --- |
| `storage` | Preferências, sessão e atualização |
| `alarms` | Expiração do histórico e verificação de releases |
| `riftstream.com.br` | Identificação das abas do jogo e carregamento dos scripts |
| `api.github.com` | Metadados e download dos arquivos de release |
| `release-assets.githubusercontent.com` | Download após redirecionamento do GitHub |

O hook em MAIN continua usando o endereço da API definido em `routes.js`. A chamada parte da página do jogo e segue as regras de origem do navegador. A extensão não precisa de uma permissão própria para o domínio da API. Consulte a [documentação de rede do Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests). O instalador bloqueia atualizações que ampliem permissões.

### Conferência de dados locais

Em **Sobre e atualizações**, use **Gerar resumo**. A extensão lê as preferências locais e as chamadas dos últimos sete dias. Exibe o ID da extensão, as quantidades e duas assinaturas curtas SHA-256. **Copiar resumo** usa a área de transferência somente ao clicar. O resumo não altera registros e não serve para restauração. Pausa, metadados de versão e configuração do verificador não entram no cálculo. Chamadas novas ou que completarem sete dias mudam a assinatura do histórico.

Para comparar duas versões com esse recurso, pause o bot, aguarde as requisições terminarem e copie o resumo antes de atualizar. Gere outro após a recarga, no mesmo perfil, antes de religar o bot. Compare o ID e as assinaturas. O resumo da versão instalada mudou se o número da versão avançou, mesmo que as preferências e as estatísticas tenham sido preservadas.

**Estatísticas** mostra a média em milissegundos de todas as chamadas na amostra, inclusive erros e perdas. A última operação e seu resultado respeitam o período e o filtro de operações. **Sobre e atualizações** exibe a próxima verificação prevista pelo agendamento do navegador.

O popup mostra o tempo desde que o bot foi ligado na sessão atual do navegador. O tempo inclui períodos em que o navegador está aberto e o jogo não está em foco. Fechar o popup ou suspender o service worker mantém o início da contagem. Desligar o bot, reiniciar o navegador ou recarregar a extensão inicia uma nova sessão.

O contador soma os sete interruptores de automação e as opções de reciclagem e avanço de alquimia. Passe o mouse sobre o número para ver a lista. Uma automação habilitada pode estar aguardando itens ou ter filtros vazios. A contagem permanece visível com o bot desligado.

A página de configurações lembra a última seção, respeitando links diretos. O banner aparece quando há uma versão anterior conhecida e fica visível até ser dispensado. O histórico e as preferências pertencem ao perfil do navegador.

## Instalação e atualização no Chrome e Opera GX

1. Extraia o ZIP e localize a pasta com o arquivo manifest.json.
2. Para atualizar sem perder as preferências, substitua os arquivos da instalação anterior na mesma pasta e recarregue a extensão. Para instalar no Chrome ou Opera GX, ative o modo do desenvolvedor na página de extensões e use **Carregar sem compactação**.
3. Recarregue a aba do RiftStream e abra o personagem. Mantenha apenas uma instância do bot e uma aba do jogo para automação.
4. Abra **Configurações**, escolha as automações e ligue o bot pelo popup. O interruptor começa desligado quando ainda não há uma escolha salva.

Ao desligar, o bot suspende novas requisições, consultas periódicas e ações do painel. Os filtros continuam salvos. Uma requisição já enviada pode terminar no servidor. Ao religar, o bot busca um inventário atualizado antes de consumir itens.

## Configurações

- **Geral** controla escala da página, aprimoramento, atributos, missões e depuração. O resgate desliga após todas as missões diárias e semanais terem sido resgatadas. Reative após a renovação das missões.
- **Forja** usa o teto de **saída** e os slots marcados. Na migração, o número salvo passa a representar o resultado máximo. Raro usa apenas Comuns e Incomuns. Arcano usa até Imortais. Para consumir Arcanos selecione Celestial. O valor legado Evento corresponde à saída Lendário e o antigo Comum pausa a forja. A fila reconfirma o limite no armazenamento antes do envio e cancela em caso de divergência. Aprimoramento e reciclagem continuam independentes. Quatro Arcanos do mesmo slot podem ser selecionados para criar um Celestial em arma, elmo, armadura ou anel. Se o servidor retornar HTTP 400 ou 422 na forja, a extensão aguarda cinco minutos para tentar novamente o mesmo tipo e raridade na mesma aba. Celestiais não participam como insumo de forja. Equipamentos favoritos, equipados, com gemas, sigilos ou em presets ficam protegidos contra consumo. Se a leitura dos presets falhar, os doadores ficam bloqueados.
- **Gemas** separa a combinação baixa, a criação de Supremas e a criação de Prismáticas. Marque os tipos de cada etapa superior. Sem filtro individual de gemas baixas, a combinação em lote inclui todos os tipos elegíveis.
- **Orçamento e estratégias** reúne reserva de ouro, chance mínima da forja, quantidade de doadores (1–30), filtros de gemas baixas e alquimia automática. Custo e chance são estimativas. Com reserva positiva, atributos sobem um nível por vez.
- **Inventário e alquimia** permite atualizar dados, comparar equipamentos, organizar baús, criar com fragmentos e subir o nível de alquimia. Quando há várias abas do jogo, selecione uma e atualize. A seleção afeta apenas as ações manuais do painel. O resumo desta aba zera ao recarregar. O painel financeiro persiste no perfil.

A reciclagem automática vem desativada. Quando ativada, destrói permanentemente itens dos slots marcados até o limite escolhido, incluindo Evento a partir de Épico e permitindo até Imortal, no máximo um a cada 30 segundos por aba enquanto houver espaço na barra de XP. Escolha os filtros antes de ativá-la.

## Atividade do personagem

Abra **Estatísticas** ou **Inventário e alquimia**. O painel mostra cada aba do jogo separadamente, com canal, estado, última atividade, limite de AFK, tempo restante e última sincronização. O relógio usa horários locais. A cada cinco segundos, o painel visível consulta os dados já disponíveis nas abas. Nenhuma chamada extra é enviada à API do jogo.

Com o bot ligado e dados recentes, o título e o ponto do favicon acompanham o estado calculado. O jogo fornece o PNG usado como base do ícone. Quando esse PNG não está disponível, a extensão preserva o ícone original. Sem canal ou com AFK, o título exibe [OFF]. Com canal e dentro do prazo, exibe [ON]. O indicador estima a atividade do personagem, sem garantir a disponibilidade da live ou uma conexão WebSocket.

Após dois minutos sem dados de presença, o painel sinaliza dados desatualizados e a extensão devolve o título e o ícone ao site. A pausa, a troca de personagem e o erro 401 também interrompem a sincronização visual. O bot não envia mensagens de chat nem executa ações para renovar a presença.

## Foco, GPU e execução em segundo plano

A aceleração gráfica afeta o trabalho de renderização do navegador. O agendador do bot usa temporizadores, mensagens e respostas HTTP. Não consulta o estado da GPU nem usa quadros de animação como relógio. O jogo pode ter custo de renderização e comportamento próprios.

| Estado do documento | Personagem | Missões automáticas |
| --- | --- | --- |
| Visível e focado | Aproveita dados recentes. Se faltarem, solicita atualização ao vencer o prazo de 20 s. | Usa as respostas observadas do jogo. Ligar o bot ou habilitar as missões também pode disparar uma consulta. |
| Visível sem foco | Mesma regra de atualização. | Consulta ao entrar em segundo plano se estiver no prazo e depois a cada 10 min. |
| Oculto, por exemplo em outra aba | Mesmo prazo nominal, sujeito a atrasos. | A mesma regra de segundo plano se aplica. |
| Congelado ou descartado | O agendador para. Após descongelar, reavalia os prazos. O descarte exige recarga. | Retoma apenas se habilitado e com a sessão válida. |

A consulta periódica de personagem depende de pelo menos uma automação que use seus dados. Uma resposta atual pode adiar a próxima leitura. O intervalo real no histórico inclui latência, outras consultas e falhas. Nenhum desses prazos garante a renovação do estado online do jogo.

O Chrome documenta que, sob condições de limitação intensiva, temporizadores encadeados de abas ocultas há mais de cinco minutos podem ser verificados cerca de uma vez por minuto. Isso depende também de silêncio, cadeia de temporizadores e uso de WebRTC. A proteção contra descarte automático não impede o congelamento, a suspensão do computador ou o encerramento da aba.

### Ensaio local da versão 3.6.8

Chromium 158.0.8127.0 em Linux sem interface gráfica. Dois documentos visíveis na mesma janela, um com foco e outro sem foco, medidos por 42 segundos em cada modo. O teste carregou os módulos reais de agendamento e correlação e simulou as respostas sem dados novos do jogo. Os tempos são relativos ao início, arredondados em milissegundos.

| Composição gráfica | Foco do documento | Mensagens de personagem (ms) | Mensagens de missões |
| --- | --- | --- | --- |
| Ativa | Sim | 4, 20003, 40003 | 0 |
| Ativa | Não | 2, 20002, 40002 | 1 |
| Desativada | Sim | 4, 20004, 40005 | 0 |
| Desativada | Não | 2, 20002, 40002 | 1 |

A composição foi conferida via SystemInfo.getInfo. O dispositivo era SwiftShader, que usa software. Os quatro cenários mantiveram cerca de 20 s entre mensagens. A amostra curta não mede uma GPU física, consumo de energia, tráfego HTTP real ou uma janela minimizada. Os testes de aba oculta e retomada após seis horas usam relógio simulado em tests/lifecycle.test.cjs.

### Comparação no Windows

1. Use o mesmo perfil, uma aba do jogo, o mesmo personagem, as mesmas automações e o mesmo plano de energia. Confira o estado efetivo da composição em chrome://gpu ou opera://gpu após reiniciar o navegador.
2. Para cada modo de aceleração, observe pelo menos 15 minutos em cada condição. Primeiro deixe o jogo focado, depois visível com outro aplicativo em foco, em seguida em outra aba e por fim minimizado. Anote os horários de início e fim. Mantenha constantes os limitadores do Opera GX, a economia de energia e o áudio.
3. Consulte Estatísticas após cada rodada. Filtre por Consulta de personagem, confira os intervalos entre horários e conte erros e pausas longas. Compare o uso de CPU e GPU no Gerenciador de Tarefas. Abrir as configurações durante a coleta pode alterar o foco.
4. Se o painel parecer parado, compare a hora do último evento com a hora de atualização do painel. Confira também se a aba foi congelada ou descartada. Uma alteração no título do jogo por si só não comprova perda de atividade no servidor.

Referências do Chromium e Chrome

- [Composição acelerada por GPU](https://www.chromium.org/developers/design-documents/gpu-accelerated-compositing-in-chrome/)
- [Limitação de temporizadores](https://developer.chrome.com/blog/timer-throttling-in-chrome-88)
- [Ciclo de vida das páginas](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)

## Reconexão após inatividade

Com o bot ligado, a extensão solicita ao navegador que mantenha as abas do RiftStream na memória. Isso pode aumentar o consumo de RAM. Ao desligar, ela desfaz apenas a proteção aplicada por ela. O navegador ou o sistema ainda pode interromper uma aba.

**Atualizar personagem** testa a comunicação antes da consulta. Se a aba já foi descartada, o painel tenta recarregá-la. Se a página está carregada e continua sem responder, o painel pede confirmação antes de recarregar. Depois de atualizar a extensão, reabra também as configurações. Se a sessão expirou, entre no jogo e abra Personagem.

O total filtrado do período aparece separado da amostra. Compare a hora da última chamada com a hora de atualização do painel. Se apenas a segunda avançar, confira o filtro, o interruptor do bot e a conexão com o jogo. Uma falha ao gravar o histórico local permite até três novas tentativas com a mesma chave. Fechar a aba ou perder o contexto da extensão pode interromper essas tentativas.

## Estatísticas e ajuda

Os 28 controles em **Orçamento e estratégias** e **Inventário e alquimia** têm um botão de ajuda. Passe o ponteiro, toque no ícone ou navegue com Tab. Escape fecha a explicação.

A aba **Estatísticas** mostra as chamadas da extensão nas últimas 1, 6 ou 24 horas ou nos últimos 7 dias, agregadas entre as abas deste perfil. A contagem começa ao instalar a versão 3.0.0. Uma operação equivale a uma chamada HTTP enviada pela extensão. Uma prévia e sua execução contam separadamente. Requisições independentes do site e comandos bloqueados antes do envio ficam de fora.

- Selecione todas as chamadas, somente ações, somente consultas e prévias ou uma operação específica. O filtro é aplicado antes do limite N. O padrão é 0, que inclui todas as chamadas disponíveis. A janela inicial é de 24 horas.
- Os cartões e os dois gráficos usam a mesma amostra. O gráfico usa intervalos de 5 minutos, 15 minutos, 1 hora ou 6 horas, conforme a janela escolhida. A marca cinza de 2 px indica volume zero. As barras por operação comparam volumes. As taxas de erro usam o total de chamadas da linha.
- Sucessos representam respostas HTTP bem-sucedidas sem falha identificada. Perdas de roleta em forjas e gemas altas aparecem separadamente. Erros incluem falhas HTTP, rede, tempo limite e resultados não reconhecidos. Um timeout não comprova que a ação foi desfeita. Um retorno tardio não conta novamente.
- Clique em um cartão para filtrar o histórico por resultado. Clique em uma linha para selecionar a operação e ir ao histórico. A tabela inclui todo o período, mesmo com limite N nos gráficos. A roleta aparece em Forja Superior, Gema Suprema, Gema Prismática e no histórico antigo de forjas. Navegue de dez em dez registros. A aba visível é atualizada a cada 15 segundos ou pelo botão Atualizar.

### Forja e Forja Superior

**Forja** reúne tentativas garantidas. **Forja Superior** reúne as que podem falhar. A classificação usa a chance informada pelo servidor, depois a previsão com bônus e pergaminho. Sem ambas, usa a raridade de saída a partir de Lendário como indicação de roleta. Uma perda explícita sempre entra em Forja Superior. As tentativas antigas ficam em **Outros** até expirarem.

A linha Forja Superior e os cartões de sucesso e perda com esse filtro usam apenas roletas concluídas. Por exemplo, 8 sucessos, 2 perdas e 1 erro representam 80% de sucesso e 20% de perda em 10 roletas, com 1 erro em 11 chamadas. As barras representam o volume total, incluindo erros.

### Ritmo das consultas de personagem

O painel usa o filtro de operações e a amostra N. Selecione **Consulta de personagem** e defina N como 0 para acompanhar todo o período. O tempo desde a última consulta considera o evento mais recente da amostra entre as abas do perfil. Ele é atualizado junto com o painel.

- **Intervalo** mede o tempo entre inícios de duas consultas automáticas consecutivas na mesma aba e na mesma execução do personagem. O intervalo pertence à consulta mais recente do par. A anterior pode estar fora da amostra. A pausa, a recarga e a troca de personagem interrompem a sequência.
- **Atraso** mede quanto o agendador passou do prazo ao solicitar uma consulta periódica. O painel destaca atrasos de pelo menos 5 segundos. Esse limite serve para diagnóstico e não altera a frequência das consultas. Chamadas imediatas ou de recuperação não têm prazo periódico para comparar.
- Um intervalo longo sem atraso pode ocorrer quando o jogo já forneceu dados recentes. Uma aba congelada pode atrasar o agendamento. O indicador não determina a causa e não mede a presença no servidor.
- Em **Histórico**, a linha da consulta mostra o estado do documento no envio, o intervalo e o atraso quando disponíveis. Chamadas anteriores à versão 3.6.9 permanecem no histórico sem estimativas retroativas.
- **Reenvios ignorados** conta entregas repetidas da mesma chave de histórico em todo o perfil desde a última limpeza ou a instalação da 3.6.9. Não representa chamadas HTTP repetidas. Duas operações com chaves distintas são preservadas mesmo no mesmo milissegundo.

A primeira leitura carrega a janela selecionada. A atualização seguinte confere os metadados e lê somente o trecho novo se os eventos chegaram em ordem. Uma inclusão retroativa ou simultânea, a limpeza e a mudança de janela podem exigir nova leitura completa. A página libera as listas em memória ao sair de Estatísticas ou ocultar a aba.

**Limpar histórico** pede confirmação e apaga os eventos de todas as abas deste perfil, inclusive os que estiverem fora dos filtros atuais. As configurações são preservadas. Se a automação estiver ativa, novas chamadas voltarão a aparecer.

A extensão usa IndexedDB local para manter os dados após fechar a aba. Cada entrada contém horário, operação, status, duração, resultado e motivo padronizado. Consultas automáticas de personagem também podem conter os intervalos, atrasos e o estado de visibilidade descritos acima. A interface monta a rota a partir de um catálogo fixo. O histórico não armazena tokens, IDs de equipamentos, corpos ou parâmetros livres. Não há envio de estatísticas para serviços externos.

A permissão adicional alarms agenda a limpeza local a cada minuto. Os registros expiram após sete dias. A atualização mantém o histórico disponível, mas os dados que já expiraram na versão anterior não podem ser recuperados. Se o navegador estiver fechado ou suspenso, a limpeza física pode ocorrer quando o serviço voltar a executar. A aba Inventário mostra separadamente a variação de ouro observada na sessão daquela aba.

## Sincronização e verificação

A extensão acompanha respostas HTTP de fetch e XHR e reaproveita os dados de personagem das operações confirmadas. Quando há automações ativas e os dados estão antigos, verifica periodicamente o personagem. A página do jogo continua responsável pelas próprias conexões. Após 401, faça login e recarregue a aba.

Com Node.js 24, execute `npm ci --ignore-scripts`, `npm run lint`, `npm run check`, `npm run validate:manifest` e `npm test`. Use dois espaços por nível de indentação. Execute `npm run format:write` para formatar o JavaScript, o CSS e o HTML do projeto e `npm run format:check` para conferir o padrão. A lista de arquivos está em `scripts.format` no package.json. A etapa `npm run lint` também executa essa conferência na integração contínua e na publicação. O ESLint verifica os scripts próprios e os testes. As declarações de função em scripts da extensão e ferramentas precisam de JSDoc com os parâmetros nomeados. Os testes verificam a inicialização no contexto isolado, as permissões e as referências aos módulos. A biblioteca fflate fica fora da análise. Os testes usam dados locais simulados.

## Sobre e atualizações

A versão 3.6.0 introduz a instalação assistida para a extensão carregada sem compactação. Instale a 3.6.0 manualmente. As versões seguintes podem usar o botão **Atualizar agora**. Nenhum executável ou script externo é necessário.

### Como atualizar

1. Em **Sobre e atualizações**, use **Vincular pasta** se quiser preparar a instalação. Se pular esta etapa, o primeiro clique em **Atualizar agora** abre o seletor de pasta.
2. Escolha a pasta exata carregada no navegador, com manifest.json na raiz. Use uma pasta separada da cópia de desenvolvimento. A extensão confere a identidade e a versão, mas o navegador não permite distinguir automaticamente duas cópias idênticas.
3. Quando houver uma versão superior disponível, o ícone mostra **NEW**. O banner do popup abre as configurações em uma aba que permanece aberta durante a autorização. Clique em **Atualizar agora** nessa aba e conceda a permissão de escrita se o navegador solicitar.
4. Não feche a aba durante a instalação. A extensão baixa e valida o pacote em memória, pausa o bot, guarda a cópia de segurança no IndexedDB e grava os arquivos, com o manifesto por último. Apenas arquivos presentes na nova release são gravados. Arquivos antigos ausentes no ZIP ficam intocados.
5. Após a recarga da extensão, recarregue as abas do jogo e religue o bot. A pausa é intencional para evitar ações em abas antigas. O histórico e as demais configurações permanecem no perfil.

### Verificação e recuperação

O serviço verifica releases públicas sem credenciais nem dados do jogo. O canal estável consulta releases/latest. O canal beta considera até 100 releases recentes, incluindo estáveis. O intervalo inicial é de seis horas e pode ser alterado para 1, 12 ou 24 horas. Também é possível desativar a consulta automática, conferir manualmente, abrir o changelog e ignorar ou restaurar o aviso de uma versão. Só um clique na aba de configurações pode iniciar a instalação.

A extensão consulta api.github.com e recebe os arquivos da API ou de release-assets.githubusercontent.com. O SHA-256 é conferido pela Web Crypto API usando o arquivo .zip.sha256 ou o digest publicado no GitHub. Isso verifica integridade. O repositório e quem publica a release continuam sendo a fonte de confiança. Mudanças que exigem novas permissões requerem revisão e instalação manual. Pacotes com subpastas, nomes inválidos ou tamanho acima dos limites de 8 MiB compactados e 16 MiB descompactados são recusados.

Em caso de falha de escrita, o instalador tenta restaurar os arquivos anteriores, sem recarregar a extensão. Se a recuperação ficar pendente, desbloqueie os arquivos em uso, reabra **Sobre e atualizações** e clique em **Recuperar instalação**. O backup temporário é excluído ao concluir a instalação ou a restauração. Se o navegador impedir a escrita ou a extensão não abrir, use o ZIP manual de uma release conhecida na mesma pasta e recarregue a extensão. Não desinstale a extensão para preservar os dados do perfil.

A biblioteca fflate 0.8.2 está incluída em fflate.js com a licença MIT. Fonte de distribuição mrdoob/three.js, tag r180, examples/jsm/libs/fflate.module.js, blob 06383895963036ad297dc51421e6b2d1910f5df7. O arquivo usa um escopo local e expõe somente unzipSync.

### Publicar a próxima versão

1. Inclua no repositório o projeto completo, com a pasta .github/workflows, os testes e scripts. Confirme que o GitHub Actions está habilitado e permite publicar releases.
2. Para a beta use `version` igual a `4.0.0` e `version_name` igual a `4.0.0-beta.1` no manifesto. O package.json, as duas versões do package-lock.json e o título do changelog devem usar o nome completo da beta. Para a estável remova version_name e alinhe todos os números somente após validar a beta.
3. Faça commit e envie as alterações. No commit desejado, crie e envie uma tag correspondente, por exemplo com os comandos abaixo.

```sh
git tag v4.0.0-beta.1
git push origin v4.0.0-beta.1
```

Apenas o envio de tags v* dispara release.yml. Um push comum na main não publica uma release. O workflow executa validação, sintaxe e testes com Node.js 24, confere a tag, monta o ZIP instalável na raiz e publica notas e SHA-256. Tags como v4.0.0-beta.1 geram pré-lançamentos. Para testar o empacotamento local sem publicar, execute node scripts/release.cjs v4.0.0-beta.1 nesta versão em ambiente com zip e unzip. O resultado em dist/ inclui um ZIP universal e seu SHA-256.
