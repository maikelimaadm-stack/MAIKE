/**
 * MAK Studio — os campos a mais de um cadastro do sistema (D-PROD-748), do lado do serviço: qual extensão vale para a
 * pessoa, o que ela pode ler e o que se grava. Quem lê e grava a linha do cadastro é o sistema, na transação dele.
 *
 * O pedido traz só os campos que a pessoa mexeu e a versão da extensão em que o formulário foi montado. Feito numa versão
 * antiga (celular que ficou sem sinal), vale como foi feito: campo retirado continua guardado, campo que passou a ser
 * obrigatório depois não o recusa. O que hoje é restrito a pessoa não muda, nem citando a versão antiga.
 */

import { TIPO_EXTENSAO, campoExtra, chaveDaExtensao, extrasParaGuardar, extrasVisiveis, moduloDaExtensao, mudancaDosExtras } from '../extensao.js';
import { iguais } from '../constantes.js';
import { comRetirados, foraDaRegra, mudancasSemPermissao, prepararRegistro } from '../registro.js';
import { podeVerCampo } from '../acesso.js';
import { RecusaDoStudio, naoAchei, negarAcao } from './porta.js';
import { comPadroesRelidos, lerVinculos } from './vinculos.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./porta.js').LinhaDaDefinicao} LinhaDaDefinicao @typedef {import('./porta.js').LinhaDaVersao} LinhaDaVersao */
/** @typedef {{ d: LinhaDaDefinicao, atual: LinhaDaVersao, grupos: import('../acesso.js').GruposDaPessoa, acesso: Acesso, alvo: string }} ExtensaoAberta */
/** @typedef {{ versao: number, valores: Record<string, any>, antes: Record<string, any>, novo: boolean, empresaId: string|null, agora: string, so_nomes?: boolean }} PedidoDeExtras */

/** @param {any[]} erros @returns {never} */
const invalidos = (erros) => { throw new RecusaDoStudio('extras_invalidos', erros[0].mensagem, { erros }); };

/**
 * A extensão deste cadastro, na última versão publicada para todos; `null` se não há. Vem também a desativada, para o que
 * foi feito antes disso não se perder: quem decide se ela aparece é `valeEm`.
 * @param {Armazem} a @param {Acesso} acesso @param {string} alvo @returns {Promise<ExtensaoAberta|null>}
 */
export const abrirExtensao = async (a, acesso, alvo) => {
  const d = await a.lerDefinicao(a.idDaChave(/** @type {string} */ (chaveDaExtensao({ alvo }))));
  if (!d || d.tipo !== TIPO_EXTENSAO || d.versao_real === null) return null;
  const [atual] = await a.lerVersoes([{ definicao_id: d.id, numero: d.versao_real }]);
  return atual ? { d, atual, grupos: acesso.gruposDoModulo(d.id), acesso, alvo } : null;
};

/** @param {ExtensaoAberta} x @param {string|null} empresaId */
const daFazenda = ({ d, acesso }, empresaId) => empresaId === null || (acesso.podeNaEmpresa(empresaId) && (!Array.isArray(d.acesso?.empresas) || d.acesso.empresas.includes(empresaId)));
/** Os campos a mais aparecem nesta fazenda? `null` = cadastro que é de todas as fazendas. @param {ExtensaoAberta} x @param {string|null} empresaId */
export const valeEm = (x, empresaId) => x.d.situacao === 'publicado' && daFazenda(x, empresaId);

/** O que sai para esta pessoa; sem permissão de ver o cadastro, nada. @param {ExtensaoAberta} x @param {any} valores */
export const lerExtras = (x, valores) => (x.acesso.acoesDoCadastro(x.alvo).includes('visualizar') ? extrasVisiveis(x.atual.documento, valores, x.grupos) : {});

/**
 * Confere e completa o que veio. Quem chama já conferiu a permissão de criar ou editar o cadastro e travou a linha.
 * @param {Armazem} a @param {ExtensaoAberta|null} x @param {PedidoDeExtras} p
 * @returns {Promise<{ guardar: Record<string, any>|null, mudou: boolean, mudanca: ReturnType<typeof mudancaDosExtras> }>}
 */
export const prepararExtras = async (a, x, p) => {
  if (!x) throw new RecusaDoStudio('extras_indisponiveis', 'este cadastro não tem campos a mais');
  const { atual, grupos, acesso } = x;
  const feita = p.versao === atual.numero ? atual : p.versao < atual.numero ? (await a.lerVersoes([{ definicao_id: x.d.id, numero: p.versao }]))[0] : undefined;
  if (!feita) throw new RecusaDoStudio('versao_desconhecida', 'a versão dos campos a mais não está publicada', { versao: atual.numero });
  // Desativada depois de a pessoa preencher: o valor fica guardado, sem aparecer. Fora da fazenda, nunca esteve no formulário.
  if (!daFazenda(x, p.empresaId)) throw new RecusaDoStudio('extras_indisponiveis', 'os campos a mais deste cadastro não estão em uso nesta fazenda');
  const [def, defAtual] = [moduloDaExtensao(feita.documento), moduloDaExtensao(atual.documento)];
  // Campo preenchido na versão antiga e retirado depois segue com a restrição de quando saiu, aqui e no histórico.
  const comOsDeAntes = feita === atual ? defAtual : comRetirados(defAtual, def);
  const negados = feita === atual ? [] : mudancasSemPermissao(comOsDeAntes, p.valores, p.novo ? null : p.antes, grupos, def);
  if (negados.length) invalidos(negados);

  // Cadastro de todas as fazendas: o que ele cita também é de todas, e o dia é o da primeira fazenda da conta.
  const fazenda = p.empresaId ?? acesso.fazendaPadrao();
  const { valores: entrada } = await lerVinculos(def, p.valores, p.antes, acesso, a, fazenda, 'real');
  const ctx = { grupos, anteriores: p.novo ? null : p.antes, hoje: acesso.hoje(fazenda, p.agora), fuso: acesso.fuso?.(fazenda), agora: p.agora, usuario: acesso.usuario };
  const r = prepararRegistro(await comPadroesRelidos(def, p.valores, p.novo, acesso, a, fazenda, 'real'), entrada, ctx);
  if (!r.ok) invalidos(r.erros);
  let { valores } = r;
  if (feita !== atual) {
    const naoServem = foraDaRegra(defAtual, valores, Object.keys(p.valores));
    if (naoServem.length) invalidos(naoServem.map((campo) => ({ campo, codigo: 'mudou', mensagem: `${campoExtra(atual.documento, campo)?.rotulo ?? campo} mudou e não aceita mais este valor` })));
    const hoje = prepararRegistro(defAtual, {}, { ...ctx, grupos: null, anteriores: valores });
    // Só falta de campo novo não impede: o que foi feito fica, e o formulário mostra o que falta.
    valores = { ...valores, ...hoje.valores };
  }
  const guardar = extrasParaGuardar(valores);
  return {
    guardar, mudou: !iguais(guardar ?? {}, extrasParaGuardar(p.antes) ?? {}),
    mudanca: mudancaDosExtras(comOsDeAntes, p.antes, valores, { so_nomes: p.so_nomes }),
  };
};

/**
 * O campo de cadastro relacionado de uma extensão, para listar o que se pode escolher nele. @param {Armazem} a @param {Acesso} acesso
 * @param {LinhaDaDefinicao} d @param {{ empresa_id: string, campo_id: string }} p
 */
export const campoDaExtensao = async (a, acesso, d, p) => {
  const [versao] = d.versao_real === null ? [] : await a.lerVersoes([{ definicao_id: d.id, numero: d.versao_real }]);
  const { documento } = versao ?? naoAchei('o campo');
  if (!acesso.podeNaEmpresa(p.empresa_id) || !acesso.acoesDoCadastro(documento.alvo).includes('visualizar')) negarAcao();
  const grupos = acesso.gruposDoModulo(d.id);
  const campo = campoExtra(documento, p.campo_id);
  if (campo?.tipo !== 'vinculo' || !podeVerCampo(campo, grupos)) naoAchei('o campo');
  return { def: moduloDaExtensao(documento), campo: /** @type {Record<string, any>} */ (campo), grupos };
};
