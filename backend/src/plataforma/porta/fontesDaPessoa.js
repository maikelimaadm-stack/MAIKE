/**
 * O catálogo de dados que só UMA pessoa vê, montado a cada pedido (D-PROD-797): os módulos criados no MAK Studio, os campos
 * que ela criou nos cadastros do sistema e as ligações entre uma coisa e outra. Nada disto fica guardado.
 *
 *  1. campo criado num cadastro vira coluna da lista daquele cadastro (Produtos, Máquinas e bens, Parceiros, Setores, Depósitos) ou
 *     daquele lançamento (Abastecimentos, Atividades, Entradas de animais);
 *  2. quem cita o cadastro ganha essas colunas também: o movimento do estoque mostra o campo criado no produto;
 *  3. módulo criado que aponta para um cadastro ou para outro módulo ganha as colunas do que ele aponta: a venda mostra a
 *     cidade do cliente. Um passo só: não segue a ligação da ligação.
 *
 * Quem não vê o cadastro ou o outro módulo não vê a coluna ligada: a conta é da própria fonte de lá.
 */
import { studioLigadoPara } from './studioLigado.js';
import { colunasDosExtras, PREFIXO_DOS_EXTRAS } from './camposExtras.js';
import { lerEntradasDeAnimais } from './entradasDeAnimais.js';
import { lerDepositos } from './fontes/depositos.js';
import { diaDaFazenda, fontesDoStudio } from './leiturasStudio.js';

/** Onde se lê cada cadastro, e como ele se chama à frente da coluna. */
const LISTA_DO_CADASTRO = Object.freeze(/** @type {Record<string, { fonte: string, nome: string }>} */ ({
  produto: { fonte: 'cadastros.produtos', nome: 'Produto' },
  bem_patrimonial: { fonte: 'patrimonio.bens', nome: 'Máquina ou bem' },
  parceiro: { fonte: 'cadastros.parceiros', nome: 'Parceiro' },
  setor: { fonte: 'cadastros.setores', nome: 'Setor' },
  local_estoque: { fonte: 'cadastros.depositos', nome: 'Depósito' },
  area: { fonte: 'pastos.areas', nome: 'Pasto' },
  abastecimento: { fonte: 'patrimonio.abastecimentos', nome: 'Abastecimento' },
  atividade: { fonte: 'atividades.lancamentos', nome: 'Atividade' },
  entrada_animais: { fonte: 'rebanho.entradas', nome: 'Entrada de animais' },
}));
const DE_MODULO = 'modulo:';
/** As listas que se leem por função própria: com campo criado, a mesma leitura traz também a coluna deles. @type {Record<string, any>} */
const COM_EXTRAS = { local_estoque: lerDepositos({ com_extras: true }), entrada_animais: lerEntradasDeAnimais({ com_extras: true }) };

/** O que uma coluna ligada herda da coluna de lá. @param {any} c */
const daColuna = ({ tipo, casas, grandeza, unidade, opcoes, opcoes_da_pessoa, calculado, leitura }) => Object.fromEntries(Object.entries({ tipo, casas, grandeza, unidade, opcoes, opcoes_da_pessoa, calculado, leitura }).filter(([, v]) => v !== undefined));
/**
 * As colunas de `outra` à disposição de quem tem o código dela no campo `por`. O nome já existe do lado de cá.
 * @param {string} por @param {string} nome @param {any} outra @param {(c: any) => boolean} [serve]
 */
const colunasLigadas = (por, nome, outra, serve = () => true) => {
  const idDe = (/** @type {string} */ id) => `${por}__${id}`;
  const escolhidas = outra.campos.filter((/** @type {any} */ c) => !c.interno && !c.cadastro && !c.alvo && !c.liga && c.tipo !== 'instante' && c.id !== 'nome' && serve(c));
  const ids = new Set(escolhidas.map((/** @type {any} */ c) => c.id));
  // `ligado`: o valor se repete a cada linha que aponta para o mesmo registro; quem monta não começa somando.
  return escolhidas.map((/** @type {any} */ c) => ({
    id: idDe(c.id), nome: `${nome}: ${c.nome}`, ...daColuna(c), ...(ids.has(c.unidade_de) ? { unidade_de: idDe(c.unidade_de) } : {}), ligado: true, liga: { por, fonte: outra, campo: c.id },
  }));
};
/** @param {any} fonte @param {any[]} novas */
const comColunas = (fonte, novas) => {
  const ja = new Set(fonte.campos.map((/** @type {any} */ c) => c.id));
  return Object.freeze({ ...fonte, campos: [...fonte.campos, ...novas.filter((c) => !ja.has(c.id))] });
};
/** Dois campos que apontam para o mesmo cadastro (origem e destino) só se distinguem pelo nome do campo. @param {any} c */
const nomeDaLigacao = (c) => c.rotulo ?? LISTA_DO_CADASTRO[c.alvo ?? c.cadastro]?.nome;

/**
 * As fontes desta pessoa: as novas e, no lugar da que o sistema já tem (mesmo id), a que ganhou coluna.
 * @param {any} db @param {any} contexto @param {string|null} empresaId sem fazenda, servem só para montar e conferir @param {ReadonlyMap<string, any>} catalogo o do sistema
 * @returns {Promise<readonly any[]>}
 */
export const fontesDaPessoa = async (db, contexto, empresaId, catalogo) => {
  const { clienteId, usuarioId } = contexto.auth;
  if (!studioLigadoPara(usuarioId)) return [];
  const modulos = await fontesDoStudio(db, contexto, empresaId);
  const extras = await colunasDosExtras(contexto, db, empresaId, empresaId ? await diaDaFazenda(db, clienteId, empresaId) : undefined);
  const mudadas = new Map();
  const deAgora = (/** @type {string} */ id) => mudadas.get(id) ?? catalogo.get(id);
  for (const [alvo, colunas] of extras) {
    const { fonte } = LISTA_DO_CADASTRO[alvo];
    const base = catalogo.get(fonte);
    mudadas.set(fonte, comColunas(Object.hasOwn(COM_EXTRAS, alvo) ? { ...base, ler: COM_EXTRAS[alvo] } : base, colunas));
  }
  const comExtras = new Map(mudadas);
  if (extras.size) {
    for (const f of catalogo.values()) {
      const novas = f.campos.flatMap((/** @type {any} */ c) => {
        const alvo = c.alvo ?? c.cadastro;
        const lista = LISTA_DO_CADASTRO[alvo];
        return extras.has(alvo) && lista.fonte !== f.id ? colunasLigadas(c.id, nomeDaLigacao(c), comExtras.get(lista.fonte), (x) => x.id.startsWith(PREFIXO_DOS_EXTRAS)) : [];
      });
      if (novas.length) mudadas.set(f.id, comColunas(deAgora(f.id), novas));
    }
  }
  const dosModulos = modulos.map((/** @type {any} */ f) => comColunas(f, f.campos.flatMap((/** @type {any} */ c) => {
    if (!c.alvo) return [];
    const outra = c.alvo.startsWith(DE_MODULO) ? modulos.find((/** @type {any} */ m) => m.id === `studio.${c.alvo.slice(DE_MODULO.length)}`) : comExtras.get(LISTA_DO_CADASTRO[c.alvo]?.fonte) ?? catalogo.get(LISTA_DO_CADASTRO[c.alvo]?.fonte ?? '');
    return outra ? colunasLigadas(c.id, nomeDaLigacao(c), outra) : [];
  })));
  return [...mudadas.values(), ...dosModulos];
};
