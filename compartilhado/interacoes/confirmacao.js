/**
 * Interações — propor, confirmar, corrigir e cancelar, igual em todo canal (D-PROD-753).
 *
 * Só a versão atual, da mesma pessoa, na mesma empresa e no mesmo canal, dentro do prazo, executa; e uma vez só. Corrigir
 * derruba a versão anterior: o botão dela continua na conversa e não faz mais nada. Quem guarda a proposta troca o estado
 * de uma vez (compara e grava); aqui está só a regra.
 */
export const ACOES = Object.freeze(['confirmar', 'corrigir', 'cancelar']);
const CODIGO = /^mak:(confirmar|corrigir|cancelar):([A-Za-z0-9_-]{8,64}):(\d{1,6})$/;

/** @typedef {{ id: string, versao: number, estado: 'aberta'|'corrigindo'|'executando'|'feita'|'incerta'|'cancelada'|'substituida', pessoa: string, empresa: string, canal: string, operacao: string, corpo: any, linhas: readonly string[], expira_em: string }} Proposta */

/** O código que vai no botão. Não leva dado nenhum, só qual proposta e qual versão. @param {string} acao @param {Pick<Proposta, 'id'|'versao'>} p */
export const codigoDoBotao = (acao, p) => `mak:${acao}:${p.id}:${p.versao}`;
/** @param {unknown} codigo @returns {{ acao: string, id: string, versao: number }|null} */
export const lerCodigoDoBotao = (codigo) => { const m = typeof codigo === 'string' ? CODIGO.exec(codigo) : null; return m ? { acao: m[1], id: m[2], versao: Number(m[3]) } : null; };

/**
 * O que um toque faz. `efeito: 'executar'` só sai uma vez, porque o estado já muda para `executando`.
 * @param {Proposta|null} p @param {{ acao: string, versao: number, pessoa: string, empresa: string, canal: string, agora: string }} t
 * @returns {{ efeito: 'executar'|'corrigir'|'cancelar'|'nenhum', codigo: string, estado?: Proposta['estado'] }}
 */
export const decidir = (p, t) => {
  // Proposta de outra pessoa responde igual à que não existe: não conta a ninguém que ela existe.
  if (!p || p.pessoa !== t.pessoa || p.canal !== t.canal) return { efeito: 'nenhum', codigo: 'proposta_nao_encontrada' };
  if (p.empresa !== t.empresa) return { efeito: 'nenhum', codigo: 'proposta_de_outra_empresa' };
  if (p.versao !== t.versao || p.estado === 'substituida') return { efeito: 'nenhum', codigo: 'proposta_antiga' };
  if (p.estado === 'feita' || p.estado === 'executando') return { efeito: 'nenhum', codigo: 'ja_confirmada' };
  if (p.estado === 'incerta') return { efeito: 'nenhum', codigo: 'resultado_incerto' };
  if (p.estado === 'cancelada') return { efeito: 'nenhum', codigo: 'ja_cancelada' };
  if (t.acao === 'cancelar') return { efeito: 'cancelar', codigo: 'cancelada', estado: 'cancelada' };
  if (Date.parse(t.agora) >= Date.parse(p.expira_em)) return { efeito: 'nenhum', codigo: 'proposta_vencida' };
  if (t.acao === 'corrigir') return { efeito: 'corrigir', codigo: 'diga_a_correcao', estado: 'corrigindo' };
  if (p.estado === 'corrigindo') return { efeito: 'nenhum', codigo: 'proposta_antiga' };
  return t.acao === 'confirmar' ? { efeito: 'executar', codigo: 'executando', estado: 'executando' } : { efeito: 'nenhum', codigo: 'proposta_nao_encontrada' };
};
