/**
 * D-PROD-389 (fatia 2) — cópia dos responsáveis antigos das tarefas para a tabela nova `TarefaResponsavel`.
 *
 * Para cada tarefa com `responsavel_id` preenchido e SEM nenhuma linha em `TarefaResponsavel`, cria uma linha com o
 * mesmo usuário (nome do cadastro do usuário; sem cadastro, o `responsavel` gravado na tarefa). Idempotente: rodar de
 * novo não cria nada (a tarefa já tem linha; e a unique (cliente_id, tarefa_id, usuario_id) segura a corrida).
 * Não mexe em `LancamentoTarefa` (as colunas antigas continuam iguais até a CONTRACT da fatia 2b).
 *
 * Só funções puras sobre um `prisma` recebido — testáveis com qualquer banco.
 */

/** Tarefas por lote (cada lote numa transação própria). */
export const TAMANHO_DO_LOTE = 500;

/**
 * O que seria copiado (nada é gravado).
 * @param {any} prisma
 * @returns {Promise<{ tarefas_com_responsavel: number, ja_com_linha: number, a_copiar: number, sem_usuario_no_cadastro: number,
 *   itens: Array<{ cliente_id: string, tarefa_id: string, usuario_id: string, usuario_nome: string|null, no_cadastro: boolean }> }>}
 */
export const planejarResponsaveis = async (prisma) => {
  const tarefas = await prisma.lancamentoTarefa.findMany({
    where: { responsavel_id: { not: null } },
    select: { id: true, cliente_id: true, responsavel_id: true, responsavel: true, _count: { select: { responsaveis: true } } },
    orderBy: [{ cliente_id: 'asc' }, { id: 'asc' }],
  });
  const comId = tarefas.filter((t) => typeof t.responsavel_id === 'string' && t.responsavel_id.trim() !== '');
  const semLinha = comId.filter((t) => t._count.responsaveis === 0);

  // Nome do cadastro do usuário, por tenant (nunca cruza clientes).
  /** @type {Map<string, { nome: string|null }>} */
  const usuarios = new Map();
  const porCliente = new Map();
  for (const t of semLinha) {
    if (!porCliente.has(t.cliente_id)) porCliente.set(t.cliente_id, new Set());
    porCliente.get(t.cliente_id).add(t.responsavel_id.trim());
  }
  for (const [clienteId, ids] of porCliente) {
    const lista = await prisma.usuario.findMany({ where: { cliente_id: clienteId, id: { in: [...ids] } }, select: { id: true, nome: true, login: true } });
    for (const u of lista) usuarios.set(`${clienteId}:${u.id}`, { nome: String(u.nome || u.login || '').trim().slice(0, 255) || null });
  }

  const itens = semLinha.map((t) => {
    const usuarioId = t.responsavel_id.trim();
    const cadastro = usuarios.get(`${t.cliente_id}:${usuarioId}`);
    const nomeDaTarefa = typeof t.responsavel === 'string' && t.responsavel.trim() ? t.responsavel.trim().slice(0, 255) : null;
    return { cliente_id: t.cliente_id, tarefa_id: t.id, usuario_id: usuarioId, usuario_nome: cadastro?.nome ?? nomeDaTarefa, no_cadastro: Boolean(cadastro) };
  });
  return {
    tarefas_com_responsavel: comId.length,
    ja_com_linha: comId.length - semLinha.length,
    a_copiar: itens.length,
    sem_usuario_no_cadastro: itens.filter((i) => !i.no_cadastro).length,
    itens,
  };
};

/**
 * Grava as linhas planejadas, em lotes. Cada lote confere de novo, sob trava da tarefa, que ela ainda não tem linha.
 * @param {any} prisma @param {Awaited<ReturnType<typeof planejarResponsaveis>>['itens']} itens
 * @returns {Promise<{ copiadas: number, puladas: number }>}
 */
export const aplicarResponsaveis = async (prisma, itens) => {
  let copiadas = 0;
  let puladas = 0;
  for (let i = 0; i < itens.length; i += TAMANHO_DO_LOTE) {
    const lote = itens.slice(i, i + TAMANHO_DO_LOTE);
    const r = await prisma.$transaction(async (tx) => {
      let c = 0;
      let p = 0;
      for (const item of lote) {
        await tx.$queryRaw`SELECT id FROM "LancamentoTarefa" WHERE cliente_id = ${item.cliente_id} AND id = ${item.tarefa_id} FOR UPDATE`;
        const ja = await tx.tarefaResponsavel.count({ where: { cliente_id: item.cliente_id, tarefa_id: item.tarefa_id } });
        if (ja > 0) {
          p += 1;
          continue;
        }
        const { count } = await tx.tarefaResponsavel.createMany({
          data: [{ cliente_id: item.cliente_id, tarefa_id: item.tarefa_id, usuario_id: item.usuario_id, usuario_nome: item.usuario_nome }],
          skipDuplicates: true,
        });
        if (count > 0) c += 1;
        else p += 1;
      }
      return { c, p };
    });
    copiadas += r.c;
    puladas += r.p;
  }
  return { copiadas, puladas };
};

/**
 * A migration da fatia 2 já está no banco? (a tabela nova existe)
 * @param {any} prisma
 */
export const tabelaNovaExiste = async (prisma) => {
  const [{ existe }] = await prisma.$queryRaw`SELECT to_regclass('public."TarefaResponsavel"') IS NOT NULL AS existe`;
  return Boolean(existe);
};
