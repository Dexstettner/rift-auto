# Armazenamento e recuperação

| Área | Conteúdo |
|---|---|
| storage.local | Preferências, revisão riftPrefRevision, projeção riftProfiles, reservas, saldo e sessões |
| storage.session | Início da execução, autorização temporária e prazo de energia, quando suportados |
| IndexedDB rift-profile-revisions | Revisões e perfis excluídos recuperáveis |
| IndexedDB rift-auto-history | Chamadas normalizadas, chaves de reenvio e marcadores de limpeza |
| IndexedDB rift-installer | Vínculo da pasta e recuperação de instalação interrompida |

O backup V2 identifica perfis por UUID e separa vínculos de classe, opções globais e preferências gerais. A migração de perfis legados preserva a cópia anterior. O escritor publica a revisão depois de preparar o histórico. Em conflito, releia os valores antes de editar.

O histórico limita as revisões a 30 por perfil e 30 dias. Exclusões podem ser recuperadas por sete dias. A limpeza física ocorre nas gravações seguintes. A recuperação das preferências não restaura operações feitas no jogo.

Exporte as preferências e os relatórios separadamente. O JSON de preferências é legível e contém nomes e estratégias. Guarde-o em local privado. Não compartilhe perfis completos do navegador, dados de sessão ou segredos de assinatura.
