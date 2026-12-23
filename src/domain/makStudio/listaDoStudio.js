/**
 * MAK Studio — a lista de quem cria. O módulo e o aplicativo feito só com ele são uma linha só: para a pessoa, é a mesma
 * coisa vista de dois lados.
 *
 * @typedef {{ id: string, tipo: string, alvo?: string, nome: string, situacao: string, versao_teste: number|null, versao_real: number|null,
 *   modulos: string[], sem_internet: boolean, registros: number, alterado_em: string|null, categoria?: string|null }} DefinicaoDaLista
 * @typedef {'rascunho'|'teste'|'publicado'|'desativado'|'arquivado'} SituacaoDaLinha
 * @typedef {{ id: string, modulo_id: string|null, aplicativo_id: string|null, nome: string, alvo?: string, tipo: 'modulo'|'aplicativo'|'modulo_e_aplicativo'|'extensao',
 *   situacao: SituacaoDaLinha, versao: number|null, sem_internet: boolean, registros: number, alterado_em: string|null, categoria?: string|null }} LinhaDoStudio
 */
import { cadastroDoStudio } from './cadastrosDoStudio.js';

/** Como a pessoa lê a situação: o ambiente em que a definição está. @param {Pick<DefinicaoDaLista, 'situacao'|'versao_teste'|'versao_real'>} d @returns {SituacaoDaLinha} */
export const situacaoDaDefinicao = (d) => {
  if (d.situacao === 'arquivado' || d.situacao === 'desativado') return d.situacao;
  return d.versao_real != null ? 'publicado' : d.versao_teste != null ? 'teste' : 'rascunho';
};

/** Automações e relatórios são definições também, mas têm a lista deles. @param {readonly DefinicaoDaLista[]} todas @returns {LinhaDoStudio[]} */
export const linhasDoStudio = (todas) => {
  const definicoes = todas.filter((d) => ['modulo', 'aplicativo', 'extensao'].includes(d.tipo));
  /** Aplicativo de um módulo só, por módulo; com dois aplicativos do mesmo módulo, só o primeiro junta. @type {Map<string, DefinicaoDaLista>} */
  const doModulo = new Map();
  for (const d of definicoes) if (d.tipo === 'aplicativo' && d.modulos.length === 1 && !doModulo.has(d.modulos[0])) doModulo.set(d.modulos[0], d);
  const modulos = definicoes.filter((d) => d.tipo === 'modulo');
  const juntos = new Set(modulos.map((d) => doModulo.get(d.id)?.id));
  return definicoes.filter((d) => !juntos.has(d.id)).map((d) => {
    const app = d.tipo === 'modulo' ? doModulo.get(d.id) : undefined;
    const cadastro = d.tipo === 'extensao' ? { alvo: d.alvo, nome: cadastroDoStudio(d.alvo)?.nome ?? d.nome, tipo: /** @type {const} */ ('extensao') } : null;
    return {
      id: d.id, modulo_id: d.tipo === 'modulo' ? d.id : null, aplicativo_id: app?.id ?? (d.tipo === 'aplicativo' ? d.id : null),
      nome: d.nome, tipo: app ? 'modulo_e_aplicativo' : d.tipo === 'aplicativo' ? 'aplicativo' : 'modulo',
      situacao: situacaoDaDefinicao(d), versao: d.versao_real, sem_internet: app ? app.sem_internet : d.sem_internet, registros: d.registros, categoria: d.categoria ?? null,
      alterado_em: [d.alterado_em, app?.alterado_em].filter((x) => typeof x === 'string').sort().at(-1) ?? null,
      ...cadastro,
    };
  });
};
