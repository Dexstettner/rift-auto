# Publicação e confiança nas atualizações

## Primeira publicação assinada

Use uma máquina confiável com Node 24 e GitHub CLI autenticado. Confira o repositório remoto e a permissão de gerenciar secrets. Execute no CMD na raiz do projeto apenas uma vez.

```cmd
node scripts/signing.cjs init "%USERPROFILE%\rift-auto-release.pem"
gh secret set RIFT_RELEASE_KEY --repo Dexstettner/rift-auto < "%USERPROFILE%\rift-auto-release.pem"
git add release-keys.json
```

O primeiro comando grava um PEM privado PKCS8 sem senha fora do projeto e adiciona a chave pública Ed25519 a `release-keys.json`. O arquivo privado não pode existir previamente. Restrinja o acesso local, mantenha uma cópia de segurança criptografada e nunca inclua o PEM em commits, logs ou conversas. Se o envio do segredo falhar, repita apenas o segundo comando e confira o resultado antes de continuar.

O repositório distribui somente as chaves públicas. A lista inicial vazia permite testes locais, mas bloqueia a publicação e a instalação assistida. Depois de configurar a chave, refaça o build e confirme o JSON público no mesmo commit da versão. Proteja as tags de publicação e revise os workflows e scripts antes de enviar a tag. O acesso ao secret deve ficar restrito à etapa de assinatura.

## Publicar

1. Sincronize a versão em package.json, package-lock.json, manifest.json e CHANGELOG.md.
2. Execute as [validações](TESTING.md) e confira o GitHub Actions antes da tag.
3. Envie uma tag com prefixo v. O workflow monta o ZIP, calcula SHA-256 e assina os bytes finais. O segredo precisa corresponder a uma chave pública do projeto. Uma tag com sufixo beta gera uma pré-release.
4. Confira os anexos ZIP, ZIP.sha256 e ZIP.sig. O SIG é uma assinatura binária Ed25519 de 64 bytes. O instalador verifica tamanho, hash e assinatura antes de descompactar e validar o manifesto.

## Verificação manual

Usando um checkout confiável que já contenha a chave pública, coloque o ZIP e o arquivo com sufixo adicional .sig no mesmo diretório. Ajuste a versão conforme necessário.

```cmd
node scripts/signing.cjs verify "%USERPROFILE%\Downloads\rift-auto-5.2.0-beta.19.zip"
```

O comando valida a assinatura dos bytes. Confira também a versão pretendida. A confiança inicial depende da procedência do checkout. A beta.18 não verifica assinaturas. Seu primeiro upgrade mantém o fluxo de hash anterior. Uma instalação da beta.19 passa a exigir a assinatura nas próximas atualizações assistidas.

## Rotação e incidentes

1. Execute init com outro caminho privado. Preserve a chave pública anterior na lista e mantenha o segredo antigo no GitHub.
2. Publique uma versão de transição com as duas chaves públicas, assinada pela chave antiga.
3. Após distribuir essa versão, troque o secret pelo novo PEM. Verifique a atualização em uma instalação da versão de transição. Quem não instalou a transição precisará instalar uma versão confiável manualmente.
4. Remova a chave pública antiga quando encerrar a transição. Preserve cópias privadas apenas conforme sua política de segurança.

Em caso de vazamento, interrompa a publicação e revogue o secret. Não use a chave comprometida para estabelecer confiança em uma nova chave. Distribua uma versão limpa por canal independente e verificado. A remoção de uma chave no repositório não altera as instalações anteriores. Se faltar a chave privada e não houver cópia recuperável, faça nova distribuição manual. Para recuperar uma instalação interrompida, consulte [Instalação](INSTALLATION.md).

## Ensaio antes da publicação

Após assinar, a pipeline executa `node scripts/upgrade.cjs --signed` sem expor a chave privada a essa etapa. Ela usa os três anexos locais e as chaves públicas das tags v5.2.0-beta.19 e v5.2.0-beta.21. Em caso de falha, a publicação para. Confira a tag, o ZIP e a assinatura antes de tentar novamente. Na rotação, atualize as versões de origem em scripts/upgrade.cjs para a tag de transição antes de assinar com a nova chave. Mantenha a tag v5.1.0 para o teste do caminho manual.
