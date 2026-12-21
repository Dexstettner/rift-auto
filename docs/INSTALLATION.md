# Instalação e atualização

## Instalação

Baixe o ZIP da extensão em [Releases](https://github.com/Dexstettner/rift-auto/releases). Escolha o arquivo `rift-auto-<versão>.zip`.

- **Chrome e Opera GX** — Extraia o ZIP em uma pasta fixa. Abra a página de extensões, ative o modo de desenvolvedor e carregue a pasta que contém `manifest.json`.
- **Firefox** — Abra `about:debugging#/runtime/this-firefox`, clique em **Carregar extensão temporária** e selecione o ZIP. Repita após reiniciar o navegador.

## Atualização

Pause o bot. Em **Sobre e atualizações**, clique em **Verificar agora**. Para testar pré-lançamentos, selecione **Estável e beta**.

No Chrome e Opera GX, use **Atualizar agora** e autorize a pasta instalada. No Firefox, carregue o novo ZIP manualmente. Recarregue o jogo antes de retomar.

Antes de trocar de versão, exporte as preferências e os relatórios importantes. Preserve a pasta existente e evite remover a extensão. Uma instalação com outro identificador pode ter armazenamento independente.

A beta.18 pode instalar a beta.19 pelo fluxo anterior. Essa transição confia no canal de entrega e no SHA-256 existente. A partir da beta.19, o instalador exige também a assinatura do ZIP, validada com uma chave pública da versão já instalada. Para conferir um download manual, consulte [Assinatura e recuperação](RELEASE.md).

Se a gravação falhar, mantenha o bot pausado. Feche os arquivos bloqueados e use **Recuperar instalação** na pasta original. O instalador tenta restaurar os arquivos anteriores e grava o manifesto por último na atualização. Se precisar recuperar manualmente, preserve uma cópia da pasta e use um ZIP confiável. Confira a versão, os perfis e o histórico antes de ligar o bot.

Da 5.1.0 para esta beta, use instalação manual. A permissão opcional power altera o manifesto e o instalador antigo rejeita essa mudança. Com o bot desligado e sem operações pendentes, guarde uma cópia externa da pasta, confira a assinatura e extraia a nova versão na mesma pasta. Recarregue a extensão existente. A exportação de preferências não contém o histórico de estatísticas.

A proteção adicional contra alterações concorrentes entra em vigor ao instalar **pela beta.20**. Se houver um conflito, confira os arquivos divergentes antes de repetir. Evite editar a pasta ou mudar preferências enquanto a atualização estiver em andamento.
