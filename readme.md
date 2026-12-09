# RiftStream Watcher (Auto Bot)

Extensão de navegador (Manifest V3) voltada para automações e apoio na página de personagem do **RiftStream** (`https://riftstream.com.br/character*`), interceptando respostas da API para executar ações configuráveis pelo usuário no popup.

---

## O que é o projeto

O **RiftStream Watcher** funciona por meio de um *content script* (`content.js`) que injeta um *page hook* (`page-hook.js`) no contexto da página para observar requisições (como `GET /api/me/character` e `GET /api/missions`) e acionar automações conforme as opções salvas em `chrome.storage.local` via `popup.html` / `popup.js`.

### Principais funcionalidades

* **Fusão automática de itens:** agrupa itens repetidos não equipados por slot e raridade (respeitando a raridade máxima configurada), com suporte opcional a **Pergaminho de Sorte** a partir de uma raridade mínima.
* **Fusão automática de gemas:** suporta fusão de gemas de baixo tier (`combine-all`, exigindo ao menos 3 gemas iguais do mesmo tipo até tier 3) e fusão de gemas de tier superior (**Suprema** e **Prismática**) em rotação (*Round Robin*) por tipo de pedra.
* **Upgrade automático de equipamentos:** aprimora itens equipados (em rotação por slot, ou nos slots selecionados) consumindo até 3 itens não equipados e não favoritados do mesmo slot, respeitando a raridade máxima definida para itens consumidos.
* **Level up automático de stats:** aplica pontos/lotes em atributos (`STR`, `VIT`, `DEF`, `AGI`, `LUK`) em rotação quando o saldo de gold cobre o custo do atributo.
* **Resgate automático de missões:** identifica missões concluídas e ainda não resgatadas (`done: true` e `claimed: false`) a partir de consultas de missões e realiza o resgate automaticamente.
* **Suporte a segundo plano e modo DEBUG:** mantém polling em segundo plano quando a aba/janela perde o foco ou fica oculta (incluindo intervalo dedicado para missões) e oferece logs detalhados no console quando o **Modo DEBUG** está ativo.
* **Interface ajustável:** permite escalar o tamanho do popup (`90%` a `130%`).

---

## Navegadores suportados

A extensão utiliza **Manifest V3** e inclui `browser_specific_settings.gecko` no `manifest.json` para compatibilidade com o Firefox, além de funcionar em navegadores baseados em Chromium (como **Google Chrome** e **Opera GX**).

| Navegador | Modo de carregamento | Observações |
| :--- | :--- | :--- |
| **Google Chrome** | Modo do desenvolvedor (`chrome://extensions`) | Carregamento via pasta descompactada (*Load unpacked*). |
| **Opera GX** | Modo do desenvolvedor (`opera://extensions`) | Carregamento via pasta descompactada; em caso de comportamento visual/de janela atípico, vale testar com a aceleração de hardware ajustada. |
| **Mozilla Firefox** | Depuração temporária (`about:debugging`) | Requer `browser_specific_settings.gecko.id` configurado no `manifest.json`. |

---

## Como instalar

Antes de começar, certifique-se de que todos os arquivos da extensão (`manifest.json`, `popup.html`, `popup.js`, `content.js`, `page-hook.js` e `icon128.png`) estejam na mesma pasta.

### 1. Google Chrome

1. Abra o Chrome e acesse `chrome://extensions/`.
2. Ative a chave **Modo do desenvolvedor** (*Developer mode*) no canto superior direito.
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta raiz da extensão e confirme.
5. Acesse `https://riftstream.com.br/character` e clique no ícone da extensão na barra de ferramentas para configurar as opções.

### 2. Opera GX

1. Abra o Opera GX e acesse `opera://extensions/`.
2. Ative o **Modo do desenvolvedor** no canto superior direito.
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta da extensão.
5. Abra a página do personagem em `https://riftstream.com.br/character` e ajuste as chaves desejadas no popup.

### 3. Mozilla Firefox

1. Abra o Firefox e acesse `about:debugging`.
2. No menu lateral esquerdo, clique em **Este Firefox** (*This Firefox*).
3. Clique em **Carregar extensão temporária...** (*Load Temporary Add-on...*).
4. Navegue até a pasta da extensão e selecione o arquivo `manifest.json`.
5. A extensão ficará ativa enquanto a sessão do navegador estiver aberta (para recarregar após edições nos arquivos, clique em **Recarregar** em `about:debugging`).

---

## Estrutura dos arquivos

* `manifest.json` — metadados, permissões, `host_permissions`, `content_scripts`, `web_accessible_resources` e configuração Gecko para Firefox.
* `popup.html` & `popup.js` — interface de configuração e persistência das preferências no armazenamento local.
* `content.js` — coordenação das automações, controle de itens em uso/consumidos, polling em segundo plano e ponte de mensagens.
* `page-hook.js` — interceptação de `fetch` e `XMLHttpRequest` na página e execução das chamadas autenticadas para a API.
* `icon128.png` — ícone da extensão.