# Engenharia — nome no histórico e baixa presa (D-PROD-700)

**Missão:** duas correções da auditoria do programa de engenharia, antecipadas numa PR só. Só servidor: sem migração, sem tela e sem alterar dado existente.

## 1. Nome que ficava no histórico ao excluir a conta

- **Antes:** a exclusão trocava o nome no cadastro, no lançamento da atividade e em parte da tarefa. Ficavam cópias em máquinas do serviço, serviço concluído, diário, manutenção e plano, leitura de cocho, medição de pasto, movimento do estoque, tarefa sem id, cancelamento no mapa, auditoria e recibos das operações.
- **Agora:** todas viram "Usuário removido", na mesma transação. O id de quem fez decide; sem id, vale o texto igual ao nome ou login (de hoje e antigos), numa lista fechada de chaves.
- **Não muda:** linhas, ator (id), ação, data, quantidades e valores. O nome do plano de manutenção, o funcionário e a conta de mesmo nome que continua ativa não são tocados.
- **Volume:** lotes de 500 linhas por tabela, com filtro no banco; excluir a organização faz uma passada só para todas as contas. A transação passa a ter o prazo longo (30 s).

## 2. Baixa presa ao excluir a atividade com diário de máquina

- **Antes:** a atividade saía e o registro do diário ficava sem dono: o estoque continuava baixado e o registro não podia mais ser excluído. No planejamento, sem produto, a ligação com a máquina barrava a exclusão com um erro sem explicação.
- **Agora:** com registro em vigor, a exclusão é recusada e a frase diz para excluir primeiro o que está no diário. Sem registro, as máquinas saem do serviço junto e a atividade sai de forma lógica.
- **Concluída com diário:** não pode ser excluída, porque o diário de serviço concluído é fechado.
- **Ao mesmo tempo:** lançar no diário e excluir a atividade não deixam baixa numa atividade excluída (testado).

## Limites conhecidos

- Contas excluídas antes desta entrega não foram revistas.
- Texto livre (observação, comentário) não é varrido.

## Arquivos

- Novos: `backend/src/modules/conta/copiasDoNome.js`, `backend/src/modules/processosArea/servicoAoExcluir.js`, `backend/tests/excluirContaCopiasDoNome.test.mjs`.
- Alterados: `contaRepository.js`, `contaService.js`, `apontamentoAvulsoService.js`, `apontamentoAtividadeService.js`, `backend/tests/diarioMaquina.test.mjs`.
