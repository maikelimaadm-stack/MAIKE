# MAK IA — P4: vigência dos POPs e busca (D-PROD-627)

**Resultado:** POPs, notas e manuais ganham situação (rascunho, publicado, revogado), validade, quem aprovou e substituição. Quem lê e o chat só veem o documento publicado e dentro da validade. Com perguntas novas, a fonte certa aparece entre as 5 primeiras em 30 de 30 (antes, 7 de 30).

## Estrutura que já existia (confirmada)

- `DocumentoConhecimento` (POP, nota, manual): versão, ativo, empresa ou todas, só administrador grava, tudo auditado.
- `MemoriaAssistente`: anotações de cada pessoa, que ela mesma lista e apaga (preferências revisáveis). O chat só lê.
- Ajuda contextual: `conhecimentoProduto` + `contextoDaTela`, filtrados pelos direitos de cada pessoa.
- Descoberta do sistema: tela nova publicada é documentada, mas não vira executável (`descobertaSistema.test.mjs`, "publicar num catálogo fictício documenta, mas não torna executável"). Esse aceite do P4 já está coberto e segue verde.
- Memória derivada de documento: não existe. O chat busca de novo a cada pergunta; não há resumo de POP guardado para limpar.

## O que entrou

- Migração `20261231100000_mak_pops_vigencia` (EXPAND: 7 colunas anuláveis, sem DEFAULT e sem CHECK; situação nula vale como "publicado" e validade nula como "sem limite", então as linhas atuais seguem iguais a hoje). **Não aplicada em produção.** Registrada no manifesto de deploy com checksum pinado; o preflight passa a exigir a coluna `situacao`, o que trava o deploy se o merge vier antes da migração.
- Serviço: filtro de vigência na lista, na busca e na leitura por id para quem não é administrador; o chat sempre usa o filtro, mesmo para administrador. O administrador vê tudo na gestão.
- Publicar grava `aprovado_por` e `aprovado_em`. Publicar um documento com `substitui_id` revoga o antigo na mesma transação (auditado como `conhecimento.revogar`). Substituto de outro tenant é recusado.
- Busca: quando nenhuma página tem TODAS as palavras, tenta QUALQUER palavra, ordenada por relevância (título pesa mais). Só léxico, sem IA. `MAK_IA_BUSCA_LEXICA=e` volta ao comportamento anterior.

## Teste de busca (perguntas inéditas)

Base sintética de 10 documentos e 30 perguntas em linguagem natural (`backend/tests/fixtures/mak-ia-pops-busca.json`), com um documento revogado que repete as mesmas palavras.

| Busca | Fonte certa em 1º | Fonte certa entre as 5 primeiras | Revogado apareceu |
|---|---|---|---|
| Todas as palavras (antes) | 7/30 | 7/30 | 0 |
| Qualquer palavra (agora) | 28/30 | 30/30 | 0 |

As perguntas foram escritas junto com a base, não por um autor independente. A troca de empresa e outro tenant foram testados à parte: nada vaza.

## Não avaliado

- Busca híbrida (texto + significado): precisa de chamadas pagas de embeddings ou de uma extensão nova no banco. Fica como proposta medida contra a linha de base acima, com GO.
- Telas de gestão para editar situação e validade: hoje só pela API. A tela é trabalho visual, numa PR própria.
- Ingestão de PDF e OCR: fora deste passo.

## Ordem para ir à produção

O código lê as colunas novas, então **a migração precisa ser aplicada antes do merge**. Sem ela, a lista de documentos quebra em produção.

Reversão: `MAK_IA_BUSCA_LEXICA=e` desfaz a busca nova; reverter o commit volta o filtro; a migração tem o comando de reversão no próprio arquivo.
