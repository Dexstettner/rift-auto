# Rift Auto 3.5.0

Extensão Manifest V3 para o RiftStream. O popup tem um interruptor geral e um atalho para **Configurações**. A página abre em uma aba própria e salva as mudanças no armazenamento local da extensão.

## Instalação e atualização

1. Extraia o ZIP e localize a pasta com o arquivo manifest.json.
2. Para atualizar sem perder as preferências, substitua os arquivos da instalação anterior na mesma pasta e recarregue a extensão. Para instalar no Chrome ou Opera GX, ative o modo do desenvolvedor na página de extensões e use **Carregar sem compactação**.
3. Recarregue a aba do RiftStream e abra o personagem. Mantenha apenas uma instância do bot e uma aba do jogo para automação.
4. Abra **Configurações**, escolha as automações e ligue o bot pelo popup. O interruptor começa desligado quando ainda não há uma escolha salva.

Ao desligar, o bot suspende novas requisições, consultas periódicas e ações do painel. Os filtros continuam salvos. Uma requisição já enviada pode terminar no servidor. Ao religar, o bot busca um inventário atualizado antes de consumir itens.

## Configurações

- **Geral** controla escala da página, aprimoramento, atributos, missões e depuração. O resgate desliga após todas as missões diárias e semanais terem sido resgatadas. Reative após a renovação das missões.
- **Forja** usa a raridade máxima de entrada e os slots marcados. Quatro Arcanos do mesmo slot podem ser selecionados para criar um Celestial em arma, elmo, armadura ou anel. Se o servidor retornar HTTP 400 ou 422 para a forja de Celestial de elmo ou armadura, a extensão aguarda cinco minutos para tentar novamente aquele slot na mesma aba. Celestiais não participam como insumo de forja. Equipamentos favoritos, equipados, com gemas, sigilos ou em presets ficam protegidos contra consumo. Se a leitura dos presets falhar, os doadores ficam bloqueados.
- **Gemas** separa a combinação baixa, a criação de Supremas e a criação de Prismáticas. Marque os tipos de cada etapa superior. Sem filtro individual de gemas baixas, a combinação em lote inclui todos os tipos elegíveis.
- **Orçamento e estratégias** reúne reserva de ouro, chance mínima da forja, quantidade de doadores (1–30), filtros de gemas baixas e alquimia automática. Custo e chance são estimativas. Com reserva positiva, atributos sobem um nível por vez.
- **Inventário e alquimia** permite atualizar dados, comparar equipamentos, organizar baús, criar com fragmentos e subir o nível de alquimia. Quando há várias abas do jogo, selecione uma e atualize. A seleção afeta apenas as ações manuais do painel. As métricas são por aba e zeram ao recarregar.

A reciclagem automática vem desativada. Quando ativada, destrói permanentemente itens comuns ou incomuns dos slots marcados, no máximo um a cada 30 segundos por aba enquanto houver espaço na barra de XP. Escolha os filtros antes de ativá-la.

## Atividade do personagem

Abra **Estatísticas** ou **Inventário e alquimia**. O painel mostra cada aba do jogo separadamente, com canal, estado, última atividade, limite de AFK, tempo restante e última sincronização. O relógio usa horários locais. A cada cinco segundos, o painel visível consulta os dados já disponíveis nas abas. Nenhuma chamada extra é enviada à API do jogo.

Com o bot ligado e dados recentes, o título e o ponto do favicon acompanham o estado calculado. O jogo fornece o PNG usado como base do ícone. Quando esse PNG não está disponível, a extensão preserva o ícone original. Sem canal ou com AFK, o título exibe [OFF]. Com canal e dentro do prazo, exibe [ON]. O indicador estima a atividade do personagem, sem garantir a disponibilidade da live ou uma conexão WebSocket.

Após dois minutos sem dados de presença, o painel sinaliza dados desatualizados e a extensão devolve o título e o ícone ao site. A pausa, a troca de personagem e o erro 401 também interrompem a sincronização visual. O bot não envia mensagens de chat nem executa ações para renovar a presença.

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

**Limpar histórico** pede confirmação e apaga os eventos de todas as abas deste perfil, inclusive os que estiverem fora dos filtros atuais. As configurações são preservadas. Se a automação estiver ativa, novas chamadas voltarão a aparecer.

A extensão usa IndexedDB local para manter os dados após fechar a aba. Cada entrada contém horário, operação, status, duração, resultado e motivo padronizado. A interface monta a rota a partir de um catálogo fixo. O histórico não armazena tokens, IDs de equipamentos, corpos ou parâmetros livres. Não há envio de estatísticas para serviços externos.

A permissão adicional alarms agenda a limpeza local a cada minuto. Os registros expiram após sete dias. A atualização mantém o histórico disponível, mas os dados que já expiraram na versão anterior não podem ser recuperados. Se o navegador estiver fechado ou suspenso, a limpeza física pode ocorrer quando o serviço voltar a executar. A aba Inventário mostra separadamente a variação de ouro observada na sessão daquela aba.

## Sincronização e verificação

A extensão acompanha respostas HTTP de fetch e XHR e reaproveita os dados de personagem das operações confirmadas. Quando há automações ativas e os dados estão antigos, verifica periodicamente o personagem. A página do jogo continua responsável pelas próprias conexões. Após 401, faça login e recarregue a aba.

Com Node.js 24, execute npm run check, npm run validate:manifest e npm test. Os testes usam dados locais simulados.

## Sobre e atualizações

A 3.5.0 instala o verificador. O popup continua com o interruptor e o atalho para as configurações. A seção **Sobre e atualizações** permite consultar o GitHub, ver notas, abrir o download e ignorar ou restaurar o aviso de uma versão. O indicador NOVO só aparece para versões superiores com ZIP correspondente. Nenhum executável externo é necessário.

O serviço verifica até 100 releases públicas recentes de Dexstettner/rift-auto pela API do GitHub, sem credenciais nem dados do jogo. A consulta inicial e a verificação a cada seis horas são automáticas, inclusive com o bot pausado. São configuráveis intervalos de 1, 6, 12 ou 24 horas. Desative a consulta automática para usar apenas o botão manual. Uma falha preserva a última resposta válida e exibe um aviso. Por padrão, o canal estável ignora betas. O canal beta inclui também versões estáveis. A mesma versão estável tem prioridade sobre suas betas.

A extensão verifica o nome, o endereço e a disponibilidade do arquivo na release. O navegador baixa o ZIP quando você clica. A instalação continua manual, conforme a seção de instalação. O arquivo .sha256 da release permite conferir o download separadamente. O verificador não lê arquivos baixados, não interpreta código remoto e não substitui os arquivos locais.

### Publicar a próxima versão

1. Inclua no repositório o projeto completo, com a pasta .github/workflows, os testes e scripts. Confirme que o GitHub Actions está habilitado e permite publicar releases.
2. Atualize version em manifest.json e package.json, por exemplo para 3.6.0. Inclua uma seção com o título "# Rift Auto 3.6.0" em CHANGELOG.md. Para uma beta, use version 3.6.0 e version_name 3.6.0-beta.1 no manifesto, com version 3.6.0-beta.1 em package.json.
3. Faça commit e envie as alterações. No commit desejado, crie e envie uma tag correspondente, por exemplo com os comandos abaixo.

```sh
git tag v3.6.0
git push origin v3.6.0
```

Apenas o envio de tags v* dispara release.yml. Um push comum na main não publica uma release. O workflow executa validação, sintaxe e testes com Node.js 24, confere a tag, monta o ZIP instalável na raiz e publica notas e SHA-256. Tags como v3.6.0-beta.1 geram pré-lançamentos. Para testar o empacotamento local sem publicar, execute node scripts/release.cjs v3.5.0 na versão 3.5.0 em ambiente com zip e unzip. O resultado fica em dist/.
