<p align="center">
  <img src="./repository-assets/banner.gif" alt="Auto Rift" width="100%">
</p>

# Rift Auto

Extensão para automatizar forja, aprimoramento, gemas, atributos, missões e alquimia no RiftStream.

**[Pendências para a versão estável](ACEITE.md)** · Na beta, abra **Debug e diagnóstico → Aceite da versão** ou execute `npm run aceite`.

## Primeiros passos

1. Baixe o ZIP em [Releases](https://github.com/Dexstettner/rift-auto/releases) e siga o [guia de instalação](docs/INSTALLATION.md).
2. Abra o jogo, entre na conta e confira a aba executora em **Debug**.
3. Revise os limites de ouro, raridade e consumo. Exporte uma cópia das preferências antes de testar uma beta.
4. Ative o bot no popup ou no cabeçalho. Consulte **Visão geral** para acompanhar a sessão.

## Documentação

- [Uso, perfis, estratégias e atalhos](docs/USAGE.md) · [Diagnóstico de farm](docs/TROUBLESHOOTING.md)
- [Compatibilidade](docs/COMPATIBILITY.md) · [Armazenamento e backups](docs/STORAGE.md)
- [Arquitetura](docs/ARCHITECTURE.md) · [Contratos da API](docs/API-CONTRACTS.md)
- [Testes](docs/TESTING.md) · [Publicação, assinatura e recuperação](docs/RELEASE.md)
- [Histórico](CHANGELOG.md) · [Roadmap](ROADMAP.md)

## Desenvolvimento

Use Node.js 24. Execute `npm ci --ignore-scripts` e `npm run build`. Carregue a pasta `dist/extension`. O build de desenvolvimento sem chaves públicas bloqueia a instalação assistida de atualizações. Para publicar a primeira versão assinada, configure as chaves conforme o guia de publicação.
