/**
 * MAK Studio (D-PROD-811) — tudo o que falta para publicar, de uma vez, em palavras de quem monta e com o lugar de cada
 * coisa. Quem confere é o núcleo, o mesmo do servidor; aqui só se traduz o caminho do problema para a aba e a linha da tela.
 */
import { t } from '@/lib/i18n';
import { informacoesDoEfeito } from './efeitos';
import { nomeDoEfeito } from './textosDoStudio';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { CICLO_DO_STUDIO } from '../../../compartilhado/makStudio/definicoes.js';
import { REFERENCIA, modulosDasPecas } from '../../../compartilhado/makStudio/modelos.js';

/** @typedef {import('../../../compartilhado/makStudio/modelos.js').Peca} Peca */
/** @typedef {{ texto: string, aba: 'campos'|'lista'|'regras'|'aplicativo', alvo: string|null, soParaTodos?: boolean }} Pendencia `alvo`: o `data-testid` da linha ou do cartão; `soParaTodos`: não impede testar */

/** @param {string} m */
const frase = (m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}.`.replace(/\.\.$/, '.');
const DA_LISTA = /** @type {Record<string, string>} */ ({ colunas: 'colunas', filtros_rapidos: 'filtros', totais: 'somas', ordem: 'ordem' });

/** Onde se arruma, pelo caminho do problema. @param {Record<string, any>} def @param {string} caminho @returns {Pick<Pendencia, 'aba'|'alvo'> & { campo?: any }} */
const lugar = (def, caminho) => {
  if (def.tipo === 'aplicativo') return { aba: 'aplicativo', alvo: 'studio-aplicativo' };
  const [parte, i, j] = [caminho.split(/[.[]/)[0], ...[...caminho.matchAll(/campos\[(\d+)\]/g)].map((m) => Number(m[1]))];
  if (parte === 'campos') {
    const c = i === undefined ? def.campos?.find((/** @type {any} */ x) => x.id === caminho.split('.')[1]) : def.campos?.[i];
    const f = j === undefined ? undefined : c?.campos?.[j];
    return { aba: 'campos', alvo: f ? `studio-item-${f.id}` : c ? `studio-campo-${c.id}` : null, campo: f ?? c };
  }
  if (parte === 'titulo') return { aba: 'lista', alvo: 'studio-lista-nome' };
  if (parte === 'telas') { const da = /^telas\.listagem\.?(\w*)/.exec(caminho); return da ? { aba: 'lista', alvo: `studio-lista-${DA_LISTA[da[1]] ?? 'modo'}` } : { aba: 'campos', alvo: null }; }
  if (parte === 'regras') return { aba: 'regras', alvo: `studio-regra-${def.regras?.[Number(/\[(\d+)\]/.exec(caminho)?.[1])]?.id}` };
  if (parte === 'fluxo') return { aba: 'regras', alvo: caminho.startsWith('fluxo.etapas') ? 'studio-etapas' : 'studio-aprovacao' };
  if (parte === 'integracoes') return { aba: 'regras', alvo: 'studio-efeitos' };
  return { aba: 'campos', alvo: parte === 'grupos_acesso' ? 'studio-grupos' : null };
};

/** O núcleo diz "falta preencher" e o caminho; a pessoa precisa saber o quê. @param {{ codigo: string, caminho: string, mensagem: string }} p @param {any} campo @returns {string} */
const emPalavras = ({ codigo, caminho, mensagem }, campo) => {
  const nome = String(campo?.rotulo ?? '');
  if (codigo === 'falta' && mensagem === 'falta preencher') {
    if (/opcoes\[\d+\]\.rotulo$/.test(caminho)) return t('studio.faltaNomeDaOpcao', '"{{campo}}" tem uma opção sem nome.', { campo: nome });
    if (/^campos.*rotulo$/.test(caminho)) return t('studio.faltaNomeDoCampo', 'Há um campo sem nome.');
    if (caminho.startsWith('regras')) return t('studio.faltaMensagemDaRegra', 'Há uma regra sem a mensagem que a pessoa vai ler.');
    if (caminho.startsWith('grupos_acesso')) return t('studio.faltaNomeDoGrupo', 'Há um grupo de acesso sem nome.');
    if (caminho.startsWith('telas')) return t('studio.faltaNomeDaParte', 'Há uma parte do formulário sem nome.');
    return t('studio.faltaONome', 'Falta dar um nome.');
  }
  // Estas o núcleo diz com o código do campo, que ninguém vê na tela.
  if (codigo === 'campo_desconhecido' && caminho === 'titulo') return t('studio.nomeUsaRetirado', 'O nome de cada registro usa um campo que saiu do módulo.');
  if (codigo === 'campo_desconhecido' && caminho.startsWith('telas.listagem')) return t('studio.listaUsaRetirado', 'A lista usa um campo que saiu do módulo.');
  if (caminho.startsWith('telas.formulario')) return codigo === 'repetido' ? t('studio.formularioRepete', 'Um campo aparece duas vezes no formulário.') : t('studio.formularioUsaRetirado', 'O formulário usa um campo que saiu do módulo.');
  return nome && !mensagem.includes(`"${nome}"`) ? `${nome}: ${mensagem.replace(/\.$/, '')}.` : frase(mensagem);
};

/**
 * @param {{ pecas: readonly Peca[], modulos: ReadonlyMap<string, { nome: string, publicado: boolean, paraTodos?: boolean }>, quebram?: readonly any[], efeitosLigados?: readonly string[] }} o
 *   `quebram`: o que o servidor achou de incompatível com a versão publicada; `efeitosLigados`: em que outros módulos já se lança de verdade
 * @returns {Pendencia[]}
 */
export const oQueFalta = ({ pecas, modulos, quebram = [], efeitosLigados = [] }) => {
  const todos = new Map([...modulos, ...modulosDasPecas(pecas)]);
  // O módulo do mesmo conjunto é publicado antes do aplicativo dele: não falta nada.
  const daqui = pecas.flatMap((p) => [p.id, `${REFERENCIA}${p.chave}`]);
  const lista = pecas.flatMap((p) => CICLO_DO_STUDIO.conferir(p.documento, { catalogo: CATALOGO_DO_MAIKE, modulos: todos, ...(p.id ? { proprioId: p.id } : {}) }).problemas
    .filter((x) => !(x.codigo === 'modulo_nao_publicado' && daqui.includes(p.documento.itens?.[Number(/\[(\d+)\]/.exec(x.caminho)?.[1])]?.modulo)))
    .map((x) => { const { campo, ...onde } = lugar(p.documento, x.caminho); return /** @type {Pendencia} */ ({ texto: emPalavras(x, campo), ...onde }); }));
  const daVersao = quebram.map((m) => { const id = String(m.campo ?? '').split('.'); return /** @type {Pendencia} */ ({ texto: frase(m.mensagem), aba: 'campos', alvo: id[1] ? `studio-item-${id[1]}` : id[0] ? `studio-campo-${id[0]}` : null }); });
  const simulados = pecas.flatMap((p) => p.documento.integracoes ?? []).filter((x) => x.ativa !== false && !efeitosLigados.includes(x.tipo))
    .map((x) => /** @type {Pendencia} */ ({ texto: t('studio.efeitoSoSimulado', '"{{nome}}" ainda é só simulada. Dá para testar assim; para publicar, desligue.', { nome: nomeDoEfeito(x.tipo) }), aba: 'regras', alvo: 'studio-efeitos', soParaTodos: true }));
  // O que o servidor só cobra ao publicar para todos: a informação que o destino ligado exige, e a ligação obrigatória com um módulo ainda em teste.
  const doDestino = pecas.flatMap((p) => (p.documento.integracoes ?? []).filter((/** @type {any} */ x) => x.ativa !== false && efeitosLigados.includes(x.tipo))
    .flatMap((/** @type {any} */ x) => informacoesDoEfeito(p.documento, x.tipo).filter((i) => CATALOGO_DO_MAIKE.integracoes[x.tipo].parametros[i.id].para_lancar && x.liga?.[i.id] === undefined)
      .map((i) => /** @type {Pendencia} */ ({ texto: `${nomeDoEfeito(x.tipo)}: ${t('studio.escolhaOCampoDe', 'Escolha o campo de {{nome}}.', { nome: i.nome })}`, aba: 'regras', alvo: 'studio-efeitos', soParaTodos: true }))));
  const soEmTeste = pecas.flatMap((p) => camposVivos(p.documento).flatMap((c) => [{ c, item: false }, ...camposVivos(c).map((f) => ({ c: f, item: true }))]).filter(({ c }) => c.tipo === 'vinculo' && c.obrigatorio === true && String(c.alvo).slice(7) !== p.id && modulos.get(String(c.alvo).slice(7))?.publicado === true && modulos.get(String(c.alvo).slice(7))?.paraTodos === false)
    .map(({ c, item }) => /** @type {Pendencia} */ ({ texto: t('studio.ligadoSoEmTeste', '"{{campo}}" é obrigatório e aponta para "{{modulo}}", que está só em teste. Publique aquele primeiro.', { campo: c.rotulo, modulo: String(modulos.get(String(c.alvo).slice(7))?.nome) }), aba: 'campos', alvo: `studio-${item ? 'item' : 'campo'}-${c.id}`, soParaTodos: true })));
  return [...new Map([...lista, ...daVersao, ...doDestino, ...soEmTeste, ...simulados].map((x) => [x.texto, x])).values()];
};
