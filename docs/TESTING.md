# Testes

Antes de publicar, rode `npm run lint`, `npm run validate:manifest`, `npm run check` e `npm run test:coverage`.

### Testes visuais

Com Node 24 e as dependências instaladas, execute no CMD:

```cmd
npx playwright install --only-shell chromium && npm run test:visual
```

O Playwright abre os arquivos compilados no Chromium com APIs da extensão simuladas e bloqueia tráfego HTTP. Use a variável opcional `RIFT_CHROMIUM_PATH` para apontar para um executável Chromium local compatível. Os testes funcionais continuam independentes da instalação do navegador.

A matriz cobre 14 seções em dez configurações e o popup. Verifica escalas internas de 90%, 100%, 110%, 125% e 130%, janelas estreitas e duas simulações de DPI. A tolerância de alinhamento é de um pixel CSS. Em 110%, compara a imagem da marca e do estado de salvamento entre abas na mesma execução. Também verifica a restauração da escala após falha de gravação.

Consulte `dist/visual/resultados.json` e os PNGs. Os workflows de CI e publicação retêm essas evidências por sete dias. O teste não substitui comparação visual com versões anteriores, DPI nativo do Windows ou validação com a extensão instalada.

### Integração entre contextos

Use `npm run test:integration` para compilar e executar apenas os testes de comunicação. Os comandos `npm test` e `npm run test:coverage` também os executam.

A suíte carrega os scripts distribuídos em contextos Node separados. Dois painéis compartilham armazenamento com o background e a aba simulada. A página recebe cópias das mensagens do conteúdo. Os testes usam IndexedDB em memória e respostas HTTP locais, sem login ou chamadas ao jogo. A simulação cobre callbacks do Chrome na leitura de preferências e Promises. O ciclo de vida do navegador e a interface ainda exigem validação em navegador real.

### Cobertura dos contratos

Use a versão atual do Node 24 com suporte a `--test-coverage-include-all`. O comando `npm run test:coverage` compila a extensão e roda a suíte completa. A cobertura é agregada apenas para os arquivos explícitos de `include` em `tsconfig.check.json`, inclusive fontes nunca carregadas. O mínimo é 95% para linhas e funções e 85% para ramificações. A pipeline falha ao ficar abaixo de qualquer limite.

Ao incluir um módulo, verifique seus tipos com `npm run check:types` e teste a fonte diretamente. Testes executados sobre o pacote em `dist` continuam na suíte, mas o Node pode atribuir a execução apenas ao pacote. Para rodar a suíte sem instrumentação, use `npm test`.

### Testes no Windows

Na raiz do projeto, use o CMD com Node.js 24.

```cmd
npm ci --ignore-scripts && npm test
```

O build, os testes do instalador e a geração da release usam as dependências do projeto. A criação e a conferência dos arquivos ZIP dispensam instalar zip.exe ou unzip.exe. Em **Debug**, confira as APIs disponíveis antes de testar a instalação assistida.

### Acessibilidade e migrações

Execute `npm run test:a11y` com o Chromium do Playwright instalado. O axe-core verifica as 14 seções com detalhes expandidos em 1440 e 360 px, escala interna de 110%, e o popup. Violações interrompem a pipeline. Os itens `incomplete` em `dist/visual/acessibilidade.json` exigem inspeção humana. Use também teclado e leitor de tela com dados reais e estados de erro.

Execute `npm run test:profiles` para isolar perfis e integração entre contextos. Esses mesmos arquivos entram em `test:coverage` no Linux e no Windows. A suíte cobre migração de documentos sintéticos, falha de escrita, edição concorrente, restauração e sessão temporária. Verifique separadamente a atualização de uma instalação real.

A assinatura usa chaves descartáveis nos testes. Nunca disponibilize o segredo de publicação a jobs de pull requests.

## Atualização e navegadores locais

No CMD, rode com Node 24 em uma cópia que tenha as três tags de origem.

```cmd
git fetch origin tag v5.1.0 tag v5.2.0-beta.19 tag v5.2.0-beta.21
npm run test:upgrade
npm run test:browsers
```

O primeiro ensaio recompila o código das tags com o empacotador atual e uma chave descartável nas cópias de teste da beta.19 e beta.21. Simula a API de releases, a pasta instalada e IndexedDB. Confere os backups V1 e V2, eventos sem duplicação, rejeição de assinatura adulterada, restauração após bloqueio do manifesto e instalação completa. A 5.1.0 deve exigir instalação manual.

A matriz verifica geometria em perfis temporários com APIs simuladas. Procura instalações comuns no Windows e aceita caminhos completos pelas variáveis RIFT_CHROME_PATH, RIFT_EDGE_PATH, RIFT_BRAVE_PATH, RIFT_VIVALDI_PATH, RIFT_OPERA_PATH e RIFT_CHROMIUM_PATH. Consulte dist/visual/matriz.json e os resultados por navegador. Falha se nenhum executável for encontrado ou se algum ensaio executado falhar. Confirme o carregamento real conforme [Compatibilidade](COMPATIBILITY.md).

## Estabilidade e memória

Com Node 24 e Chromium do Playwright instalado, execute `npm run test:soak` e `npm run test:memory`. A CI guarda os relatórios com as evidências visuais.

- `dist/soak.json` registra 48 horas de relógio simulado para cada modo, horários de coleta a cada seis horas, memória do processo Node em bytes, chamadas simuladas, limites do histórico e temporizadores. O agendador compilado roda sem acesso ao jogo. O ensaio interrompe as consultas por um minuto a cada seis horas. Os tempos de execução e a memória do Node são dados de diagnóstico.
- `dist/visual/memory.json` registra o painel local em Chromium com APIs simuladas a 110%. O teste navega pelas 14 seções 20 vezes e mede após coleta de lixo a cada cinco voltas. Entre a primeira e a última medição, aumentos acima de 20 listeners, 250 nós ou 4 MiB de heap falham no teste. São limites iniciais de regressão. Investigue também tendências crescentes abaixo desses limites.
- Na beta.21, o ensaio inicial no Chromium 158 manteve 6.858 nós e 1.753 listeners nas quatro medições. O heap passou de 3.291.340 para 3.469.264 bytes. Nos três modos o agendador terminou sem temporizadores e o maior histórico medido foi de 40.896 bytes.

O [ensaio real de 24 horas](TROUBLESHOOTING.md) continua necessário para medir o jogo, o processo da extensão, o sistema operacional e o descarte real de abas.

## 5.3 · Verificação da beta consolidada

1. Atualize a partir da 5.2.0. Compare preferências, perfis e histórico. Confira os novos switches desligados e o POST de combinação com includeSupreme falso.
2. Em conta de teste, configure um lote pequeno com reserva, simule e compare quantidade criada, fragmentos e vagas. Verifique se uma resposta parcial encerra a sequência.
3. Transfira uma peça livre para um baú protegido. Confirme o destino após a leitura e a exclusão dos materiais de forja, aprimoramento e reciclagem.
4. Compare a prévia e os limites de honra perto de uma mudança de patente. Verifique a espera por energia, a missão e o filtro de classe.
5. Com duas abas, avalie congelamento, transferência e retorno. Com uma aba, verifique recarga, confirmação e limites. Repita com a aba selecionada, uma operação pendente e conexão ausente. Use respostas simuladas para 429.
6. Em Chrome, Opera GX e Firefox, registre no início e após 2, 6 e 24 horas o foco, modo de energia, aceleração gráfica, memória, falhas, trocas de executora e recargas confirmadas. Confira se nenhuma escrita foi repetida após a recuperação.
