# Contratos da API do jogo

O inventário cobre os comandos da extensão. A origem é fixada em `src/shared/routes.js`. Cada comando recebe o prefixo `RIFTSTREAM_`. As mensagens usam identificador de requisição, época e, quando aplicável, revisão e prazo. A validação final de parâmetros fica em `resolve`. Os campos listados representam a lista permitida, inclusive opcionais.

| Comando | Método | Caminho | Efeito | Campos do corpo |
|---|---|---|---|---|
| REFRESH | GET | /api/me/character | Leitura | — |
| POLL_CHARACTER | GET | /api/me/character | Leitura | — |
| POLL_MISSIONS | GET | /api/missions | Leitura | — |
| DUELS | GET | /api/duels | Leitura | — |
| DUEL_PREVIEW | GET | /api/duels/preview/{id} | Leitura | — |
| DUEL_FIGHT | POST | /api/duels/fight | Escrita | opponentId |
| PRESETS | GET | /api/me/presets | Leitura | — |
| COMPARE | GET | /api/me/items/{id}/compare | Leitura | — |
| ALCHEMY | GET | /api/me/alchemy | Leitura | — |
| RECYCLE_EXECUTE | POST | /api/me/alchemy/destroy | Escrita | itemIds |
| LEVEL_EXECUTE | POST | /api/me/alchemy/upgrade | Escrita | — |
| CRAFT_EXECUTE | POST | /api/me/alchemy/craft | Escrita | slot, rarity, qty |
| MOVE_EXECUTE | POST | /api/me/items/move-selected | Escrita | itemIds, chest |
| ORGANIZE_EXECUTE | POST | /api/me/items/organize | Escrita | by |
| WIKI | GET | /api/wiki | Leitura | — |
| STREAKS | GET | /api/me/items/fuse-streaks | Leitura | — |
| LOW_EXECUTE | POST | /api/me/gems/combine | Escrita | type, tier |
| MISSIONS_FETCH | GET | /api/missions | Leitura | — |
| TRIGGER_FUSE | POST | /api/me/items/fuse | Escrita | itemIds, scrollItemId |
| TRIGGER_STAT_UPGRADE | POST | /api/me/character/stats/{atributo} | Escrita | amount |
| GEM_COMBINE_ALL_PREVIEW | GET | /api/me/gems/combine-all | Leitura | — |
| GEM_COMBINE_ALL_EXECUTE | POST | /api/me/gems/combine-all | Escrita | includeSupreme sempre false |
| GEM_SUPREME_EXECUTE | POST | /api/me/gems/supreme | Escrita | type, fromTier, scrollItemId |
| ENHANCE_PREVIEW | POST | /api/me/items/enhance/preview | Leitura | targetId, donorIds |
| ENHANCE_EXECUTE | POST | /api/me/items/enhance | Escrita | targetId, donorIds |
| MISSIONS_CLAIM | POST | /api/missions/claim | Escrita | period, slot |

A prévia de aprimoramento usa POST sem consumir itens. A classe de operação determina se há reserva e reconciliação. Os resultados de forja com roleta são classificados como HIGH_FORGE. PRISMATIC distingue a fusão prismática no histórico. A troca de personagem e a retirada de gemas são observadas na página. A extensão não inicia a retirada.

Uma leitura do personagem precisa conter inventário válido para atualizar o estado. As missões usam os grupos diários e semanais e o horário de renovação. Não presuma que uma resposta HTTP bem-sucedida garante vitória na roleta. Em resposta ambígua, confira o estado antes de outra escrita. Nunca registre tokens, corpos completos ou identificadores pessoais em exemplos.
