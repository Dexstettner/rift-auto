# Arquitetura

## Desenvolvimento

Use Node.js 24. Execute `npm ci --ignore-scripts` e `npm run build`. Carregue **dist/extension** no navegador. Após editar o código, repita o build e recarregue a extensão e o jogo.

| Pasta | Conteúdo |
| --- | --- |
| `src/automation` | Regras e ações do bot |
| `src/content` | Integração com o jogo, sessão e inventário |
| `src/background` | Processamento em segundo plano |
| `src/shared` | Rotas, histórico, armazenamento e utilitários |
| `src/ui` | Popup, configurações e estatísticas |
| `src/updates` | Verificação e instalação de versões |
| `src/assets` e `src/vendor` | Imagens e bibliotecas externas |
| `scripts` e `tests` | Build, validação, publicação e testes |

O build usa esbuild para agrupar os módulos internos de cada pasta `modules/` nas entradas que os importam. O navegador recebe scripts clássicos em uma única pasta, compatível com o atualizador. Use nomes únicos e referencie os arquivos pelo nome final no manifesto e no HTML. A pasta `dist/extension` é recriada a cada build.

O arquivo `src/shared/modules/policy.js` reúne o catálogo, os intervalos em milissegundos e os códigos de bloqueio. O comando `npm run check` valida a sintaxe e aplica `checkJs` aos módulos listados em `tsconfig.check.json`.

## Fluxo de uma operação

1. O painel lê a revisão das preferências. O escritor do background serializa mudanças e recusa revisões antigas.
2. A aba executora confirma classe e sessão. O planejador seleciona a ação, verifica proteções e solicita autorização quando necessária.
3. O conteúdo isolado enfileira o comando. O hook no mundo MAIN valida os campos e monta a rota. A credencial capturada fica no contexto da página.
4. A resposta correlacionada atualiza o inventário e a reserva. Em caso de resultado incerto, confira a reconciliação antes de repetir uma ação.
5. O background persiste métricas locais. As páginas de relatório consultam o histórico e o saldo observado.

A página não é uma origem confiável para decisões privilegiadas. Mantenha validação de remetente, canal, revisão, época e prazo. Para alterar rotas, consulte [contratos](API-CONTRACTS.md).
