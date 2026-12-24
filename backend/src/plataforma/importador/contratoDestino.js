/**
 * O contrato de um DESTINO do importador: o que dá para importar e por qual operação do sistema isso é gravado.
 *
 * Um destino declara os campos (com os nomes que as planilhas costumam usar), de onde vêm as listas, o que conta como
 * repetição e como a linha vira o corpo da operação. Ele nunca grava: quem grava é a rota real da operação, com a sessão de
 * quem confirmou. `gravados` diz quais recibos já viraram registro, para o cancelamento contar o que uma queda deixou sem marcar.
 * Cada linha é um registro novo, ou, com `junta`, as linhas do mesmo grupo (o mesmo produto no estoque inicial) são um só: entram
 * na mesma chamada, com o recibo da primeira, e todas ou nenhuma.
 *
 * @typedef {import('../../../../compartilhado/plataforma/importador/conferir.js').DestinoDaConferencia & import('../../../../compartilhado/plataforma/importador/reconhecer.js').DestinoVisto & {
 *   operacao: string,
 *   listas: (db: any, onde: { clienteId: string, empresaId: string }) => Promise<Record<string, import('../../../../compartilhado/plataforma/importador/valores.js').ListaDeNomes>>,
 *   existentes: (db: any, onde: { clienteId: string, empresaId: string }, desta?: ReadonlySet<string>) => Promise<Map<string, Array<{ id: string, rotulo: string, distingue?: import('../../../../compartilhado/plataforma/importador/conferir.js').Sinais }>>>,
 *   gravados: (db: any, onde: { clienteId: string, empresaId: string }, recibos: string[]) => Promise<string[]>,
 *   registros?: (db: any, onde: { clienteId: string, empresaId: string }, recibos: string[]) => Promise<Map<string, string>>,
 *   preparar?: (contexto: any) => Promise<void>,
 *   cadastro?: string, op?: any, criado?: boolean, so_de_quem_enviou?: boolean, impede?: string|null, depois?: string,
 *   mudar?: { op: any, identifica: readonly string[], todas?: boolean, montar: (v: Record<string, any>, contexto: any) => any, conferir?: (corpo: any, alvo: string, contexto: any, existentes: Map<string, any>) => { erros?: any[], avisos?: string[] }, pedido: (db: any, onde: { clienteId: string, empresaId: string }, linha: { alvo: string, corpo: any, recibo: string, desde?: Date|null }) => Promise<Record<string, any>|symbol|null> },
 *   desfazer?: { jeito: 'exclui'|'inativa', op: any, pedido: (onde: { clienteId: string, empresaId: string }, linha: { id: string, recibo: string, desde: Date }) => Promise<any> },
 *   campoDaRota?: (campo: string) => string, do_cliente?: boolean, campoDoPedido?: Record<string, string>, paraComparar?: (corpo: any) => any,
 *   junta?: { campo: string, quem: string, maximo: number, chave: (corpo: any) => string, corpo: (corpos: any[]) => any, impede?: (corpos: any[]) => string|null },
 * }} Destino `cadastro`: o cadastro do sistema que aceita campos criados; `op`: a operação, quando não é do catálogo; `impede`: por que ninguém pode
 * importar agora; `so_de_quem_enviou`: há campo que esta pessoa não vê, então ela só abre a planilha que ela mesma enviou;
 * `do_cliente`: o cadastro é de todas as fazendas, e só uma delas grava por vez; `mudar`: como a linha muda o que já existe, pela rota de editar; `desfazer`: como se tira o que a planilha criou; `depois`: o que falta fazer com o que entra; `campoDoPedido`: o campo da planilha por trás do que a rota recusou; `paraComparar`: o corpo sem o que muda sem mudar a linha
 */
import { TIPOS_DE_CAMPO, chaveDoTexto } from '../../../../compartilhado/plataforma/importador/index.js';

const ID = /^[a-z][a-z0-9_]{1,39}$/;

/**
 * Confere e monta o mapa dos destinos. Destino torto derruba a subida, nunca a importação de alguém.
 * @param {readonly Destino[]} destinos @param {ReadonlyMap<string, any>} operacoes as que criam registro novo, por id
 * @returns {ReadonlyMap<string, Destino>}
 */
export const montarDestinos = (destinos, operacoes) => {
  const mapa = new Map();
  for (const d of destinos) {
    const falha = (/** @type {string} */ m) => { throw new Error(`importador: destino "${d.id}": ${m}`); };
    if (!ID.test(d.id) || mapa.has(d.id)) falha('id inválido ou repetido');
    if (!operacoes.has(d.operacao)) falha(`a operação ${d.operacao} não existe ou não cria registro novo`);
    const ids = new Set();
    for (const c of d.campos) {
      if (!ID.test(c.id) || ids.has(c.id)) falha(`campo inválido ou repetido: ${c.id}`);
      if (!TIPOS_DE_CAMPO.includes(c.tipo)) falha(`tipo desconhecido em ${c.id}: ${c.tipo}`);
      if (!chaveDoTexto(c.nome)) falha(`campo sem nome: ${c.id}`);
      ids.add(c.id);
    }
    for (const g of d.um_destes ?? []) if (!g.campos.every((c) => ids.has(c))) falha('grupo com campo que não existe');
    if (d.mudar && !d.mudar.identifica.every((c) => ids.has(c))) falha('mudar cita campo que não existe');
    for (const f of /** @type {const} */ (['listas', 'existentes', 'gravados', 'montar', 'chaves'])) if (typeof d[f] !== 'function') falha(`falta ${f}`);
    mapa.set(d.id, d);
  }
  return mapa;
};

/** Mais do que isto não é lista para escolher; a planilha continua valendo com qualquer um dos cadastrados. */
const OPCOES_NA_TELA = 500;
/**
 * Como a tela vê o destino: os campos, sem as funções. Com as listas do cadastro, cada campo de escolha leva os nomes que ele aceita.
 * @param {Destino} d @param {Record<string, import('../../../../compartilhado/plataforma/importador/valores.js').ListaDeNomes>|null} [listas]
 */
export const destinoPublico = (d, listas = null) => ({
  id: d.id, nome: d.nome, operacao: d.operacao, ...(d.criado ? { criado: true } : {}), ...(d.impede ? { impede: d.impede } : {}), ...(d.depois ? { depois: d.depois } : {}), ...(d.mudar ? { muda: { identifica: [...d.mudar.identifica], ...(d.mudar.todas ? { todas: true } : {}) } } : {}),
  campos: d.campos.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, obrigatorio: c.obrigatorio === true, varios: c.varios === true, ...(c.casas !== undefined ? { casas: c.casas } : {}), ...(c.ate_hoje ? { ate_hoje: true } : {}), ...(/** @type {any} */ (c).criado ? { criado: true } : {}), ...(listas && c.tipo === 'opcao' ? { opcoes: (listas[c.id]?.opcoes ?? []).slice(0, OPCOES_NA_TELA) } : {}) })),
});
