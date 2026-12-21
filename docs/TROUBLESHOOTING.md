# Diagnóstico de farm prolongado

Antes de investigar um consumo inesperado, desligue o bot. Anote a versão, o navegador, o horário e a última operação. Preserve o histórico.

| Sintoma | Verificação e ação |
|---|---|
| Aba sem resposta | Confira a aba principal em Debug. Reabra a aba descartada e aguarde a leitura do personagem antes de retomar. |
| Saldo ou mochila divergente | Confira se há uma ação em reconciliação. Aguarde nova leitura e evite repetir a escrita manualmente. |
| HTTP 401 | Entre novamente no jogo e recarregue a aba. |
| HTTP 429 ou indisponibilidade | Aguarde o intervalo de recuperação. Evite forçar consultas repetidas. |
| Automação parada | Verifique perfil, reservas, peças protegidas, limite de raridade e motivo de bloqueio no diagnóstico. |
| Lacunas no relatório | Compare cobertura e disponibilidade, suspensão do sistema, economia do navegador e limites de memória. |
| Atualização recusada | Confira pasta, versão, SHA-256 e assinatura. Use o [guia de publicação](RELEASE.md) antes de substituir arquivos. |

## Ensaio de 24 horas

Registre horário, modo de energia, GPU, estado da janela e consumo de memória inicial. Colete as mesmas medições após 2, 6 e 24 horas. Exporte Sessões e Histórico antes da limpeza. Registre descartes, recuperações, erros, saldo e alterações de configuração. Compare cenários com o mesmo personagem e estratégia.

A proteção contra descarte e a solicitação de energia não garantem execução com o sistema suspenso. Ao concluir, encerre a proteção e desligue DEBUG. Remova dados identificáveis antes de enviar os relatórios.
