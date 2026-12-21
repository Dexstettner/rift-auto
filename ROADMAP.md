# Rift Auto — auditoria técnica e roadmap

**[Aceite da versão · 3 testes de energia pendentes](#aceite)**

**Referência:** [Rift Auto 5.1.0](https://github.com/Dexstettner/rift-auto) · **Auditoria:** 20/12/2026 · **Próxima versão proposta:** 5.2.0

> Os números 5.2.0 a 5.6.0 do planejamento original identificam escopos históricos. A sequência de publicação segue a seção 18. Marcar uma tarefa como concluída exige implementação e evidência de validação. A publicação deve ser registrada separadamente no [CHANGELOG](CHANGELOG.md).

**Navegação:** [Resumo](#resumo) · [Riscos](#riscos) · [Perfis V2](#perfis) · [Compatibilidade](#compatibilidade) · [Energia](#energia) · [Testes](#testes) · [Ondas e critérios de aceite](#ondas) · [Referências](#fontes) · [Planejamento anterior](#historico)

**Escopo e evidências.** Revisão da extensão MV3, dos testes e das informações compartilhadas sobre o cliente do jogo. Na auditoria, 279 de 279 testes selecionados passaram com Node.js 24.24.0. A entrega 5.1.0 tinha 293 testes. As suítes de build e instalação ficaram fora dessa execução para evitar a criação de arquivos temporários. Os cenários de perfis foram reproduzidos em memória. As referências de linha correspondem à 5.1.0. Os caminhos de código abaixo são relativos a [src/](src/) salvo indicação em contrário.

**Como interpretar os achados.** O código observado é separado do impacto possível. A marca **[Não verificado]** identifica hipóteses, medições pendentes ou integrações ainda sem teste no ambiente real. As propostas, exemplos de interface, valores de políticas futuras e esquemas ilustrativos não descrevem funcionalidades já publicadas.

<a id="resumo"></a>

## 1. Resumo executivo

A separação dos módulos na 5.0.0 e a revisão visual da 5.1.0 permitem evoluir de forma incremental. A prioridade é manter preferências, autorização financeira e estado de execução consistentes quando uma ação é interrompida.

| Área | Nota / 10 | Parecer |
|---|---:|---|
| Organização de arquivos | 8,5 | Boa |
| Arquitetura geral | 7,5 | Boa |
| Segurança de consumo de itens | 8,0 | Boa |
| Segurança da extensão | 6,5 | Requer atenção |
| Concorrência e sincronização | 7,0 | Requer atenção |
| Execução prolongada | 7,0 | Requer melhorias |
| Perfis | 6,0 | Prioridade alta |
| Persistência e recuperação | 7,0 | Boa base |
| Testes automatizados | 8,5 | Boa cobertura funcional |
| UX/UI | 7,5 | Boa |
| Acessibilidade | 6,5 | Requer melhorias |
| Compatibilidade entre navegadores | 7,5 | Boa base |
| Resistência à suspensão | 6,5 | Parcial |
| **Avaliação geral** | **7,2** | **Avaliação qualitativa de engenharia** |

As notas refletem julgamento técnico. Não equivalem a percentual de cobertura, média aritmética ou certificação.

### Três riscos imediatos

1. **Escritas concorrentes.** Configurações e perfis podem ser substituídos por cópias antigas em outra janela ou durante uma ativação automática.
2. **Comunicação com a página.** A origem da mensagem não identifica qual script dentro da página a produziu. É necessário limitar a confiança nos dados recebidos.
3. **Operações interrompidas.** Reserva de orçamento, transferência da execução e confirmação do servidor possuem ciclos de vida distintos. Isso pode bloquear o farm indevidamente ou deixar o resultado de um consumo incerto.

**Portabilidade.** Manter uma distribuição MV3 universal para Chrome, Opera GX e Firefox. Priorizar Edge, Brave e Vivaldi nos testes seguintes. Safari e Orion exigem validação própria. Não há justificativa atual para manter uma arquitetura MV2 paralela.

**Suspensão.** A extensão já elege uma aba, controla visibilidade, recupera leituras e tenta reduzir descarte. A evolução proposta combina três modos de energia, monitoramento independente e retomada segura. O encerramento do navegador e a hibernação impedem a execução contínua.

## 2. Arquitetura atual

```mermaid
flowchart TD
    Popup --> Local[Storage local]
    Opcoes[Configurações] --> Local
    Opcoes --> Abas[Comunicação com abas]
    Local --> Sync[Content Storage]
    Abas --> Executor
    Sync --> Executor
    Executor --> Plano[Planejador]
    Plano --> Auto[Automações]
    Auto --> Fila
    Fila --> Validacao[Validação do inventário]
    Validacao --> Transporte
    Transporte --> Hook[Page Hook MAIN]
    Hook --> API[API do jogo]
    API --> Hook
    Hook --> Dados[Reconciliação]
    Dados --> Plano
    Transporte --> Background
    Background --> IndexedDB
    Background --> Financeiro[Controle financeiro]
    Background --> Atualizador[Releases do GitHub]
    Background --> Protecao[Proteção de abas]
```

### Decisões que devem ser preservadas

| Componente | Garantia ou responsabilidade |
|---|---|
| `request-manager.js` | Serializa operações que disputam recursos. |
| `character-session.js` | Invalida operações de épocas anteriores durante trocas de personagem. |
| `inventory-tracker.js` | Separa IDs reservados, rejeitados e consumidos. |
| `executor.js` | Coordena uma aba executora por origem e contexto de armazenamento via Web Locks. |
| `recovery.js` | Aplica espera progressiva e trata HTTP 429. |
| `diagnostics.js` | Restringe bloqueios ao escopo da operação afetada. |
| `profiles.js` | Verifica estrutura e campos permitidos. |
| `history.js` | Persiste e deduplica eventos em transações. |
| `installer.js` | Verifica integridade, permite recuperação e grava o manifesto por último. |
| `panel-lifecycle.js` | Interrompe temporizadores de painéis inativos. |
| `debug-log.js` | Limita e sanitiza os registros. |
| `scripts/build.cjs` | Gera a distribuição plana a partir de módulos organizados em pastas. |
| `policy.js` | Centraliza parte dos intervalos, códigos e catálogo de automações. |

O acoplamento restante concentra-se nos objetos globais, nas regras distribuídas entre planejamento e execução e nos vários escritores do storage.

<a id="riscos"></a>

## 3. Achados de severidade alta

Não foi confirmada falha crítica que, isoladamente, demonstre comprometimento externo da conta ou perda irreversível de dados.

### A01 · Alta — Escritas concorrentes de preferências

**Onde:** `ui/settings/options.js:5–12,50–92`, `content/class-profile.js:25–35`, `ui/settings/profile-panel.js:159–197`.

A tela lê o objeto avançado, altera uma chave e grava o conjunto inteiro com `storage.set({ advanced: options })`. Duas janelas podem ler uma reserva de 100 mil. Se A elevar para 500 mil e B alterar o limite de perdas antes de receber a atualização, a segunda gravação pode restaurar 100 mil. A troca automática de classe também escreve preferências.

**Impacto:** limites antigos podem voltar sem aviso, com divergência entre tela e execução. **Correção:** escritor central, alterações por campo, revisão esperada, validação final, conflito explícito e confirmação de persistência. Testar duas janelas e uma troca de classe concorrente.

### A02 · Alta — Aplicação manual substitui o perfil automático ativo

**Onde:** `ui/settings/profile-panel.js:207–215`.

```js
next.settings = saved.settings;
if (next.book.active)
  next.book.items.find((i) => i.name === next.book.active).settings = next.settings;
```

**Reproduzido em memória:** com Guerreiro ativo, forja ligada e escala 110%, aplicar um modelo Economia com forja desligada e escala 130% manteve a identidade Guerreiro e substituiu suas preferências. A prévia avisa sobre o destino, mas não permite experimentar o modelo sem substituição.

**Correção:** oferecer “Ativar temporariamente” como padrão, “Copiar para o perfil atual” e “Substituir perfil salvo”. Confirmar ações destrutivas e preservar a revisão anterior.

### A03 · Alta — Divergência aceita no backup do perfil ativo

**Onde:** `shared/profiles.js:149–163,194–206`.

O documento possui `settings` e `book.items[].settings`. A validação verifica cada estrutura separadamente. Depois, `snapshot()` faz `if (current) current.settings = settings`.

**Reproduzido em memória:** um JSON com forja desligada no perfil ativo e ligada no nível superior passou pelo importador. A leitura seguinte substituiu o valor interno. Isso pode ocorrer em arquivos editados manualmente ou gerados com estados divergentes.

**Correção:** no schema 1, mostrar o conflito e exigir resolução antes de aplicar. No schema 2, manter uma fonte de verdade e derivar a configuração efetiva.

### A04 · Alta — Limite de confiança entre página e extensão

**Onde:** `content/page-hook.js:368–377`, `content/content.js:119+`, `content/modules/communication.js`, `shared/routes.js`.

A ponte usa `window.postMessage`. Ela verifica janela e origem, rotas, formatos, IDs e épocas. Scripts da mesma página compartilham a origem do jogo. A verificação, por si só, não autentica a autoria de cada mensagem.

**Impacto potencial:** eventos inconsistentes, telemetria adulterada e interferência nos fluxos de comandos. **[Não verificado]** Não há evidência de exploração ou comprometimento da conta.

**Correção defensiva:** reduzir responsabilidades de MAIN, transportar apenas os campos necessários, validar contratos nos dois sentidos, manter decisões de autorização no contexto isolado e tratar a página como entrada não confiável. Uma chave visível no mesmo contexto não estabelece uma fronteira de confiança. Não persistir credenciais.

### A05 · Alta — Reserva financeira sem envio

**Onde:** `content/modules/transport.js:44–115`, `content/control.js:55–87`, `background/background.js:39–81`.

O modo conservador registra a reserva antes das últimas verificações de época, configuração da forja, inventário e fila. A autorização pode também ser gravada depois do timeout local de cinco segundos. Uma operação cancelada antes do envio pode consumir parte do orçamento registrado.

**Impacto:** interrupção prematura por limite aparente. **Correção:** reserva identificada e idempotente, com cancelamento somente quando o não envio estiver comprovado. Manter proteção até reconciliar qualquer resultado incerto.

```mermaid
stateDiagram-v2
    [*] --> Reservada
    Reservada --> Cancelada: Cancelada antes do envio
    Reservada --> Enviada: Início da requisição
    Enviada --> Confirmada: Resposta válida
    Enviada --> Incerta: Timeout ou desconexão
    Incerta --> Reconciliada: Inventário confirmado
    Confirmada --> [*]
    Cancelada --> [*]
    Reconciliada --> [*]
```

### A06 · Alta — Transferência de executor com escrita pendente

**Onde:** `content/executor.js:40–51`.

A liberação aguarda o prazo de uma chamada pendente apenas quando `pending.type && pending.deadline > Date.now() && !frozen`. Ao congelar, a aba pode liberar a trava imediatamente. Existem verificações de snapshot, mas falta um registro durável compartilhado para cada mutação pendente.

**[Não verificado]** Não foi observado processamento duplicado pelo servidor. **Correção:** identificar a geração do executor, gravar intenções pendentes e exigir leitura de reconciliação antes de liberar outra escrita na nova aba. Não repetir POST automaticamente.

### A07 · Alta — Escopo da sequência de perdas da forja

**Onde:** `automation/fusion.js:221–225`, `content/character-session.js:58–79`, `content/content-storage.js:32–35`.

A contagem em `state.forgeLosses` é local à aba. A troca redefine índices e outros estados, sem redefinição equivalente dessa sequência. Outra aba tem seu próprio contador. A recarga pode eliminar a sequência. O texto atual da opção menciona a aba.

**Impacto:** a proteção pode ser herdada por outro personagem ou deixar de valer após transferência. **Correção:** decidir e documentar o escopo. A proposta é manter a sequência por personagem e perfil na sessão, com redefinição manual e tratamento explícito quando faltar identidade estável.

### A08 · Alta — Diferenças entre projeção e execução

**Onde:** `content/decisions.js:103–165,167–290`, `automation/planner.js:94+`, `content/control.js`.

O planejador compartilhado da 5.0.0 cobre a seleção inicial. A execução ainda aplica regras posteriores e revalida o estado após respostas.

| Regra | Simulação | Execução |
|---|---|---|
| Teto de raridade, favoritos, metas | Sim | Sim |
| Saldo e consumo acumulado | Parcial | Sim |
| Chance efetiva e orçamento do período | Parcial | Sim |
| Estratégia completa de alquimia | Parcial | Sim |
| Mudanças após respostas | Não | Sim |

**Impacto:** uma projeção pode sugerir lotes que a execução bloqueará. **Correção:** proposta comum com operação, insumos, recursos disponíveis e necessários, custo, chance, bloqueio, consultas pendentes e revisões de configuração e inventário. Distinguir estimativas e confirmações. A prévia deve permanecer sem efeitos colaterais.

## 4. Achados de severidade média e baixa

| ID | Severidade | Componente | Problema e impacto | Recomendação |
|---|---|---|---|---|
| M01 | Média | `options.js` | Falha de gravação pode parecer sucesso. | Restaurar o último valor confirmado e informar o erro. |
| M02 | Média | `profile-panel.js:350–379` | Atualizar o monitor reconstrói a lista de perfis e pode deslocar o foco. | Atualizar perfis, avisos e telemetria separadamente. |
| M03 | Média | `view-sync.js` | Dependência de `__reactContainer$` e outras estruturas privadas do React. | Adaptador versionado e desativação segura da sincronização visual. |
| M04 | Média | `view-sync.js:55–69` | Busca de até 3.000 nós e 120 hooks por candidato. | Medir o custo e reutilizar referências somente enquanto válidas. |
| M05 | Média | `interception.js:51–87` | A entrega do fetch original aguarda a leitura de uma cópia em respostas relevantes. | Medir latência e desacoplar a leitura quando a ordenação permitir. |
| M06 | Média | `background/session.js` | Migração de chaves globais antigas não cobre o conteúdo de cada perfil. | Migrar documentos por schema e validar cada registro. |
| M07 | Média | `background.js:84–156` | Todas as abas do jogo podem ficar protegidas contra descarte, aumentando o uso de memória. | Proteger a executora e devolver o estado anterior das demais. |
| M08 | Média | `popup.js:119–137` | Falha de storage de sessão impede a inicialização conjunta com storage local. | Relógio opcional e interruptor independente. |
| M09 | Média | `presence.js:3–14` | Na falta de `afkMinutes`, usa 30 minutos. A interface do jogo foi relatada com 60. | Mostrar “desconhecido” ou identificar claramente a estimativa. |
| M10 | Média | `profile-panel.js:82–149` | Diff por índice confunde reordenação com alteração. | Comparar por ID estável. |
| M11 | Média | `profile-panel.js:102–152` | Importações grandes podem gerar milhares de nós na prévia. | Agrupar e expandir sob demanda. |
| M12 | Média | `class-profile.js:39–43` | Falha na ativação suspende consumo sem recuperação dedicada no painel. | Causa persistente, nova leitura e restauração assistida. |
| M13 | Média | `install-panel.js:118–127` | Desligar o bot antes da atualização não confirma o encerramento das operações. | Aguardar ociosidade ou registrar resultado incerto. |
| M14 | Média | `background.js:55–63` | Variações líquidas ocultam créditos e débitos entre leituras. | Separar movimentações confirmadas e saldo líquido observado. |
| M15 | Média | `recovery.js` | Esperas determinísticas podem concentrar retomadas. | Pequena dispersão positiva respeitando Retry-After. |
| M16 | Média | `content.js:19–48` | Retentativas independentes de telemetria durante falhas do serviço. | Fila limitada, lotes e deduplicação. |
| M17 | Média | `arena.js:376–381` | Timer de dois segundos continua registrado fora da área de duelos, embora haja guarda de visibilidade. | Integrar ao RiftPanels. |
| M18 | Média | `settings.css` | Cores, bordas, raios e espaçamentos dispersos. | Expandir variáveis de design. |
| M19 | Média | `setting-search.js:35–48` | Busca pode focar conteúdo em details fechado. | Abrir os ancestrais antes de focar e rolar. |
| B01 | Baixa | `popup.js:129` | Consulta local de duelos a cada segundo com popup aberto. | Eventos ou intervalo maior. |
| B02 | Baixa | `control.js` | Classificação por trechos de texto pode divergir de novas rotas. | Catálogo com metadados. |
| B03 | Baixa | `settings.js` | Limites de escala repetidos no contrato de perfis. | Centralizar mínimo, máximo e incremento. |
| B04 | Baixa | `profiles.js` | Classes repetidas na arena e nos perfis. | Catálogo compartilhado. |
| B05 | Baixa | `tooltips.js` e interface | Informações complementares ainda usam title nativo. | Unificar a ajuda essencial ao uso. |
| B06 | Baixa | `tsconfig.check.json` | Verificação estrita restrita a policy.js. | Incluir contratos e módulos puros gradualmente. |

## 5. Segurança e estabilidade

### Credenciais, registros e apresentação de dados

O hook captura a autorização em memória. Não foi encontrada persistência intencional do Bearer nas preferências. O exportador seleciona campos permitidos. O Debug limita textos e filtra credenciais, URLs e JWTs. HTTP 401 suspende a automação. Não foi confirmado vazamento de credenciais.

Manter tokens em memória, centralizar sanitização, limitar mensagens livres do servidor, limpar dados transitórios ao encerrar a sessão e testar todos os exportadores com credenciais fictícias. Os nomes de perfil e demais campos livres de um JSON são legíveis. Orientar o usuário a não incluir dados secretos nesses campos.

A interface usa predominantemente `createElement`, `textContent` e `replaceChildren`. A busca no código próprio não apontou uso relevante de `eval`, `new Function`, `innerHTML` ou `insertAdjacentHTML`. Documentar CSP, verificar o artefato final, manter scripts locais e tratar dados do jogo como texto não confiável. **[Não verificado]** Compatibilidade com futuras mudanças de CSP do jogo.

### Permissões do manifesto

| Permissão ou origem | Finalidade e decisão |
|---|---|
| `storage` | Preferências e estado. Manter. |
| `alarms` | Atualizações e manutenção. Manter. |
| `https://api.github.com/*` | Consultar releases. Manter. |
| `https://release-assets.githubusercontent.com/*` | Baixar artefatos. Manter. |
| `https://riftstream.com.br/*` | Executar e comunicar com o jogo. Manter. |
| `tabs`, `scripting` | Não declaradas. Manter injeção estática e evitar ampliação sem necessidade demonstrada. |
| `power` | Ausente. Avaliar autorização opcional na onda 2. |
| `offscreen` | Ausente. Não há necessidade funcional atual. |

Evitar `<all_urls>`, leitura ampla do tráfego e acesso irrestrito às abas.

### Atualizador

Preservar SHA-256, origens restritas, identidade e versão, validação do ZIP e limites de tamanho, rejeição de permissões novas, Web Lock, cópia de recuperação, verificação após escrita e manifesto por último. O checksum publicado junto do ZIP detecta corrupção, mas compartilha a origem de confiança da publicação.

**Proposta:** assinar cada release. Publicar ZIP, `.zip.sha256` e `.zip.sig`. Verificar com chave pública distribuída na extensão e proteger a chave privada no ambiente de publicação. Usar Web Crypto ou biblioteca estabelecida, com rotação planejada e testes de interoperabilidade.

**Dependência de distribuição:** `updates/modules/archive.js:47–55` rejeita permissões novas, inclusive opcionais. Introduzir `power` ou `offscreen` exige instalação manual com o atualizador 5.1.0. Planejar a comunicação e a revisão das permissões antes de distribuir a versão. Não enfraquecer a validação.

## 6. Confiabilidade em execução prolongada

### Políticas da 5.1.0

| Política em `shared/modules/policy.js` | Prazo |
|---|---:|
| Timeout padrão | 10 s |
| Transporte | 15 s |
| Alquimia | 12 s |
| Consulta de personagem | 20 s |
| Missões em segundo plano | 10 min |
| Agrupamento de eventos de foco | 300 ms |
| Reserva temporária de itens | 30 s |
| Monitoramento ocioso | 60 s |
| Saldo sem alteração | 60 s |
| Detecção de estado desatualizado | 90 s |
| Watchdog local | 15 s |
| Preferência de transferência | 20 s |
| Limite do backoff padrão | 5 min |
| Cache de presets | 60 s |

Os prazos são alvos de agendamento. Medir o horário real de execução.

### Recuperação atual e proposta

| Evento | Tratamento observado |
|---|---|
| 401 | Suspender sessão e exigir nova autenticação. |
| 400 recorrente | Espera progressiva, com pausa de cinco minutos após três ocorrências consecutivas. |
| 404, item desaparecido | Reavaliar inconsistências e rejeitar IDs quando aplicável. |
| 409 | Invalidar o inventário. |
| 429 | Espera compartilhada e leitura de Retry-After quando disponível. |
| 5xx | Espera progressiva. |
| Timeout | Possível resultado incerto. |
| Offline e retorno de rede | Bloqueio e retomada de leitura. |
| Troca de personagem | Cancelamento por época. |
| Congelamento e retomada | Suspender e reavaliar agendamento. |

Propor controle de falha por domínio para forja, aprimoramento, gemas, alquimia, missões, duelos e inventário. Estados sugeridos: normal, degradado com intervalos maiores, suspenso para consumo, recuperação somente por leitura e aguardando usuário. O bloqueio global por 429 prevalece.

**[Não verificado]** Suporte a idempotência pelo backend para todos os comandos. Registrar intenção, envio e resultado. Diante de incerteza, suspender o consumo relacionado, reconciliar inventário e replanejar. Um identificador local não garante execução exatamente uma vez no servidor.

### Memória e recursos

Não foi demonstrado vazamento permanente. Existem limites de 300 entradas de Debug, 200 chamadas do inspetor e 20 alertas. Registros de duelos também são limitados. Há TTL e limpeza de reservas, WeakMap para XHR, loadend de uso único, desconexão do observer de presença, suspensão de painéis, expiração de histórico e revogação de URLs de download.

**[Não verificado]** Medir em 24, 48 e 72 horas o heap, timers e listeners, eventos acumulados durante indisponibilidade do serviço, custo do histórico de sete dias, reconstruções da lista de perfis, inspeção React, documentos antigos após reload da extensão e conjuntos de itens rejeitados. Medir antes de classificar crescimento como vazamento.

## 7. Auditoria dos perfis salvos

A configuração efetiva fica em `storage.local` ao lado do documento `riftProfiles`. Exemplo conceitual reduzido da estrutura atual, sem os demais campos obrigatórios:

```json
{
  "autoFuse": true,
  "autoEnhance": false,
  "maxFuseRarity": 3,
  "advanced": { "reserve": 100000 },
  "riftProfiles": {
    "active": "Farm Guerreiro",
    "base": {},
    "items": [
      { "name": "Farm Guerreiro", "cls": "warrior", "settings": {} }
    ]
  }
}
```

### Ciclo de vida e cobertura

| Fluxo | 5.1.0 | Lacuna |
|---|---|---|
| Criar e editar | Salva preferências atuais. Nome de até 48 caracteres, máximo de 40 modelos. Substituição por nome com confirmação. | Edição sem ativação, renomeação, duplicação independente e proteção contra edição. |
| Carregar | Manual ou por classe confirmada pela executora. Classes sem vínculo recuperam a base. | Separar ativação temporária, cópia e substituição. |
| Vincular | Um vínculo por classe. Contas da mesma classe compartilham o perfil no navegador. | Identidade permanente e escopo individual opcional quando houver identificação estável. |
| Remover | Desvinculação e exclusão com prévia. Remover o ativo recupera a base. | Lixeira, histórico e desfazer. |
| Restaurar | Redefinição por seção com prévia. | Revisão recuperável anterior a cada ação. |
| Importar | JSON até 1 MB, validação estrutural, diferenças, releitura antes de confirmar e bot desligado após aplicar. | Resolver divergências, migrar schemas e mesclar seletivamente. |
| Exportar | Preferências e vínculos em conjunto. Estatísticas em arquivo separado. | Exportar um perfil e informar explicitamente o que ficará de fora. |
| Recuperar | Backup de preferências anterior à atualização assistida, substituído a cada atualização. | Várias revisões e recuperação independente da instalação. |
| Comparar | Prévia campo a campo e avisos de conflito. | Comparar dois perfis salvos por ID, com grupos e filtros. |
| Concorrência | A prévia compara o estado anterior ao atual antes de aplicar. | A releitura e a escrita ainda são separadas. Adotar revisão transacional. |

### O que viaja no arquivo de preferências

| Informação | Hoje | Política proposta |
|---|---|---|
| Forja, aprimoramento, atributos, gemas e alquimia | Sim | Manter. |
| Reservas, orçamento e campos avançados reconhecidos | Sim | Manter e relatar campos incompatíveis. |
| Classes preferidas em duelos | Sim | Manter. |
| Ordem, reserva e pausa da arena | Não | Inclusão opcional. A exclusão atual é intencional no README. |
| Exclusões de adversários | Não | Privadas por padrão. |
| Escala e Debug | Sim | Preferências globais. A transição automática já preserva os valores atuais. |
| Bot ligado, token, inventário e sessão | Não | Continuar excluindo. |
| Estatísticas | Separadas | Manter exportação própria. |
| Metas concluídas | Não | Exportação operacional opcional. |
| Preferências do instalador | Não | Permanecer globais. |

### Identidade, migração e validação

- A busca `book.items.find((i) => i.name === book.active)` acopla identidade e nome. Isso dificulta renomear, comparar, mesclar e manter referências de metas.
- Oferecer escopos manual, global, classe e, quando confirmado, personagem ou conta e classe. Identificadores pessoais permanecem locais por padrão.
- `snapshot()` filtra campos avançados desconhecidos pela lista permitida. A exclusão foi reproduzida. Preservar esse limite e apresentar a quantidade de chaves ignoradas, sem exportar valores desconhecidos.
- O importador do schema 1 aceita versões de produto 4.x e 5.x com formato numérico. Uma futura 6.0.0 seria rejeitada mesmo com formato idêntico. Versionar os dados independentemente do aplicativo.
- Distinguir validação do arquivo importado, que é estrita, da normalização de uma captura local, que pode descartar campos. Um perfil inválido não deve tornar todos os modelos irrecuperáveis. Disponibilizar diagnóstico e recuperação isolada.

<a id="perfis"></a>

## 8. Arquitetura proposta para Perfis V2

### Documento portátil

Exemplo reduzido para desenho do contrato. Um perfil independente real incluirá a fotografia completa das opções validadas. Este exemplo não é um arquivo importável pela versão 5.1.0.

```json
{
  "format": "rift-auto-preferences",
  "schemaVersion": 2,
  "appVersion": "5.2.0",
  "revision": 184,
  "exportedAt": "2026-12-20T03:00:00Z",
  "global": { "settingsScale": 110, "debug": false },
  "baseSettings": {
    "autoFuse": false,
    "autoEnhance": false,
    "advanced": { "reserve": 100000 }
  },
  "profiles": [
    {
      "id": "792cd107-804a-44c7-9be7-c37d2a8d7469",
      "name": "Farm noturno",
      "description": "Economia de ouro e forja limitada",
      "revision": 8,
      "createdAt": "2026-12-17T22:00:00Z",
      "updatedAt": "2026-12-20T02:30:00Z",
      "favorite": true,
      "locked": false,
      "mode": "snapshot",
      "settings": {
        "autoFuse": true,
        "maxFuseRarity": 2,
        "advanced": { "reserve": 500000, "lossLimit": 3 }
      }
    }
  ],
  "bindings": [
    {
      "scope": "class",
      "value": "warrior",
      "profileId": "792cd107-804a-44c7-9be7-c37d2a8d7469"
    }
  ]
}
```

O exemplo é uma proposta de arquitetura. O contrato portátil da beta.5 está em `src/shared/modules/profile-format.js` e inclui `activeId`. Histórico e metadados adicionais ficam para as próximas betas.

### Estado local separado

```json
{
  "activeProfileId": "792cd107-804a-44c7-9be7-c37d2a8d7469",
  "activationSource": "class",
  "effectiveRevision": 184,
  "temporary": false
}
```

Não ativar automaticamente esse estado em outro navegador após importar.

| Armazenamento | Responsabilidade |
|---|---|
| IndexedDB | Fonte autoritativa de perfis, revisões, histórico e transações. |
| `storage.local` | Preferências globais e projeção compacta da configuração efetiva com revisão. |
| `storage.session` | Ativação temporária, sessão e estado transitório recuperável quando disponível. |
| Memória | Token, fotografia do personagem, caches e filas locais. |
| JSON | Portabilidade explícita e validada. |

IndexedDB e storage local não compartilham transação. Se a publicação for interrompida, comparar revisões no próximo início, reconstruir a projeção e bloquear o consumo até que o estado seja consistente.

```mermaid
sequenceDiagram
    participant UI as Configurações
    participant BG as Serviço de preferências
    participant DB as IndexedDB
    participant ST as Storage local
    participant BOT as Executor
    UI->>BG: Campo alterado e revisão esperada
    BG->>DB: Conferir revisão em transação
    alt Revisão incompatível
        BG-->>UI: Conflito e diferenças
    else Revisão válida
        BG->>DB: Validar e salvar nova revisão
        BG->>ST: Publicar configuração efetiva
        ST-->>BOT: Notificar alteração
        BOT->>BOT: Invalidar plano anterior
        BG-->>UI: Confirmar gravação
    end
```

### Componentes previstos

| Pasta proposta | Módulos JS |
|---|---|
| `src/profiles/` | `profile-schema`, `profile-validator`, `profile-migrations`, `profile-repository`, `profile-service`, `profile-resolver`, `profile-history`, `profile-diff`, `profile-portability` |
| `src/ui/profiles/` | `profile-list`, `profile-editor`, `profile-comparison`, `profile-history-view`, `profile-import` |

Seguir o padrão de módulos internos introduzido na 5.0.0. Garantir que o build não distribua módulos internos como entradas independentes.

### Resolução, permissões de edição e histórico

| Modo | Regra |
|---|---|
| Independente, padrão | Fotografia completa, sem alterações herdadas inesperadas. |
| Herdado, opcional futuro | Aplica somente substituições explícitas sobre a base. |
| Temporário | Mudanças limitadas à sessão, sem sobrescrever modelos. |
| Protegido | Exige desbloqueio explícito antes de editar. |

Ordem determinística: padrões da versão → base → perfil → limites de segurança → configuração efetiva. Distinguir ausência, `false`, `0`, `null`, restaurar padrão e herdar. Evitar `||` quando zero ou falso forem valores válidos.

**Política inicial proposta:** 30 revisões por perfil, 30 dias de retenção, agrupamento de alterações rápidas em cinco segundos, recuperação de exclusões por sete dias e ação para desfazer a última alteração. Manter uma cópia antes de migração ou importação. Em cada revisão, incluir instante, origem, perfil, campos, valores anteriores e novos, versão do aplicativo e motivo. Redigir campos sensíveis.

### Migração em cinco fases

1. **Leitura.** Identificar formato, ler preferências e modelos, detectar inconsistências e preservar originais.
2. **Conversão.** Criar UUIDs, converter vínculos por nome em IDs, separar preferências globais, preservar base e estado efetivo e migrar referências de metas.
3. **Validação.** Comparar o antes e o depois, especialmente raridade, ouro, destruição de equipamentos e automações habilitadas. Suspender ativação em caso de inconsistência relevante.
4. **Persistência.** Gravar a revisão transacional, publicar a projeção, reler e comparar. Garantir reentrada segura após interrupção e cópia recuperável da versão anterior.
5. **Estabilização.** Ler schema 1, exportar schema 2 e fornecer restauração assistida. Remover o legado somente após validação em versão posterior.

## 9. Experiência de gerenciamento de perfis

Dividir a área em quatro abas internas.

### Meus perfis

| Perfil ilustrativo | Vínculo | Estado | Alteração | Ações principais |
|---|---|---|---|---|
| Farm noturno | Guerreiro | Ativo e favorito | Hoje, 20h30 | Editar, comparar |
| Economia | Manual | Disponível | Hoje, 18h22 | Ativar, editar |
| Forja superior | Arqueiro | Protegido | Ontem | Ativar, comparar |
| Alquimia | Manual | Disponível | 18/12 | Ativar, editar |

Menu adicional com duplicação, renomeação, favorito, proteção, exportação individual, histórico, desvinculação e exclusão.

### Editor

Editar sem afetar o bot em execução. Exibir nome, descrição, classe, seções, resumo das automações, recursos em risco, incompatibilidades e comparação com a configuração efetiva.

### Comparação

| Campo | Atual | Farm noturno | Efeito |
|---|---:|---:|---|
| Reserva de ouro | 100.000 | 500.000 | Aumenta a proteção |
| Forja máxima | Lendário | Raro | Reduz o teto |
| Chance mínima | 30% | 50% | Restringe tentativas |
| Reciclagem | Desligada | Ligada | **Permite destruição** |
| Criação | Desligada | Ligada | **Consome fragmentos** |
| Perdas consecutivas | 0 | 3 | Ativa pausa |

Sinalizar riscos com texto e ícone, sem depender exclusivamente da cor.

### Backup e recuperação

Distinguir exportação completa, perfil selecionado e estatísticas. Oferecer importação por substituição ou mesclagem, restauração da atualização, lixeira e histórico. Antes da confirmação, mostrar quantos perfis serão criados, atualizados, ignorados ou substituídos.

## 10. Layout, consistência e acessibilidade

A 5.1.0 uniformizou os ícones de ajuda e reorganizou reservas e estratégias. Ainda há diferenças entre componentes de gerações distintas.

| Severidade | Área | Melhoria |
|---|---|---|
| Média | Navegação | Categorias recolhíveis e favoritos para reduzir o menu crescente. |
| Média | Persistência | Indicador geral de confirmação e conflitos no cabeçalho fixo. |
| Média | Perfis e busca | Preservar foco durante atualizações e abrir seções fechadas antes de revelar o resultado. |
| Média | Estatísticas e Debug | Expansão progressiva e resumo da causa principal de incidentes. |
| Média | Cores e ícones | Complementar verde, amarelo e vermelho com texto e símbolos. Aumentar a área clicável dos ícones de 20 px. |
| Média | Escala | Consolidar zoom, media queries e container queries com base no espaço disponível. |
| Baixa | Botões e textos | Padronizar altura, borda e espaçamento. Evitar repetir no texto toda a descrição da ajuda. |
| Baixa | Movimento | Respeitar `prefers-reduced-motion`. |

### Variáveis de design

Preservar as cores existentes e centralizar dimensões e estados. Exemplo proposto:

```css
:root {
  --bg: #0f131a;
  --card: #171d28;
  --border: #283244;
  --text: #eef2f7;
  --muted: #9aa6b8;
  --accent: #4f8cff;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --control-height: 40px;
  --control-height-sm: 32px;
  --font-caption: 12px;
  --font-label: 13px;
  --font-body: 14px;
  --font-heading: 18px;
  --color-success: #56d9b0;
  --color-warning: #ffc16e;
  --color-danger: #ff858d;
}
```

### Feedback e atalhos

Exibir “Salvo”, “Salvando…”, “Não foi possível salvar”, “Atualizado por outra janela”, “Revisar alterações” ou “Alterações temporárias”. Anunciar falhas para tecnologias assistivas.

| Atalho proposto | Função |
|---|---|
| Ctrl + K ou / | Buscar configuração |
| Esc | Fechar ajuda ou diálogo |
| Alt + 1 a 4 | Visão geral, perfis, inventário e estatísticas, respectivamente |
| Ctrl + Z | Desfazer uma alteração elegível |

Restringir atalhos às configurações, respeitando atalhos reservados pelo navegador e a edição de texto. Verificar com Playwright e axe-core contraste de textos e controles, foco, ordem de tabulação, rótulos, anúncios de erro, elementos ocultos e escalas de 90% a 130%, incluindo janelas estreitas. **[Não verificado]** Avaliação completa de contraste, leitor de tela e WCAG.

## 11. Arquitetura, duplicações e manutenção

Globais como `RiftStreamContentState`, `RiftDecisions`, `RiftWorkshop`, `RiftControl`, `RiftPlan` e `RiftDiagnostics` dependem da ordem de carregamento. A falha histórica de `RiftRoutes` evidencia o risco de confundir contextos. Compor módulos ES com dependências explícitas e manter globais apenas nas fronteiras.

```js
const planner = createPlanner({ inventory, preferences, diagnostics, budget, policies });
```

A classificação atual por `includes("FUSE")`, `endsWith("EXECUTE")` e outras expressões está espalhada. `DUEL_FIGHT` possui autorização própria e fica fora da expressão de `mutatingRequest`. Essa diferença merece contrato explícito sem retirar as proteções próprias da arena.

```js
const operations = {
  TRIGGER_FUSE: {
    domain: "forge", mutation: true, consumesItems: true, consumesGold: true,
    requiresSnapshot: true, retry: "never", timeout: 15000
  },
  DUEL_FIGHT: {
    domain: "duels", mutation: true, consumesEnergy: true,
    requiresSnapshot: false, retry: "never", timeout: 15000
  }
};
```

Compartilhar o catálogo entre transporte, validação, estatísticas, controle financeiro, diagnóstico e retentativas. Consolidar classes, normalização de preferências, identificação de automações, escala, formatação numérica, códigos de bloqueio, comunicação com abas e timers de painel. Antes de remover símbolos aparentemente mortos, conferir o grafo de dependências, registros dinâmicos, callbacks e fronteiras de contexto.

<a id="compatibilidade"></a>

## 12. Compatibilidade e distribuição não compactada

O [manifesto](src/manifest.json) combina dois mecanismos MV3 no mesmo pacote.

```json
{
  "manifest_version": 3,
  "background": {
    "service_worker": "background.js",
    "scripts": [
      "routes.js", "history.js", "updates.js",
      "update-worker.js", "session.js", "background.js"
    ]
  }
}
```

Conforme a [documentação do manifesto](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background), Chrome 121+ ignora a chave scripts em MV3. Firefox usa o ambiente de scripts de background. Preservar a build universal e validar a versão mínima do restante das APIs.

**Fluxo de desenvolvimento:** Node 24, `npm ci --ignore-scripts`, `npm run build`. Carregar `dist/extension`, com o manifesto na raiz, em uma pasta fixa. Após editar, reconstruir e recarregar extensão e jogo. Usar o modo desenvolvedor apenas em ambientes autorizados. Avisos de segurança, permissões de host e políticas administrativas podem impedir instalação ou persistência. Não contornar esses controles.

| Navegador | Suporte esperado | Instalação local | Atualização assistida e ressalvas |
|---|---|---|---|
| Chrome | Muito alto | `chrome://extensions`, modo desenvolvedor | Referência principal. Autorizar a pasta. |
| Opera GX | Muito alto | `opera://extensions` | Validar autorização de escrita e limitadores do GX. |
| Firefox | Alto | `about:debugging#/runtime/this-firefox`, selecionar manifesto ou ZIP | Temporária. Reinstalar após reinício. Atualização manual. |
| Edge | Muito alto | `edge://extensions`, modo desenvolvedor | **[Não verificado]** Testar escrita em pasta, eficiência e abas suspensas. |
| Brave | Alto | `brave://extensions` | **[Não verificado]** Validar permissões, Shields e fluxo de escrita. |
| Vivaldi | Alto | `vivaldi://extensions` | **[Não verificado]** Validar hibernação e escrita. |
| Chromium independente | Alto | Gerenciador de extensões | **[Não verificado]** Depende da distribuição e APIs habilitadas. |
| Arc | Médio/alto | **[Não verificado]** | Confirmar modo desenvolvedor, pacote local, descarte e atualização. |
| Dia | Médio | **[Não verificado]** | Confirmar instalação de pasta e APIs necessárias. |
| Orion | Baixo/médio | **[Não verificado]** | Cobertura parcial de WebExtensions. Verificar MAIN e background. Preferir atualização manual. |
| Safari macOS | Baixo/médio | Pasta ou ZIP temporário em versões compatíveis | **[Não verificado]** Validar WebKit. Instalação temporária termina em 24 h ou ao fechar Safari. Avaliar empacotamento próprio para distribuição. |
| Safari iOS/iPadOS | Baixo | Distribuição específica | **[Não verificado]** Restrições de segundo plano. Sem atualizador assistido previsto. |

A experiência anterior relatada cobre Chrome, Opera GX e Firefox. Para expansão, validar Edge, Brave, Vivaldi, Chromium independente, Arc/Dia e, havendo demanda, Safari/Orion.

### Capacidades, limites e degradação controlada

| API | Avaliação e resposta a indisponibilidade |
|---|---|
| `storage.local` | Essencial em Chrome e Firefox. Se falhar, mostrar erro e bloquear consumo inseguro. |
| `storage.session` | Disponível em versões modernas. Manter popup funcional sem cronômetro quando faltar. |
| `alarms` | Manutenção e watchdog. Informar se não houver suporte. |
| `runtime.sendMessage`, `tabs.sendMessage` | Testar callbacks, Promises, perda do receptor e reinício do serviço. |
| Background | Worker no Chromium, scripts no Firefox. Registrar listeners no carregamento e reconstituir estado. |
| `world: MAIN` | Validar versão mínima e CSP. Se incompatível, mostrar diagnóstico e não iniciar comandos. |
| `navigator.locks` | Essencial para eleição segura. Sem exclusividade, suspender mutações. |
| `showDirectoryPicker` | Verificar no contexto da página de opções. Sem suporte, oferecer download manual. |
| `tabs.autoDiscardable` | Testar propriedade, alteração efetiva e restauração por navegador. Mostrar indisponibilidade. |
| `power` | Opcional. Sem suporte ou autorização, permanecer no modo normal. |
| `offscreen` | Sem dependência atual. Não exigir para o fluxo principal. |

Proposta conceitual de detecção, sempre no contexto que consumirá a API:

```js
const api = globalThis.browser ?? globalThis.chrome;
const capabilities = {
  sessionStorage: Boolean(api?.storage?.session),
  alarms: Boolean(api?.alarms),
  power: Boolean(api?.power?.requestKeepAwake),
  offscreen: Boolean(api?.offscreen),
  webLocks: Boolean(globalThis.navigator?.locks),
  directoryPicker: typeof globalThis.showDirectoryPicker === "function"
};
```

Conferir permissões e erros de chamada além da presença do método. Não depender de window no service worker. O adaptador de storage existente permite ampliar a camada de compatibilidade sem introduzir imediatamente um polyfill geral.

<a id="energia"></a>

## 13. Prevenção de suspensão e economia

### Estado atual

Já existem eleição de executora, Web Locks, polling em segundo plano, observação de foco e visibilidade, tratamento de freeze/resume e pagehide/pageshow, retorno de rede, watchdog local, proteção condicional via autoDiscardable, medição de atraso e indicador de presença. O diagnóstico de throttling é parcial.

Ainda faltam alarme de saúde independente, política configurável de energia, solicitação opcional de sistema ativo e reconciliação durável entre abas. Presença estimada pelo cliente, recebimento de respostas e atividade efetiva no servidor são sinais distintos. O indicador da aba não confirma progresso do personagem.

| Estado | O que acontece | Recuperação |
|---|---|---|
| Sem foco | A página pode continuar visível sem interação. | Geralmente simples. |
| Oculta | O navegador pode agrupar e atrasar timers. | Recalcular prazos reais. |
| Congelada | Tarefas JavaScript da página ficam suspensas. | Aguardar retomada do navegador ou outra aba apta. |
| Descartada | Documento e estado em memória são removidos. | Recarregar e reinicializar antes de consumir. |
| Sistema suspenso | O navegador deixa de executar normalmente. | Aguardar o SO, revalidar sessão e reconciliar. |

### Ferramentas e limites

| Mecanismo | Uso recomendado | Limitação ou custo |
|---|---|---|
| `chrome.alarms` | Watchdog independente e manutenção. | Pode atrasar. Não equivale a agendador de tempo real. |
| `chrome.power.requestKeepAwake("system")` | Solicitar que o sistema permaneça ativo com tela apagada, mediante consentimento. | Maior consumo, principalmente em notebook. Não impede encerramento, hibernação forçada ou política administrativa. |
| `chrome.power.requestKeepAwake("display")` | Manter também a tela ligada quando justificado. | Evitar como padrão pelo custo energético. |
| `offscreen` | Somente funcionalidades legítimas que exijam documento e motivo suportado. | Não há necessidade atual. Não usar para sustentar o worker artificialmente. |
| Web Locks | Exclusividade entre contextos da mesma origem e partição. | Não impede congelamento nem coordena navegadores ou perfis isolados. |
| `setInterval` | UI periódica simples. | Sujeito a atrasos. |
| `setTimeout` recursivo | Agendar uma próxima leitura depois da anterior, sem acumular ciclos. | Também sofre throttling. |
| `requestAnimationFrame` | Atualizações visuais e gráficos. | Geralmente pausado em páginas ocultas. |
| Web Worker | Agregações pesadas, se a medição justificar. | Não garante execução durante congelamento. |
| Service worker | Coordenação e eventos. | Pode encerrar após cerca de 30 s de inatividade. Persistir dados necessários à retomada. |
| IndexedDB | Recuperação transacional. | Armazenamento não mantém processos ativos. |

Exemplo de alarme futuro, separado dos alarmes existentes de atualização e retenção:

```js
chrome.alarms.create("rift-farm-health", { periodInMinutes: 1 });
```

Verificar se o bot está ligado, aba principal, última resposta, último ciclo, última operação bem-sucedida, descarte, congelamento quando disponível, operações pendentes e receptor da aba. Recriar alarmes ausentes ao iniciar o serviço. Deixar o consumo sob responsabilidade do executor autorizado.

**Energia opcional:** desligada por padrão. Mostrar estado e prazo, obter consentimento, reconciliar após reinício e chamar `releaseKeepAwake()` ao desativar, perder a sessão, ficar sem executora ou terminar a duração escolhida. Avisar sobre bateria e a etapa manual de instalação por nova permissão.

Não usar reprodução artificial de mídia, documentos ocultos sem finalidade compatível, atividade simulada ou ciclos intensivos para contornar políticas. **[Não verificado]** O backend pode tratar de forma diferente duas sessões da mesma conta em navegadores diferentes. As travas locais não coordenam esses ambientes.

## 14. GPU, foco e ajustes externos

O trabalho principal envolve JavaScript, HTTP, JSON, comparação de inventários, storage e reconciliação. A GPU participa sobretudo da renderização do jogo. **[Não verificado]** Não houve medição comparativa em hardware físico nesta auditoria.

| Cenário | Expectativa a validar |
|---|---|
| GPU ativa, janela focada | Renderização acelerada e agendamento normal. |
| GPU ativa, minimizada | Menor trabalho visual, ainda sujeito a políticas de segundo plano. |
| GPU desativada, focada | Possível aumento de CPU na renderização. |
| GPU desativada, minimizada | Throttling continua possível. |
| GPU em baixo consumo | Não prova falha de execução. Confirmar por eventos. |
| Reinício do processo gráfico | Possível instabilidade visual ou recarga. |

Manter aceleração ativada inicialmente e comparar sessões equivalentes. Não usar a configuração gráfica como garantia contra suspensão.

| Ambiente | Ajuste operacional voluntário | Trade-off |
|---|---|---|
| Chrome | Incluir o domínio do jogo em sites mantidos ativos e conferir economia de energia. Fechar abas desnecessárias. | Maior memória residente. |
| Opera GX | Comparar CPU, RAM e rede com e sem limitadores restritivos. | Menor disponibilidade de recursos para outras aplicações. |
| Edge | Avaliar exceções de abas em suspensão e modo de eficiência. **[Não verificado]** | Mais memória e energia. |
| Windows 11 | Separar desligamento da tela e suspensão automática. Conferir políticas de economia e modo de eficiência do processo. | Mais consumo se o computador permanecer acordado. |

Não forçar prioridade de tempo real nem desativar serviços indiscriminadamente. A extensão não substitui as configurações de energia do SO.

## 15. Proposta de execução prolongada

Nova área **Execução e energia**. Valores iniciais para medição, sem aumento proposto na frequência de requests do jogo.

| Política | Econômico | Equilibrado | Prolongado |
|---|---:|---:|---:|
| Consulta de personagem | 45–60 s | 20 s | 20 s |
| Missões em segundo plano | 10 min | 10 min | 10 min |
| Watchdog local | 60 s | 15 s | 15 s |
| Watchdog independente | 5 min | 2 min | 1 min |
| Proteção contra descarte | Opcional | Principal | Principal |
| Sistema ativo | Desligado | Desligado | Opcional |
| Atualização de painel oculto | Suspensa | Suspensa | Suspensa |
| Diagnóstico | Básico | Normal | Completo |
| Recuperação de leitura | Sim | Sim | Sim |
| Repetição automática de POST incerto | Nunca | Nunca | Nunca |

### Card de saúde na Visão geral

Exemplo ilustrativo: estado operacional, aba executora RiftStream, última resposta há 8 s, última automação há 2 min, intervalo esperado de 20 s, média real de 21,4 s, atraso P95 de 3,8 s, última reconciliação há 17 min, proteções de descarte e energia ativas, sessão autenticada e zero operações incertas.

Calcular `delayMs = Date.now() - expectedAt`. Analisar janelas de amostras e separar atraso local de latência de transporte, indisponibilidade de rede, falta de recursos e pausas intencionais.

| Condição proposta | Estado |
|---|---|
| Até 5 s de atraso | Normal |
| Acima de 5 até 15 s | Atraso leve |
| Acima de 15 até 40 s | Degradado |
| Acima de 40 s repetidamente | Possível throttling |
| Sem resposta esperada por mais de 90 s | Recuperação |
| Sem resposta esperada por mais de 5 min | Intervenção necessária |

Uma amostra isolada não comprova throttling. Não gerar incidentes quando a automação está legitimamente ociosa.

```mermaid
flowchart TD
    A[Watchdog detecta atraso] --> B{Bot ligado?}
    B -- Não --> C[Encerrar verificação]
    B -- Sim --> D{Existe executora?}
    D -- Não --> E[Verificar candidatas]
    D -- Sim --> F{Aba responde?}
    F -- Sim --> G[Consultar saúde e inventário]
    F -- Não --> H[Verificar descarte e congelamento]
    H --> I[Solicitar recuperação segura]
    E --> J[Eleger aba autenticada]
    J --> K[Reconciliar operações pendentes]
    G --> K
    I --> K
    K --> L{Estado confirmado?}
    L -- Sim --> M[Retomar planejamento]
    L -- Não --> N[Pausar consumo e informar motivo]
```

## 16. Oportunidades de produto

| Funcionalidade | Valor esperado | Complexidade |
|---|---|---|
| Histórico de alterações e desfazer | Muito alto | Média |
| Duplicar perfis | Muito alto | Baixa |
| Comparar perfis | Muito alto | Média |
| Perfis temporários | Alto | Média |
| Proteção contra edição | Alto | Baixa |
| Execução prolongada | Muito alto | Média |
| Indicador de throttling | Muito alto | Média |
| Recuperação de operações incertas | Muito alto | Alta |
| Relatório de incidentes | Alto | Média |
| Exportação de diagnóstico sanitizado | Alto | Baixa |
| Notificações configuráveis | Alto | Média |
| Favoritos de configurações | Médio | Baixa |
| Modo compacto | Médio | Baixa |
| Pesquisa global de operações | Alto | Média |
| Simulação de consumo financeiro acumulado | Muito alto | Alta |
| Estimativa de tempo para metas | Alto | Média |
| Comparação de eficiência entre sessões | Alto | Média |
| Detecção de mudanças nos contratos da API | Muito alto | Alta |
| Desempenho por navegador | Médio | Média |

### Relatório de encerramento de sessão

Aproveitar módulos de histórico, monitoramento e sessões. Valores fictícios para orientar a interface:

| Métrica | Exemplo |
|---|---:|
| Duração total | 12 h 37 min |
| Tempo operacional | 12 h 21 min |
| Recuperação | 16 min |
| Ouro líquido | +4.750.000 |
| Equipamentos consumidos | 1.478 |
| Forjas | 392 |
| Forjas superiores | 38 |
| Perdas na roleta | 11 |
| Gemas combinadas | 580 |
| Missões resgatadas | 5 |
| Duelos | 42 |
| Erros HTTP | 7 |
| Recuperações automáticas | 3 |

Separar medidas confirmadas de estimativas, sinalizar lacunas e evitar dupla contagem de subcategorias.

<a id="testes"></a>

## 17. Testes e qualidade

**Linha de base registrada na auditoria:** 98 arquivos rastreados em src, 23 arquivos de testes, 293 testes na entrega 5.1.0, 279 executados e aprovados nesta revisão. A cobertura de linhas, condições e branches não foi medida.

### Cenários de regressão

| Grupo | Casos a automatizar |
|---|---|
| Perfis | Duas janelas, modelo manual sobre automático, migração 1 → 2, divergência interna, renomeação preservando metas, duplicação independente, importação parcial, quota, interrupção da migração e perfil inativo inválido. |
| Automações | Troca de personagem durante autorização, desligamento com operação pendente, transferência com POST em andamento, confirmação tardia, perfil alterado após montagem, TTL expirado, perdas após mudança de classe e proteção alterada no meio do ciclo. |
| Compatibilidade | Ausência de storage de sessão, locks, autoDiscardable e seletor de diretórios. Reinício de worker, abas com extensão antiga, callbacks, Promises e mensagens sem receptor. |
| Segurança | Credenciais fictícias nos logs, entradas inválidas na ponte, CSP, permissões novas e validação pelo instalador anterior. |
| Interface | Abertura da busca em detalhes fechados, manutenção de foco, falha de gravação, recuperação, teclado, contraste e diferenças visuais. |

### Ensaios prolongados propostos

| Cenário | Duração |
|---|---:|
| Navegador focado | 2 h |
| Janela sem foco | 2 h |
| Navegador minimizado | 6 h |
| GPU ligada e desligada | 6 h por configuração |
| Perda de internet e retorno | 30 min |
| Suspensão e retomada do computador | 5 ciclos |
| Farm contínuo | 24 h |
| Estabilidade estendida | 72 h |

Usar relógio controlado e respostas anonimizadas para a maioria dos cenários. Executar suspensão, consumo e memória reais em ambiente autorizado. Registrar versão, SO, escala, perfil energético, foco, GPU, latência, atrasos, uso de recursos, falhas e reconciliações. Não publicar tokens, inventários ou dados pessoais.

### Pipeline

Manter Node 24 e as versões das actions adotadas pelo projeto. Comandos da base:

```sh
npm ci --ignore-scripts
npm run lint
npm run validate:manifest
npm run check
npm test
```

Comandos **propostos**, ainda sem obrigação de existir no package.json da 5.1.0:

```sh
npm run test:coverage
npm run test:integration
npm run test:ui
npm run test:accessibility
npm run test:upgrade
```

Adicionar cobertura mínima progressiva, comparação visual, migração de backups anteriores, comparação de permissões entre releases, leitura pelo instalador anterior, análise de dependências, verificação de contratos de mensagens e detecção de referências globais ausentes.

<a id="ondas"></a>

## 18. Roadmap em ondas

**Progresso na beta.24** · 82 de 85 itens concluídos (96,5%). Os 68 objetivos foram concluídos. Restam 3 dos 17 critérios de aceite.

| Onda | Objetivos | Aceite | Total |
|---|---:|---:|---:|
| 1 · Estabilidade e compatibilidade | 25/25 | 6/6 | 31/31 |
| 2 · Perfis e resiliência | 24/24 | 4/7 | 28/31 |
| 3 · Interface, desempenho e entrega | 19/19 | 4/4 | 23/23 |

Cada caixa das seções consolidadas da seção 18 vale um ponto. As subseções por beta registram evidências e ensaios específicos e ficam fora da soma para evitar contagem dupla. O percentual mede itens concluídos, sem estimar horas restantes. Manter os aceites abertos até obter as evidências correspondentes.

<a id="aceite"></a>

### Aceite da versão 5.2.0

Na homologação da beta.22 foram confirmados 8 dos 11 itens restantes, incluindo Edge, Brave e Vivaldi. As três pendências abaixo pertencem à onda 2. A seção reúne os critérios das três ondas. Os registros históricos por beta não representam pendências adicionais.

#### Pendentes · Energia e retomada

- [ ] **Retomada após congelamento** — Em duas abas de teste, congele a principal durante uma operação pendente. Verifique se a nova executora aguarda o prazo e consulta o personagem antes de outra escrita. Registre a sequência de chamadas e confira se o consumo foi contabilizado uma única vez.
- [ ] **Controle de energia** — Ative a proteção por 30 minutos no modo Prolongado. Em tentativas separadas, confira encerramento manual, expiração, pausa do bot e perda da aba principal. A proteção deve ser liberada sem reativação espontânea.
- [ ] **Sessão real de 24 horas** — Preencha a tabela, registre eventuais trocas de ritmo, atrasos, reconciliações e descartes. Compare saldo, ações e erros com os relatórios de início e fim.

Registre navegador, versão, sistema, GPU, modo de energia e horário inicial. O histórico de mudanças de estado ajuda a identificar atrasos. Para confirmar congelamento e retomada, inclua o registro do ciclo de vida e das chamadas.

| Momento | Memória | Foco e energia | Pausas e descartes | Ações, erros e saldo |
|---|---|---|---|---|
| Início | | | | |
| 2 h | | | | |
| 6 h | | | | |
| 24 h | | | | |

#### Critérios concluídos

##### Onda 1

- [x] Nenhuma perda de preferências nas edições concorrentes simuladas.
- [x] Operação cancelada antes do envio não contabilizada como enviada.
- [x] Nenhum POST incerto repetido automaticamente.
- [x] Backups atuais continuam legíveis e divergências são explicadas.
- [x] Atualização validada a partir da 5.1.0.
- [x] Todos os testes existentes e as novas regressões passam na suíte local da beta.18.

##### Onda 2

- [x] Migração preserva preferências efetivas, inclusive proteções de consumo.
- [x] Revisão e perfil anteriores podem ser recuperados.
- [x] Proteção financeira preservada entre abas. Ensaios automatizados com reserva concorrente, débito e confirmação tardia.
- [x] Procedimento para novas permissões documentado e testado.

##### Onda 3

- [x] Sem regressões de layout ou perda de foco nas telas e escalas de referência.
- [x] Testes visuais, funcionais, de acessibilidade e de atualização com evidências reproduzíveis.
- [x] Pacote validado com a versão anterior e procedimento de recuperação documentado.
- [x] Registrar resultados dos testes prolongados e limitações por navegador.

### Política de publicação

As três ondas compartilham a sequência contínua **5.2.0-beta.N** no canal **Estável e beta**. Haverá uma única publicação estável ao concluir a última onda e validar os critérios acumulados. Não criar tags estáveis intermediárias. Os testes locais e a publicação no GitHub são etapas separadas.

### Onda 1 · 5.2.0 — Estabilidade e base cross-browser

**Prioridade muito alta.** Corrigir riscos atuais antes da migração de dados. A01–A08 orientam a implementação. A camada durável para transferência de execução será concluída na onda 2.

#### 5.2.0-beta.1 · Preferências e compatibilidade

A primeira entrega trata A01–A03. A proteção inicial de A02 consiste em confirmação, prévia e cópia reversível com limite de 40 perfis. A ativação temporária e o histórico completo continuam pendentes. A revisão fica fora do JSON portátil. A ausência de `storage.session` desabilita o relógio e a proteção de abas dependente dessa API.

**Validação manual com o bot desligado**

- Ensaio histórico · Exportar a configuração na 5.1.0 e registrar o total de eventos antes de atualizar pelo canal beta.
- Ensaio histórico · Reabrir as configurações e recarregar o jogo. Conferir preferências, perfis e histórico.
- Ensaio histórico · Editar reserva e limite de ouro em duas janelas. Repetir com o mesmo campo e verificar o aviso de conflito.
- Ensaio histórico · Trocar de classe durante a edição de um limite. Confirmar que o perfil de destino continua intacto.
- Ensaio histórico · Cancelar uma prévia sem criar cópias. Confirmar outra e recuperar o perfil anterior pela cópia.
- Ensaio histórico · Importar um backup válido e tentar importar uma cópia divergente. Conferir que a segunda tentativa mantém o estado anterior.

#### 5.2.0-beta.2 · Reservas e transferência de controle

Esta beta trata A05 e a primeira parte de A06. O background serializa a autorização, guarda uma pendência em `storage.local` e, quando aplicável, grava o débito junto dela. São mantidos os 128 identificadores encerrados mais recentes para ignorar mensagens repetidas. O registro fica fora dos backups de preferências.

A fronteira para devolver recursos é o envio ao script da página. Depois desse ponto, uma resposta perdida, expirada ou com erro de servidor mantém o débito. A nova executora aguarda o prazo e exige uma consulta correlacionada do personagem antes de replanejar. Essa leitura confirma o estado observado. O cliente não consegue garantir execução única no servidor nem atribuir cada variação de saldo a um POST. A reconciliação detalhada por operação continua prevista para a Onda 2.

**Testes locais** · Reserva duplicada, cancelamento antecipado ou tardio, virada de hora, erro 503, perda de autorização, troca de aba com congelamento e rejeição de leitura de outra época.

**Validação manual em ambiente de teste**

- Ensaio histórico · Atualizar da beta.1 com a fila vazia. Conferir perfis, histórico e orçamento.
- Ensaio histórico · Com duas abas abertas, verificar a troca de controle durante uma operação de baixo custo. Conferir as requisições no painel de rede.
- Ensaio histórico · Simular interrupção da conexão após o envio. Confirmar o aviso na Visão geral e em Debug e a consulta do personagem antes de outra escrita.
- Ensaio histórico · Verificar a retomada no Chrome, Firefox e Opera GX, inclusive com a aba anterior suspensa.

#### 5.2.0-beta.3 · Forja, catálogo e simulação

A07 e A08. A sequência é compartilhada entre abas por identificador, classe e perfil ativo. Quando não há identificador estável, a classe e o perfil definem o grupo. A fila do background grava a sequência junto da conclusão da tentativa. O limite é conferido antes de autorizar outra forja. A chave local `riftForgeStreaks` fica fora do backup, e o evento `runtime.onStartup` limpa as contagens. A redefinição manual abrange a instalação inteira.

O catálogo comum descreve as 24 operações, os tipos das respostas e os efeitos no inventário e no orçamento. A prévia de aprimoramento continua sendo uma leitura via POST. A arena respeita a trava de escrita e tem regras próprias de inventário e consumo.

A prévia de consumo calcula saldo e orçamento acumulados, reaproveita o cálculo de chance e a decisão de alquimia e indica dependências externas. É uma projeção limitada ao estoque observado. Custos desconhecidos deixam a leitura parcial. Mudanças do servidor exigem nova avaliação.

**Validação manual**

- Ensaio histórico · Com limite de perdas baixo, transferir a aba e recarregar a página. Conferir a contagem em Debug.
- Ensaio histórico · Alternar entre dois personagens identificados e voltar ao primeiro. Repetir com dois perfis.
- Ensaio histórico · Confirmar que a redefinição manual exige confirmação e que uma nova sessão do navegador inicia sem perdas.
- Ensaio histórico · Simular dois lotes com saldo para apenas um. Comparar o bloqueio por orçamento e o mínimo de chance com a execução.
- Ensaio histórico · Conferir a ação inicial da alquimia com criação, reciclagem e evolução habilitadas.

#### 5.2.0-beta.4 · Contratos, segurança e compatibilidade

- A ponte valida identificação, prazos, argumentos e respostas. A origem da página continua sem autenticar o emissor.
- A validação do manifesto é compartilhada entre build e instalador. Console e painel usam o mesmo filtro de credenciais.
- Debug mostra as dependências obrigatórias e opcionais. O instalador oferece atualização manual quando faltam APIs.
- Os testes e o empacotamento geram ZIP em memória no Node 24. A pipeline inclui Windows via CMD.

**Antes da estável**

- Ensaio histórico · Confirmar o resultado da pipeline no Windows e executar a instalação assistida a partir da beta.3 em uma cópia de teste.
- Ensaio histórico · Conferir Debug, troca de personagem, automações e atualização manual no Chrome, Opera GX e Firefox.
- Ensaio histórico · Registrar os resultados da matriz de navegadores abaixo.

#### Confiabilidade

- [x] Centralizar gravações de preferências.
- [x] Evitar sobrescrita concorrente de `advanced` com alterações parciais.
- [x] Implementar revisão e resolução de conflitos.
- [x] Corrigir aplicação de modelo manual sobre perfil ativo.
- [x] Validar consistência interna de backups do schema 1.
- [x] Corrigir escopo e redefinição da sequência de perdas.
- [x] Cancelar reservas financeiras comprovadamente não enviadas.
- [x] Tratar operações incertas e exigir nova leitura.
- [x] Rever o fallback de 30 minutos de AFK.
- [x] Mostrar falhas de persistência e restaurar o valor confirmado. Verificado no controle de escala da beta.18.

#### Arquitetura e segurança

- [x] Criar catálogo central de operações.
- [x] Consolidar classificação das mutações e exceções da arena.
- [x] Centralizar capacidades do navegador.
- [x] Separar dependências opcionais das obrigatórias.
- [x] Expandir checkJs para preferências e contratos.
- [x] Reforçar validação defensiva entre os contextos.
- [x] Minimizar dados trafegados em MAIN.
- [x] Padronizar sanitização e testar credenciais fictícias.
- [x] Validar CSP e permissões na pipeline.

#### Compatibilidade

- [x] Implementar fallback para ausência de `storage.session`.
- [x] Diagnosticar APIs indisponíveis no painel.
- [x] Validar Edge.
- [x] Validar Brave.
- [x] Validar Vivaldi.
- [x] Preservar a build universal para os navegadores atuais.

### Onda 2 · Perfis V2 e resiliência

**Prioridade alta.** Depende da persistência revisada e dos contratos da primeira onda.

#### 5.2.0-beta.5 · Migração e portabilidade

Ao abrir as configurações, a extensão valida os modelos existentes e grava os UUIDs e a cópia anterior na mesma operação local, com controle de revisão. O documento V2 vincula classes por UUID e mantém escala e DEBUG globais. O executor, as metas e as sequências de forja continuam usando nomes durante a transição.

A suíte de perfis cobre concorrência, falha de gravação, importação e restauração simuladas. Ainda é preciso validar o fluxo em navegadores reais, com uma instalação da beta.4 e seus backups. As pendências da Onda 1 continuam válidas.

#### 5.2.0-beta.6 · Histórico e proteção dos perfis

O escritor serial prepara as revisões e o conjunto de modelos em uma transação IndexedDB. A gravação local publica a chave confirmada, o índice e a projeção de execução juntos. Uma falha local deixa a revisão preparada invisível. A próxima gravação remove registros órfãos. Entradas vencidas deixam de ser restauráveis no prazo e a limpeza física ocorre nas gravações seguintes.

Modelos anteriores preservam a chave histórica de metas e perdas após renomeação. Novos modelos usam uma referência derivada do UUID. A proteção também cobre o salvamento automático. A recuperação de exclusão não toma o vínculo de classe de outro modelo.

Testes em Node 24 usam IndexedDB simulado. Validar atualização e reinício nos navegadores reais, troca de classe com perfil protegido e uso prolongado. O histórico é local e não integra o backup portátil.

#### 5.2.0-beta.7 · Rascunhos, comparação e sessão temporária

A edição e a mesclagem seletiva trabalham por UUID com verificação da revisão antes de confirmar. Um perfil em uso ou protegido só pode ser editado como cópia. Um backup externo completo começa na configuração geral e aguarda confirmação local da classe. A restauração das cópias locais mantém o fluxo anterior.

O modo temporário publica as opções efetivas e a cópia anterior em storage.local. A chave de validade fica em storage.session. O background verifica a sessão antes de reservar recursos e restaura as opções anteriores com o bot parado quando a chave expira. A troca de classe fica suspensa durante a sessão. Sem essa API, o recurso fica indisponível.

Testes automatizados cobrem edição, conflito por UUID e nome, proteção, importação e reinício simulado. Validar o fluxo nos navegadores reais, incluindo retomada e atualização assistida com sessão aberta.

**Próxima etapa** · Execução prolongada, modos de energia e diagnóstico de interrupções. A sequência continua em beta.

#### Perfis V2

- [x] Definir schema 2 e identificadores UUID.
- [x] Migrar automaticamente o legado, com cópia recuperável.
- [x] Implementar repositório transacional IndexedDB.
- [x] Manter histórico de revisões e desfazer.
- [x] Duplicar como cópia manual independente.
- [x] Renomear sem perder referências.
- [x] Favoritar e proteger perfis contra edição.
- [x] Criar editor independente da execução e comparação entre modelos.
- [x] Exportar perfis individuais.
- [x] Importar com mesclagem e resolução de conflitos.
- [x] Implementar perfis temporários.
- [x] Separar preferências globais e ativação local.
- [x] Salvar backup antes da importação.
- [x] Preservar referências de metas e permitir recuperar exclusões.

#### 5.2.0-beta.8 · Execução e energia

O modo Equilibrado é o padrão. A aba usa a política global para agendar consultas e a verificação local. O alarme independente consulta as abas sem enviar operações ao jogo. Somente a executora pode solicitar a leitura de recuperação. Abas descartadas e congeladas são identificadas quando a API expõe seu estado. As medições manuais não alteram a disponibilidade amostral.

O histórico móvel mantém até 1.440 medições e 100 mudanças em 24 horas. Dois atrasos acima de 40 segundos nas últimas cinco observações indicam possível limitação local. Falta de conexão, erros de transporte e HTTP 429 recebem diagnósticos próprios. Testes com relógio e abas simulados cobrem transferência, atraso, descarte, retorno e reconciliação. Continuam pendentes a validação com navegadores reais e o ensaio de 24 horas.

#### 5.2.0-beta.9 · Energia opcional

- [x] Solicitar `power` por gesto explícito no modo Prolongado e limitar a proteção à sessão, executora e prazo escolhidos.
- [x] Testar com APIs simuladas a recusa, o cancelamento, a expiração, a troca de aba e o reinício do serviço.
- [x] Documentar a migração no CHANGELOG e verificar a recusa do pacote pelo instalador anterior.
- Ensaio histórico · Validar em navegador real a migração, preservação dos dados, consumo, revogação e funcionamento sem suporte. Registrar o ensaio de 24 horas antes da versão estável.

A validação em uso prolongado segue pendente durante a onda 3.

#### Execução prolongada

- [x] Criar a área Execução e energia e os três modos propostos.
- [x] Introduzir watchdog independente no background.
- [x] Proteger contra descarte apenas a aba executora e restaurar estados anteriores.
- [x] Planejar a instalação manual exigida por novas permissões.
- [x] Oferecer integração opcional com power quando suportada.
- [x] Registrar operações pendentes entre abas.
- [x] Garantir transferência segura do executor.
- [x] Detectar atrasos e distinguir possível throttling de falhas de rede.
- [x] Diagnosticar congelamento e recuperar após suspensão.
- [x] Manter histórico de interrupções e relatório de disponibilidade.

### Onda 3 · Interface, performance e entrega

**Prioridade média/alta.** Usar os estados e dados das ondas anteriores.

#### 5.2.0-beta.10 · Formulários e salvamento

- [x] Unificar campos de texto, valores e seletores, preservar caixas de seleção e destacar foco por teclado.
- [x] Exibir o resultado das gravações da página no cabeçalho, incluindo falhas concorrentes, conflitos e bloqueios.
- Ensaio histórico · Conferir o painel em Firefox e Opera GX com os perfis de uso diário.

#### 5.2.0-beta.11 · Navegação e controles de energia

- [x] Recolher categorias mantendo favoritos acessíveis, sincronizar preferências locais e oferecer modo compacto.
- [x] Voltar ao topo respeitando a preferência de movimento reduzido.
- [x] Padronizar os três botões da proteção de energia.

#### 5.2.0-beta.12 · Busca e atalhos

- [x] Incluir títulos de seções expansíveis na busca, abrir os ancestrais e focar o destino.
- [x] Oferecer ajuda com `?`, busca com `/` ou Alt + Shift + F e navegação com Alt + Shift + 1 a 4.
- [x] Preservar Ctrl + K, Ctrl + Z e Alt + 1 a 4. Alt + Shift + Z desfaz uma alteração visual local elegível.
- [x] Permitir desativar as teclas avulsas e respeitar a edição e a composição de texto.

#### 5.2.0-beta.13 · Feedback das operações

- [x] Padronizar mensagens e distinguir leitura em curso, ausência de dados, sucesso, aviso e erro.
- [x] Aguardar consultas de estatísticas e leituras enfileiradas de inventário.
- [x] Cobrir troca de aba, falha de confirmação e respostas de filtros superados em testes.

#### 5.2.0-beta.14 · Acessibilidade

- [x] Ajustar contraste, foco de teclado e nomes acessíveis no painel e no popup.
- [x] Vincular ajuda às opções e permitir leitura por teclado e ponteiro.
- [x] Oferecer navegação horizontal nos gráficos, preservando a posição durante atualizações.
- Ensaio histórico · Validar com leitor de tela e em Firefox e Opera GX. A verificação automatizada cobre apenas os estados exercitados.

#### 5.2.0-beta.15 · Relatórios de sessão e saúde

- [x] Consultar a execução atual e anteriores, com tempos estimados, cobertura, tentativas de recuperação e atraso máximo observado.
- [x] Exportar as métricas e separar forjas comuns, superiores, perdas efetivas e erros HTTP.
- Ensaio histórico · Conferir em sessão real prolongada os intervalos de suspensão, a troca de ritmo e o encerramento em cada navegador.

#### 5.2.0-beta.16 · Contratos e cobertura

- [x] Ampliar o checkJs estrito de quatro para oito módulos.
- [x] Aplicar limites agregados de 95% de linhas, 85% de ramificações e 95% de funções nesses módulos em testes e publicação.
- [x] Exercitar os contratos diretamente, inclusive com dados de sessão ausentes ou inválidos.
- Ensaio histórico · Expandir gradualmente o conjunto verificado e acompanhar a cobertura dos demais contextos.

#### 5.2.0-beta.17 · Integração entre contextos

- [x] Conectar os scripts compilados do painel, background, conteúdo e página em ambientes isolados.
- [x] Verificar edições concorrentes, falha de persistência, mensagens restritas e sincronização de estado.
- [x] Validar a suspensão por HTTP 401 e a entrega de métricas sem duplicação após perda da confirmação.
- Ensaio histórico · Conferir em navegadores reais a reinicialização do serviço e o descarte de abas.

#### 5.2.0-beta.18 · Regressões visuais

- [x] Verificar as 14 abas, o popup, o alinhamento dos títulos e cartões, o foco ao acessar a seção e a restauração da escala após erro.
- [x] Integrar Playwright à CI e à publicação com evidências em PNG e JSON.
- Ensaio histórico · Repetir a matriz com a extensão instalada, incluindo Firefox, Opera GX e DPI nativo do Windows.

#### 5.2.0-beta.19 · Acessibilidade, perfis, assinatura e documentação

Consolida as antigas propostas 19, 20, 23 e 24. A contagem registra entregas técnicas. Os ensaios de campo e a publicação assinada de produção seguem pendentes.

- [x] Executar axe-core em 29 cenários. Corrigir tabelas sem acesso por teclado e sobreposição no menu.
- [x] Separar cópia explícita para o perfil ativo e uso temporário. Cobrir migração e preservação de limites.
- [x] Assinar e verificar ZIPs de teste com Ed25519. Documentar preparação, rotação e recuperação das chaves.
- [x] Separar a documentação de uso e manutenção, com inventário de rotas verificado por teste.
- Ensaio histórico · Configurar RIFT_RELEASE_KEY, confirmar a chave pública no repositório e validar a primeira publicação.
- Ensaio histórico · Revisar manualmente os itens incompletos do axe-core, teclado e leitor de tela.

#### 5.2.0-beta.20 · Atualização e recuperação

- [x] Ensaiar o ZIP universal com os instaladores da beta.19 e da versão atual, incluindo assinatura de teste, falha de escrita e recuperação.
- [x] Conferir instalação manual obrigatória da 5.1.0, importação dos perfis e preservação do histórico em banco simulado.
- [x] Automatizar a matriz visual local e documentar a validação manual.
- Ensaio histórico · Confirmar a instalação em navegadores reais e comparar os dados antes e depois.

#### 5.2.0-beta.21 · Desempenho, energia e reconciliação

- [x] Simular dois dias em cada modo com oito congelamentos, limites de retenção e encerramento das consultas.
- [x] Medir heap, nós do DOM e listeners durante 280 navegações com Chromium em escala de 110%.
- [x] Conferir falha de leitura local, transferência, confirmação duplicada e alarme antecipado.
- Ensaio histórico · Registrar o ensaio real de 24 horas e repetir o roteiro nos navegadores de destino antes da estável.

#### 5.2.0-beta.22 · Candidata à versão estável

O roteiro daquela beta foi consolidado na [seção de aceite](#aceite) da beta.23.

- Backups e migração passaram pelas suítes de perfis e de atualização. Os testes comparam configurações completas e recusam referências inválidas.
- O histórico de revisões, a restauração de cópia e a lixeira foram verificados em testes locais com IndexedDB simulado.
- As evidências automatizadas são reproduzíveis conforme [Testes](docs/TESTING.md). A seção de aceite registra o resultado da homologação posterior.

#### 5.2.0-beta.24 · Ajustes de navegação e retomada

- [x] Categorias retráteis e controles uniformes. O modo compacto foi retirado.
- [x] Duelos persistentes, legenda de estados e recuperação confirmada.
- [x] Avisos temporários e versão beta no suporte.

#### 5.2.0-beta.23 · Perfis salvos

A lista de perfis agrupa as ações secundárias em um painel expansível. O roteiro de homologação passou a existir exclusivamente neste documento.

Publicar a 5.2.0 estável somente após os aceites. Se houver regressões, reservar betas adicionais.

#### Experiência do usuário

- [x] Completar variáveis de design e componentes de formulário.
- [x] Adicionar indicador global de salvamento.
- [x] Menu recolhível, favoritos, modo compacto e acesso ao topo.
- [x] Implementar atalhos respeitando campos editáveis e comandos nativos.
- [x] Abrir seções recolhidas ao selecionar resultados de busca.
- [x] Padronizar carregamento, estados vazios e erros.
- [x] Melhorar foco, contraste, teclado e acessibilidade da ajuda.
- [x] Entregar relatórios de sessão e indicadores de saúde.

#### Engenharia e manutenção

- [x] Ampliar contratos tipados e cobertura mensurável.
- [x] Testar integração entre contextos.
- [x] Automatizar testes visuais com Playwright.
- [x] Incorporar testes de acessibilidade.
- [x] Validar migrações de perfis na pipeline.
- [x] Testar atualização entre versões e manifesto universal.
- [x] Medir performance e uso prolongado de memória.
- [x] Assinar releases e documentar gestão de chaves.
- [x] Documentar arquitetura, compatibilidade e instalação.
- [x] Criar guia de diagnóstico de farm prolongado.
- [x] Manter inventário de contratos da API.

## 19. Ordem de prioridade consolidada

| Ordem | Entrega | Escopo original |
|---:|---|---|
| 1 | Persistência concorrente de preferências | 5.2.0 |
| 2 | Proteção dos perfis ativos | 5.2.0 |
| 3 | Reservas financeiras transacionais | 5.2.0 |
| 4 | Contratos de operações e comunicação | 5.2.0 |
| 5 | Base de compatibilidade entre navegadores | 5.2.0 |
| 6 | Perfis V2 e migração | 5.3.0 |
| 7 | Histórico, comparação e rollback | 5.3.0 |
| 8 | Modo de execução prolongada | 5.4.0 |
| 9 | Recuperação de suspensão | 5.4.0 |
| 10 | Padronização de UX/UI | 5.5.0 |
| 11 | Relatórios avançados | 5.5.0 |
| 12 | Automação de testes e distribuição | 5.6.0 |

## 20. Conclusão

A base permite evolução incremental. Priorizar consistência das configurações, segurança operacional e observabilidade. A primeira decisão recomendada é iniciar a onda 1, corrigindo as escritas concorrentes e a substituição de perfis antes da migração para Perfis V2. As três ondas permanecem pendentes de implementação.

<a id="fontes"></a>

## Referências técnicas da auditoria

O código do projeto e os trechos compartilhados do cliente do jogo fundamentam os achados da versão. A documentação de plataforma fundamenta a análise de viabilidade. Suporte documentado de uma API não comprova o funcionamento do Rift Auto em determinado navegador.

- [Manifesto e contextos de background no MDN](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background) · [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)
- [Ciclo de vida do service worker](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) · [Alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms) · [Tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs)
- [Power](https://developer.chrome.com/docs/extensions/reference/api/power) · [Offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen) · [Page Lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) · [Limitação de timers](https://developer.chrome.com/blog/timer-throttling-in-chrome-88)
- [Instalação local no Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) · [Firefox temporário](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) · [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/getting-started/extension-sideloading)
- [Extensões no Brave](https://support.brave.com/hc/en-us/articles/360017909112-How-can-I-add-extensions-to-Brave) · [Vivaldi](https://help.vivaldi.com/desktop/appearance-customization/extensions/) · [Safari](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension) · [Orion](https://help.kagi.com/orion/faq/faq.html) · [Dia](https://www.diabrowser.com/changelog)
- [Desempenho do Chrome](https://support.google.com/chrome/answer/12929150) · [GX Control](https://www.opera.com/gx/features/gx-control)

---

<a id="historico"></a>

## Apêndice — planejamento anterior à auditoria

O conteúdo anterior do repositório permanece abaixo, com seus estados originais. Para trabalho futuro, seguir as [ondas da seção 18](#ondas). A revisão de layout e tooltips da 5.1.0 consta no [CHANGELOG](CHANGELOG.md).

### Rift Auto — planejamento de evolução

Base da análise em 18/12/2026: versão 4.2.3. Os números abaixo indicam a sequência proposta. Marcar um item como implementado não significa que a versão já foi publicada. Atualizar este documento junto ao CHANGELOG a cada entrega.

#### Ordem de prioridade por impacto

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

#### 4.2.4 — Qualidade de vida

- [x] Buscar configurações de todas as áreas, navegar até o resultado e destacá-lo.
- [x] Aceitar K, M e B nas reservas e limites de recursos, preservando o valor inteiro exato.
- [x] Reconectar o console após recarregar o jogo, respeitando a aba selecionada.
- [x] Contar o tempo até a renovação diária informada pelo jogo, sem consultas adicionais.

#### 4.2.5 — Confiabilidade

- [x] Eleger uma aba executora, identificar abas observadoras, transferir o controle manualmente ou ao fechar a principal. Usar os duelos como referência de exclusão entre abas.
- [x] Suspender só a operação com 400 recorrente. Manter a suspensão por 401. Reconciliar inventário em 404 de item ou 409.
- [x] Respeitar Retry-After em 429, aplicar espera progressiva em falhas temporárias e pausar sem rede. Conferir o estado após timeout antes de repetir qualquer gasto.
- [x] Monitorar último ciclo, última resposta válida, último sucesso, fila, tempo de espera e comunicação. Detectar travamentos em sessões prolongadas.
- [x] Testar duas abas no mesmo personagem, troca durante consumo e recuperação após suspensão do navegador.

#### 4.2.6 — Desempenho

- [x] Medir volume por rota antes e depois. Invalidar presets quando mudarem, revalidar periodicamente e impedir consumo com proteção incerta.
- [x] Reutilizar regras e resultados confirmados de forja. Ajustar consultas de personagem e alquimia conforme atividade e recursos.
- [x] Medir chamadas evitadas, requests por minuto, média, mediana, p95, espera acumulada e erros por horário. Separar jogo e bot, aba visível e oculta.
- [x] Unificar o seletor e a atualização no cabeçalho fixo. Carregar Inventário, Duelos e Debug na entrada da seção.

#### 4.3.0 — Configuração

- [x] Perfis por personagem ou classe após confirmar identidade. Permitir salvar modelos para farm, progressão, alquimia, forja superior e economia.
- [x] Exportar e importar preferências em JSON com validação de versão, prévia das diferenças, restauração por seção e backup antes de atualizar. Exportar estatísticas separadamente.
- [x] Sinalizar conflitos por seção, incluindo ausência de equipamentos ou receitas, chance inalcançável, reserva acima do saldo e disputa por materiais.
- [x] Confirmar a aba principal antes de liberar outra transferência de controle no Debug.

#### 4.4.0 — Decisões e simulação

- [x] Ordenar automações e reservar materiais para a de maior prioridade mesmo antes de completar um lote.
- [x] Simular o inventário atual sem consumir recursos. Mostrar lotes, custos, insumos, proteções e incertezas de roleta.
- [x] Usar limites globais com exceções por equipamento para destino da forja, doadores e chance mínima.
- [x] Ordenar tentativas por custo, chance, bônus acumulado ou meta. Preservar pergaminhos, permitir proteção por custo e pausa por sequência de perdas.
- [x] Metas por raridade, ouro, gemas, alquimia, aprimoramento e honra. Registrar conclusão e parar somente a automação associada.

#### 4.5.0 — Monitoramento

- [x] Visão geral com personagem, conexão, tempo ligado, saldo, mochila, automações, próxima luta, missões, histórico e alertas. Manter o popup simples.
- [x] Histórico comparável de sessões com duração, ouro por hora, itens consumidos e criados, gemas, roletas, missões, duelos e taxa de erro.
- [x] Separar gastos confirmados, estimativas por operação e variações sem origem conhecida.
- [x] Sorte por equipamento, raridade e pergaminho. Mostrar sequências, custo por sucesso, perdas, esperado versus realizado e intervalo de confiança.
- [x] Exportar históricos, finanças, roletas, duelos, diagnóstico e sessões em CSV e JSON.

#### 4.6.0 — Inventário e alquimia

- [x] Tabela de itens com filtros, destino previsto e motivo de proteção. Reservar melhores peças, itens acima de um nível, engastados, superiores ao equipado ou estoques mínimos.
- [x] Calcular materiais faltantes, etapas intermediárias, custo, chances e efeito de pergaminhos para a raridade desejada.
- [x] Criar conforme demanda de forja, quantidade alvo, menor estoque e reserva de fragmentos.
- [x] Ajustar ações conforme ocupação da mochila. Alertar, priorizar fusões elegíveis e pausar criação. Manter favoritos, presets e limites. Sem venda automática.

#### 4.7.0 — Duelos

- [x] Registrar vitórias, derrotas e aproveitamento por adversário e classe.
- [x] Avaliar risco, honra, histórico recente, diferenças de nível e poder conforme dados disponíveis. Permitir lista de exclusão.
- [x] Estratégia adaptativa opcional, reserva de energia, pausa por perdas e previsão da próxima luta. Preservar preferência de classes e sessão contínua sem limite obrigatório.

#### 4.8.0 — Diagnóstico

- [x] Mostrar cada condição avaliada, valor atual e exigido. Inspecionar método, operação, status, duração, origem, correlação e motivo da falha.
- [x] Detectar campos ausentes, raridades desconhecidas, novos equipamentos, mudanças de roleta ou divergência de custo. Bloquear somente o consumo afetado.
- [x] Gerar relatório de suporte em JSON com versão, navegador, preferências relevantes, diagnóstico, filas, erros e logs sanitizados. Excluir credenciais e corpos brutos.

#### 5.0.0 — Arquitetura

- [x] Usar o mesmo planejador em simulação, diagnóstico e execução. Centralizar políticas de intervalo, timeout, catálogo de automações e códigos de bloqueio.
- [x] Separar page-hook (interceptação, comunicação, sincronização), workshop (presets, reciclagem, criação), request-manager (fila, transporte, consultas), inventory-tracker (reservas, validação, reconciliação), history (normalização, retenção, agregação) e installer (validação, recuperação).
- [x] Manter JSDoc, introduzir checkJs gradualmente e testar integrações com relógio simulado, concorrência e respostas anonimizadas do jogo.

#### Melhorias de interface sem versão definida

- [ ] Indicar alterações recentes, manter histórico local e permitir desfazer.
- [ ] Grupos recolhíveis, favoritos, switches e atalho para o topo.
- [ ] Notificações configuráveis do navegador.

#### Critérios de entrega

Preservar configurações e histórico ao atualizar. Executar lint, validação do manifesto, verificação de scripts e testes com Node 24. Conferir o patch sobre a versão anterior, a integridade do ZIP e a leitura pelo instalador anterior. Validar no jogo as mudanças que dependem de uma sessão real.
