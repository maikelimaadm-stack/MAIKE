/**
 * Catálogo das regras do diagnóstico de integridade (D-PROD-702).
 *
 * Cada UNIDADE é o que se roda e se filtra por `codigo`: uma regra em SQL (`EST-001`…) ou um adaptador de conferência
 * que já existia (`EST-R`, `EST-R-CUSTO`, `PEC-R`), que não é refeito aqui. O código nunca muda de sentido: regra nova
 * ganha código novo; mudança no que a regra acusa sobe a `versao`.
 *
 * Gravidade: CRITICA (o saldo, as cabeças ou o dinheiro estão errados) > ALTA > MEDIA > BAIXA > INFORMATIVA (pode ser
 * repetição ou é limitação antiga: precisa de olho humano). Certeza: `divergencia` (o dado se contradiz), `possivel`
 * (parecido demais, pode ser legítimo) ou `legado` (registro anterior às travas de hoje).
 * A recomendação é texto fixo daqui, nunca uma ação: o diagnóstico não corrige nada.
 */
import { REGRAS_ATIVIDADES } from './regras/atividades.js';
import { REGRAS_ESTOQUE } from './regras/estoque.js';
import { REGRAS_FINANCEIRO } from './regras/financeiro.js';
import { REGRAS_MAQUINAS } from './regras/maquinas.js';
import { REGRAS_PECUARIA } from '../rebanhoLedger/rebanhoLedgerRegrasDiagnostico.js';
import { REGRAS_TRANSVERSAL } from './regras/transversal.js';
import { consultarRegra } from './consultaDaRegra.js';
import { adaptadorCustoMedio } from './adaptadores/custoMedio.js';
import { adaptadorLedgerRebanho } from './adaptadores/ledgerRebanho.js';
import { adaptadorReconciliacaoEstoque } from './adaptadores/reconciliacaoEstoque.js';

/** @typedef {'CRITICA'|'ALTA'|'MEDIA'|'BAIXA'|'INFORMATIVA'} Gravidade */
/** @typedef {'divergencia'|'possivel'|'legado'} Certeza */
/**
 * Uma regra em SQL, como as pastas `regras/*.js` a declaram.
 * @typedef {{ codigo: string, versao?: number, gravidade: Gravidade, gravidadePorMotivo?: Record<string, Gravidade>, certeza?: Certeza,
 *   certezaPorMotivo?: Record<string, Certeza>, porFazenda?: boolean, regra: string, recomendacao: string,
 *   consulta: (cli: string) => import('@prisma/client').Prisma.Sql }} RegraSql
 */
/**
 * O que uma unidade recebe: o cliente da sessão, o filtro, de onde continuar (posição devolvida por ela mesma), quantos
 * achados cabem e até quando pode trabalhar (os adaptadores conferem entre um item e outro; o 1º item sempre roda).
 * @typedef {{ contexto: any, clienteId: string, empresaId: string|null, desde: string|null, limite: number, prazoMs: number, agora: Date }} Pedido
 */
/**
 * O achado como a unidade o devolve (o serviço completa com versão, módulo, texto da regra e hora).
 * @typedef {{ codigo: string, empresa_id: string|null, entidade: string, registro_id: string|null, motivo: string, gravidade: Gravidade, certeza: Certeza,
 *   esperado: Record<string, any>, encontrado: Record<string, any> }} AchadoDaUnidade
 */
/**
 * @typedef {{ codigo: string, versao: number, modulo: string, gravidade: Gravidade, certeza: Certeza, regra: string, recomendacao: string, porFazenda: boolean,
 *   codigosDosAchados: string,
 *   executar: (tx: any, p: Pedido) => Promise<{ achados: AchadoDaUnidade[], proximo: string|null, parcial?: string|null }> }} Unidade
 *   `parcial`: por que esta unidade não pôde dizer que viu tudo (fora a continuação)
 */

export const MODULOS = Object.freeze(['estoque', 'financeiro', 'pecuaria', 'maquinas', 'atividades', 'transversal']);
/** Da mais grave para a menos. @type {readonly Gravidade[]} */
export const GRAVIDADES = Object.freeze(['CRITICA', 'ALTA', 'MEDIA', 'BAIXA', 'INFORMATIVA']);

/**
 * Gravidade do achado: a mais grave entre os motivos dele (motivo sem anotação própria vale a da regra).
 * @param {RegraSql} regra @param {string[]} motivos @returns {Gravidade}
 */
const gravidadeDe = (regra, motivos) => {
  const de = motivos.map((m) => regra.gravidadePorMotivo?.[m] ?? regra.gravidade);
  return /** @type {Gravidade} */ (GRAVIDADES.find((g) => de.includes(g)));
};

/** @param {string} modulo @param {RegraSql} regra @returns {Unidade} */
const unidadeDaRegra = (modulo, regra) => Object.freeze({
  codigo: regra.codigo,
  versao: regra.versao ?? 1,
  modulo,
  gravidade: regra.gravidade,
  certeza: regra.certeza ?? 'divergencia',
  regra: regra.regra,
  recomendacao: regra.recomendacao,
  porFazenda: regra.porFazenda ?? true,
  codigosDosAchados: regra.codigo,
  executar: async (/** @type {any} */ tx, /** @type {Pedido} */ p) => {
    const { linhas, proximo } = await consultarRegra(tx, regra, p);
    return {
      proximo,
      achados: linhas.map((l) => {
        const motivos = l.motivo.split(',');
        return {
          codigo: regra.codigo, empresa_id: l.empresa_id, entidade: l.entidade, registro_id: l.registro_id, motivo: l.motivo,
          gravidade: gravidadeDe(regra, motivos),
          certeza: motivos.map((m) => regra.certezaPorMotivo?.[m]).find(Boolean) ?? regra.certeza ?? 'divergencia',
          esperado: l.esperado ?? {}, encontrado: l.encontrado ?? {},
        };
      }),
    };
  },
});

/**
 * Todas as unidades, na ordem em que rodam: as regras em SQL (uma consulta cada) e, no fim, as que varrem o cliente
 * inteiro aos poucos (rebanho, reconciliação do estoque e custo médio).
 * @type {readonly Unidade[]}
 */
export const CATALOGO = Object.freeze([
  ...REGRAS_ESTOQUE.map((r) => unidadeDaRegra('estoque', r)),
  ...REGRAS_FINANCEIRO.map((r) => unidadeDaRegra('financeiro', r)),
  ...REGRAS_PECUARIA.map((r) => unidadeDaRegra('pecuaria', r)),
  ...REGRAS_MAQUINAS.map((r) => unidadeDaRegra('maquinas', r)),
  ...REGRAS_ATIVIDADES.map((r) => unidadeDaRegra('atividades', r)),
  ...REGRAS_TRANSVERSAL.map((r) => unidadeDaRegra('transversal', r)),
  adaptadorLedgerRebanho,
  adaptadorReconciliacaoEstoque,
  adaptadorCustoMedio,
]);

export const CODIGOS = Object.freeze(CATALOGO.map((u) => u.codigo));

/** As regras como a rota as lista. */
export const listarRegras = () => CATALOGO.map((u) => ({
  codigo: u.codigo, versao: u.versao, modulo: u.modulo, gravidade: u.gravidade, certeza: u.certeza, regra: u.regra, recomendacao: u.recomendacao,
  por_fazenda: u.porFazenda, codigos_dos_achados: u.codigosDosAchados,
}));
