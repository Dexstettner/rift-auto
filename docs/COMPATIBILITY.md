# Compatibilidade

A distribuição usa uma pasta plana MV3. O serviço Chromium carrega os módulos por importScripts. O Firefox usa a lista de scripts de background. A política do manifesto confere os dois caminhos.

| Navegador | Instalação | Validação pendente |
|---|---|---|
| Chrome e Opera GX | Pasta descompactada e modo desenvolvedor | Autorização da pasta, retomada após suspensão e atualização assinada |
| Firefox | ZIP temporário em about:debugging e reinstalação após reinício | Persistência, acessibilidade e APIs opcionais |
| Edge, Brave e Vivaldi | Candidatos a carregar a pasta MV3 | Compatibilidade ainda não confirmada |

No painel de Debug, confira o suporte a armazenamento de sessão, Web Locks, IndexedDB e APIs de arquivos. O modo prolongado usa a permissão opcional de energia quando disponível. Sem suporte a Ed25519, verifique o pacote externamente antes de instalar manualmente.

O Playwright usa Chromium com APIs simuladas. Para validar uma plataforma, registre versão, sistema, DPI, acesso à pasta, migração de perfis, troca da aba principal e retomada após suspensão.

## Validação manual por navegador

Em perfis de teste separados, abra edge://extensions, brave://extensions ou vivaldi://extensions. Ative o modo de desenvolvedor e carregue dist/extension. Confira o serviço de background e o painel. Execute o mesmo roteiro no Chrome e Opera GX. No Firefox, use about:debugging e confira os scripts de background.

1. Registre versão, ID da extensão, perfil ativo, escala, limites e eventos recentes. Exporte um backup.
2. Desligue o bot. Teste cancelamento e autorização da pasta quando disponíveis. Confira a oferta de download manual sem escrita local ou Ed25519.
3. Atualize na mesma pasta, recarregue e compare os dados e o identificador. Verifique as permissões opcionais sem concedê-las automaticamente.
4. Reabra a página do jogo, teste troca da aba principal e retomada. Registre falhas e evidências por navegador antes de fechar cada aceite.

A [matriz visual](TESTING.md) é uma verificação complementar. Ela não valida permissões reais, suspensão nem persistência após reinício.
