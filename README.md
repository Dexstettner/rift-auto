# RiftStream Watcher (Auto Bot)

Extensão de navegador (**Manifest V3**) modularizada para automações e apoio na plataforma **RiftStream** (`https://riftstream.com.br/*`), interceptando chamadas de rede da página para executar ações configuráveis pelo usuário no popup com compatibilidade entre navegadores (**Google Chrome**, **Opera GX** e **Mozilla Firefox**).

---

## Arquitetura e funcionamento

O **RiftStream Watcher** opera em dois contextos isolados que se comunicam via `window.postMessage` com controle de época (`epoch`) para evitar operações obsoletas após trocas de personagem (`/api/me/character/switch`) ou renovação de sessão em respostas `HTTP 401`:

* **Contexto `MAIN` (`page-hook.js`):** injetado no carregamento inicial (`document_start`) com os endpoints configurados via `dataset`. Intercepta `fetch` e `XMLHttpRequest`, captura o cabeçalho `Authorization` quando presente e executa chamadas autenticadas para a API.
* **Contexto isolado da extensão (`content*.js` + módulos de automação):** lê e observa alterações de preferências no armazenamento local (`browser.storage.local` / `chrome.storage.local`), gerencia o estado em memória, rastreia itens em trânsito (`inflight`) e consumidos, executa o polling em segundo plano quando a aba perde foco/visibilidade e aciona os módulos de automação.

### Principais funcionalidades

* **Fusão automática de itens (`fusion.js` + `helpers-scrolls.js`):** agrupa itens repetidos não equipados por slot (`armor`, `helmet`, `weapon`, `ring`) e raridade normalizada (com raridade *Celestial* disponível em todos os slots e *Evento* agrupada no bucket de *Épico*), respeitando o filtro independente de slots e a raridade máxima configurada e permitindo anexar **Pergaminhos de Sorte** a partir de uma raridade mínima ou por mapeamento específico/livre.
* **Fusão automática de gemas (`gems-low.js` + `gems-high.js`):**
  * **Baixo tier (`combine-all`):** verifica se há ao menos 3 gemas iguais do mesmo tipo até o tier 3, consulta o preview e executa a combinação quando houver merges disponíveis e saldo suficiente.
  * **Supremas:** combina 4 Perfeitas do mesmo tipo (`fromTier: 0`).
  * **Prismáticas:** combina 4 Supremas do mesmo tipo (`fromTier: 5`).
  * Os dois estágios têm chaves de ativação, filtros de pedras, rotação e uso de pergaminhos independentes, usando o mesmo endpoint e o inventário atualizado.
* **Upgrade automático de equipamentos (`enhance.js`):** aprimora itens equipados em rotação por slot (ou nos slots selecionados), consultando preview e sacrificando até 3 itens não equipados e não favoritados do mesmo slot dentro da raridade máxima configurada para doadores.
* **Level up automático de atributos (`stats.js`):** aplica incrementos em rotação nos atributos selecionados (`str`, `vit`, `def`, `agi`, `luk`) enquanto o saldo de gold cobrir o custo informado em `statCosts`.
* **Resgate automático de missões (`missions.js`):** identifica missões diárias e semanais concluídas e ainda não resgatadas (`done: true` e `claimed: false`) e dispara o resgate sequencial. Ao concluir e resgatar todas as diárias e semanais, desativa e persiste a opção.
* **Polling em segundo plano e modo DEBUG (`content-polling.js`, `content-state.js`, `content-storage.js`):** mantém polling periódico quando a janela/aba perde foco ou fica oculta (incluindo intervalo dedicado para missões quando ativo) e exibe logs detalhados no console quando o **Modo DEBUG** está ligado.
* **Interface escalável (`popup.html` & `popup.js`):** permite ajustar a escala visual do popup (`90%` a `130%`) e persistir todas as regras com suporte a `browser.storage.local` e fallback para `chrome.storage.local`.

---

## Navegadores suportados

A extensão utiliza **Manifest V3**, abstrai o acesso a `storage.local` e `storage.onChanged` para funcionar em ambientes WebExtension (`browser.*` e `chrome.*`) e inclui `browser_specific_settings.gecko` no `manifest.json`.

| Navegador | Modo de carregamento | Observações |
| :--- | :--- | :--- |
| **Google Chrome** | Modo do desenvolvedor (`chrome://extensions`) | Carregamento via pasta descompactada (*Load unpacked*). |
| **Opera GX** | Modo do desenvolvedor (`opera://extensions`) | Carregamento via pasta descompactada; baseado em Chromium. |
| **Mozilla Firefox** | Depuração temporária (`about:debugging`) | Requer `browser_specific_settings.gecko` configurado no `manifest.json`. |

---

## Como instalar

Certifique-se de que todos os arquivos do pacote (`manifest.json`, `popup.html`, `popup.js`, `page-hook.js`, módulos `content*.js`, módulos de automação e `icon128.png`) estejam na mesma pasta.

### 1. Google Chrome

1. Abra o Chrome e acesse `chrome://extensions/`.
2. Ative a chave **Modo do desenvolvedor** (*Developer mode*).
3. Clique em **Carregar sem compactação** (*Load unpacked*) e selecione a pasta da extensão.
4. Acesse `https://riftstream.com.br/*` e abra o popup da extensão para configurar as opções.

### 2. Opera GX

1. Abra o Opera GX e acesse `opera://extensions/`.
2. Ative o **Modo do desenvolvedor** e clique em **Carregar sem compactação** (*Load unpacked*).
3. Selecione a pasta da extensão.
4. Abra o RiftStream e ajuste as automações no popup.

### 3. Mozilla Firefox

1. Abra o Firefox e acesse `about:debugging` → **Este Firefox**.
2. Clique em **Carregar extensão temporária...** e selecione o arquivo `manifest.json`.
3. A extensão permanecerá carregada durante a sessão ativa (clique em **Recarregar** em `about:debugging` após alterar arquivos).

---

## Estrutura dos arquivos

* `manifest.json` — manifesto Manifest V3, permissões (`storage`), `host_permissions`, ordem de carregamento dos `content_scripts`, `web_accessible_resources` (`page-hook.js`) e configurações Gecko.
* `constants.js` — constantes globais, tabelas de raridades, gemas e pergaminhos, tempos de polling/TTL e endpoints da API.
* `helpers-core.js` — utilitários base de raridade, formatação de rótulos, extração de snapshots/gold e verificação de foco da aba.
* `helpers-scrolls.js` — detecção, pool, reserva/liberação e regras de elegibilidade de Pergaminhos de Sorte.
* `fusion.js` — agrupamento de equipamentos não equipados e montagem de lotes para fusão.
* `gems-low.js` — verificação de trincas de baixo tier e execução de `combine-all` de gemas.
* `gems-high.js` — fusão round-robin de gemas Supremas e Prismáticas com suporte a Pergaminho de Sorte.
* `enhance.js` — ciclo de preview e aprimoramento (*enhance*) de equipamentos equipados.
* `stats.js` — evolução automática round-robin dos atributos do personagem.
* `missions.js` — filtragem e resgate sequencial de missões concluídas.
* `content-state.js` — estado em memória, locks de concorrência, controle de `epoch`, rastreamento de itens e bridge `postAndWait`.
* `content-polling.js` — gerenciamento de polling em segundo plano para personagem e missões.
* `content-storage.js` — carga inicial e sincronização reativa de preferências via `storage.local` / `storage.onChanged`.
* `content.js` — ponto de entrada do content script, injeção de `page-hook.js` e roteamento de mensagens da página.
* `page-hook.js` — script injetado no contexto `MAIN` para interceptar `fetch`/`XMLHttpRequest`, capturar token `Authorization` e disparar chamadas autenticadas.
* `popup.html` & `popup.js` — interface de configuração e persistência das preferências do usuário.
* `icon128.png` — ícone da extensão.

### Fusão independente de gemas de tier alto

- Ative apenas **Supremas** para acumular gemas Suprema sem consumi-las na etapa Prismática.
- Ative apenas **Prismáticas** para consumir as Supremas já existentes, sem fundir Perfeitas.
- Ative ambos para executar os estágios sequencialmente, reaproveitando o snapshot atualizado de cada resposta.
- Escolha os tipos de pedra e pergaminhos separadamente. Sem seleção de pedra, todos os tipos participam daquele estágio.
- Ao atualizar, o antigo toggle e os antigos filtros são usados como valores iniciais de ambos os estágios apenas quando as novas preferências ainda não existem. Alterações novas são independentes.
- A opção global de qualquer pergaminho respeita o toggle desativado e a escolha "Não usar pergaminho" de cada estágio.

A opção de forja usa seu próprio mapa de slots, independente de aprimoramento. Nenhuma seleção significa todos os slots. Ao concluir as missões, reative a opção manualmente quando houver novas missões.
