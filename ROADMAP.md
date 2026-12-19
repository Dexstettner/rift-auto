# Rift Auto — planejamento de evolução

Base da análise em 18/12/2026: versão 4.2.3. Os números abaixo indicam a sequência proposta. Marcar um item como implementado não significa que a versão já foi publicada. Atualizar este documento junto ao CHANGELOG a cada entrega.

## Ordem de prioridade por impacto

1. Garantir execução por uma única aba.
2. Recuperar falhas sem repetir gastos.
3. Detectar automações paradas.
4. Proteger e transportar configurações.
5. Simular decisões antes de consumir recursos.
6. Permitir escolher prioridades de consumo.
7. Separar perfis por personagem.
8. Definir limites por equipamento.
9. Consolidar relatórios por sessão.
10. Detectar mudanças nos contratos do jogo.

## 4.2.4 — Qualidade de vida

- [x] Buscar configurações de todas as áreas, navegar até o resultado e destacá-lo.
- [x] Aceitar K, M e B nas reservas e limites de recursos, preservando o valor inteiro exato.
- [x] Reconectar o console após recarregar o jogo, respeitando a aba selecionada.
- [x] Contar o tempo até a renovação diária informada pelo jogo, sem consultas adicionais.

## 4.2.5 — Confiabilidade

- [x] Eleger uma aba executora, identificar abas observadoras, transferir o controle manualmente ou ao fechar a principal. Usar os duelos como referência de exclusão entre abas.
- [x] Suspender só a operação com 400 recorrente. Manter a suspensão por 401. Reconciliar inventário em 404 de item ou 409.
- [x] Respeitar Retry-After em 429, aplicar espera progressiva em falhas temporárias e pausar sem rede. Conferir o estado após timeout antes de repetir qualquer gasto.
- [x] Monitorar último ciclo, última resposta válida, último sucesso, fila, tempo de espera e comunicação. Detectar travamentos em sessões prolongadas.
- [x] Testar duas abas no mesmo personagem, troca durante consumo e recuperação após suspensão do navegador.

## 4.2.6 — Desempenho

- [x] Medir volume por rota antes e depois. Invalidar presets quando mudarem, revalidar periodicamente e impedir consumo com proteção incerta.
- [x] Reutilizar regras e resultados confirmados de forja. Ajustar consultas de personagem e alquimia conforme atividade e recursos.
- [x] Medir chamadas evitadas, requests por minuto, média, mediana, p95, espera acumulada e erros por horário. Separar jogo e bot, aba visível e oculta.
- [x] Unificar o seletor e a atualização no cabeçalho fixo. Carregar Inventário, Duelos e Debug na entrada da seção.

## 4.3.0 — Configuração

- [x] Perfis por personagem ou classe após confirmar identidade. Permitir salvar modelos para farm, progressão, alquimia, forja superior e economia.
- [x] Exportar e importar preferências em JSON com validação de versão, prévia das diferenças, restauração por seção e backup antes de atualizar. Exportar estatísticas separadamente.
- [x] Sinalizar conflitos por seção, incluindo ausência de equipamentos ou receitas, chance inalcançável, reserva acima do saldo e disputa por materiais.
- [x] Confirmar a aba principal antes de liberar outra transferência de controle no Debug.

## 4.4.0 — Decisões e simulação

- [x] Ordenar automações e reservar materiais para a de maior prioridade mesmo antes de completar um lote.
- [x] Simular o inventário atual sem consumir recursos. Mostrar lotes, custos, insumos, proteções e incertezas de roleta.
- [x] Usar limites globais com exceções por equipamento para destino da forja, doadores e chance mínima.
- [x] Ordenar tentativas por custo, chance, bônus acumulado ou meta. Preservar pergaminhos, permitir proteção por custo e pausa por sequência de perdas.
- [x] Metas por raridade, ouro, gemas, alquimia, aprimoramento e honra. Registrar conclusão e parar somente a automação associada.

## 4.5.0 — Monitoramento

- [x] Visão geral com personagem, conexão, tempo ligado, saldo, mochila, automações, próxima luta, missões, histórico e alertas. Manter o popup simples.
- [x] Histórico comparável de sessões com duração, ouro por hora, itens consumidos e criados, gemas, roletas, missões, duelos e taxa de erro.
- [x] Separar gastos confirmados, estimativas por operação e variações sem origem conhecida.
- [x] Sorte por equipamento, raridade e pergaminho. Mostrar sequências, custo por sucesso, perdas, esperado versus realizado e intervalo de confiança.
- [x] Exportar históricos, finanças, roletas, duelos, diagnóstico e sessões em CSV e JSON.

## 4.6.0 — Inventário e alquimia

- [x] Tabela de itens com filtros, destino previsto e motivo de proteção. Reservar melhores peças, itens acima de um nível, engastados, superiores ao equipado ou estoques mínimos.
- [x] Calcular materiais faltantes, etapas intermediárias, custo, chances e efeito de pergaminhos para a raridade desejada.
- [x] Criar conforme demanda de forja, quantidade alvo, menor estoque e reserva de fragmentos.
- [x] Ajustar ações conforme ocupação da mochila. Alertar, priorizar fusões elegíveis e pausar criação. Manter favoritos, presets e limites. Sem venda automática.

## 4.7.0 — Duelos

- [x] Registrar vitórias, derrotas e aproveitamento por adversário e classe.
- [x] Avaliar risco, honra, histórico recente, diferenças de nível e poder conforme dados disponíveis. Permitir lista de exclusão.
- [x] Estratégia adaptativa opcional, reserva de energia, pausa por perdas e previsão da próxima luta. Preservar preferência de classes e sessão contínua sem limite obrigatório.

## 4.8.0 — Diagnóstico

- [ ] Mostrar cada condição avaliada, valor atual e exigido. Inspecionar método, operação, status, duração, origem, correlação e motivo da falha.
- [ ] Detectar campos ausentes, raridades desconhecidas, novos equipamentos, mudanças de roleta ou divergência de custo. Bloquear somente o consumo afetado.
- [ ] Gerar relatório de suporte em JSON com versão, navegador, preferências relevantes, diagnóstico, filas, erros e logs sanitizados. Excluir credenciais e corpos brutos.

## 5.0.0 — Arquitetura

- [ ] Usar o mesmo planejador em simulação, diagnóstico e execução. Centralizar políticas de intervalo, timeout, catálogo de automações e códigos de bloqueio.
- [ ] Separar page-hook (interceptação, comunicação, sincronização), workshop (presets, reciclagem, criação), request-manager (fila, transporte, consultas), inventory-tracker (reservas, validação, reconciliação), history (normalização, retenção, agregação) e installer (validação, recuperação).
- [ ] Manter JSDoc, introduzir checkJs gradualmente e testar integrações com relógio simulado, concorrência e respostas anonimizadas do jogo.

## Melhorias de interface sem versão definida

- [ ] Indicar alterações recentes, manter histórico local e permitir desfazer.
- [ ] Grupos recolhíveis, favoritos, modo compacto e atalho para o topo.
- [ ] Notificações configuráveis do navegador.

## Critérios de entrega

Preservar configurações e histórico ao atualizar. Executar lint, validação do manifesto, verificação de scripts e testes com Node 24. Conferir o patch sobre a versão anterior, a integridade do ZIP e a leitura pelo instalador anterior. Validar no jogo as mudanças que dependem de uma sessão real.
