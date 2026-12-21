# Compatibilidade

A distribuição usa uma pasta plana MV3. O serviço Chromium carrega os módulos por importScripts. O Firefox usa a lista de scripts de background. A política do manifesto confere os dois caminhos.

| Navegador | Instalação | Validação pendente |
|---|---|---|
| Chrome e Opera GX | Pasta descompactada e modo desenvolvedor | Autorização da pasta, retomada após suspensão e atualização assinada |
| Firefox | ZIP temporário em about:debugging e reinstalação após reinício | Persistência, acessibilidade e APIs opcionais |
| Edge, Brave e Vivaldi | Candidatos a carregar a pasta MV3 | Compatibilidade ainda não confirmada |

No painel de Debug, confira o suporte a armazenamento de sessão, Web Locks, IndexedDB e APIs de arquivos. O modo prolongado usa a permissão opcional de energia quando disponível. Sem suporte a Ed25519, verifique o pacote externamente antes de instalar manualmente.

O Playwright usa Chromium com APIs simuladas. Para validar uma plataforma, registre versão, sistema, DPI, acesso à pasta, migração de perfis, troca da aba principal e retomada após suspensão.
