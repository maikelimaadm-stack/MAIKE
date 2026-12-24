/**
 * MAK Studio — serviço dos registros: um comando só para criar, alterar, confirmar, aprovar, recusar, cancelar, excluir e passar de etapa.
 *
 * O comando nasce no aparelho (com ou sem internet) com um código próprio e com a versão da definição em que foi feito.
 * Aqui ele é conferido contra ESSA versão; se a definição já mudou, o registro é aceito e fica marcado para revisão no
 * que faltar, em vez de se perder. Repetir o mesmo comando devolve a mesma resposta, sem gravar de novo.
 */

import { decimal } from '../../plataforma/index.js';
import { podeVerCampo, valoresVisiveis } from '../acesso.js';
import { nomeDoArquivo, tipoDoConteudo } from '../arquivos.js';
import { LIMITES, cortar, iguais, textoLimpo } from '../constantes.js';
import { prepararConsulta } from '../consulta.js';
import { campoDe, camposVivos, etapasDe, politicaOffline } from '../definicao.js';
import { etapaDoRegistro, passarDeEtapa } from '../etapas.js';
import { EVENTOS_DO_STUDIO } from '../fonte.js';
import { camposDeFoto, semAsQueVem } from '../fotosDepois.js';
import { motorDe } from '../motor.js';
import { assinaturaDoIndice, avisoServe, buscaDoRegistro, comEtapa, comRetirados, etapaSoPassando, foraDaRegra, indiceDoRegistro, mudancasSemPermissao, pedidosDeIntegracao, prepararRegistro, tituloDoRegistro } from '../registro.js';
import { PERMISSAO_DA_ACAO, SITUACOES_DA_ACAO } from '../tela.js';
import { campoAutomatico, ehDocumento, lerValor, tipoDe, vazio } from '../tipos.js';
import { TIPO_EXTENSAO } from '../extensao.js';
import { recebe } from './definicoes.js';
import { campoDaExtensao } from './extras.js';
import { RecusaDoStudio, naoAchei, negarAcao } from './porta.js';
import { comNomesDeHoje, comPadroesRelidos, emVigor, lerVinculos } from './vinculos.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./porta.js').LinhaDoRegistro} LinhaDoRegistro */
/**
 * @typedef {{
 *   operation_id: string, acao: 'criar'|'alterar'|'confirmar'|'aprovar'|'recusar'|'cancelar'|'excluir'|'passar', modulo_id: string, versao_definicao: number,
 *   empresa_id: string, ambiente: 'teste'|'real', registro_id: string, versao_registro?: number, valores?: Record<string, any>, motivo?: string, etapa?: string,
 *   criado_no_aparelho?: string, aparelho?: string, aplicativo_id?: string, usuario_no_aparelho?: string,
 *   arquivos?: Array<{ arquivo_id: string, mime: string, conteudo: string }>, arquivos_depois?: string[],
 * }} Comando
 *   `arquivos_depois`: as fotos citadas que vão num envio próprio (`fotosDepois.js`)
 */

/** Onde ficam os registros na trilha do sistema: um nome só para todos os módulos. */
export const ENTIDADE_DO_REGISTRO = 'RegistroStudio';
/** A partir de quando a hora em que se fez e a hora em que chegou são duas coisas. */
const CHEGOU_DEPOIS_MS = 60_000;
/** @typedef {{ modulo_id: string, empresa_id: string, ambiente: 'teste'|'real' }} Onde */
/**
 * @typedef {{ id: string, feito: string, quem: string|null, em: string, feito_em: string|null, motivo: string|null, mudancas: Array<{ campo: string, de: any, para: any, sem_valor?: true }> }} Passo
 *   `feito`: o que houve, como no comando (`criar`, `alterar`…, mais `pedir_aprovacao`); `feito_em`: quando se fez no aparelho, se chegou depois;
 *   `sem_valor`: mudou, mas a trilha não guarda o que era (documento, segredo)
 */

/**
 * O módulo em vigor para esta pessoa, com a permissão pedida; sem ela, recusa.
 * @param {Acesso} acesso @param {Armazem} a @param {string} moduloId @param {string} empresaId @param {'teste'|'real'} ambiente @param {string} permissao
 */
export const abrir = async (acesso, a, moduloId, empresaId, ambiente, permissao) => {
  const d = await a.lerDefinicao(moduloId);
  if (!d || d.tipo !== 'modulo') naoAchei('o módulo');
  const linha = /** @type {import('./porta.js').LinhaDaDefinicao} */ (d);
  if (!recebe(linha, acesso, empresaId, ambiente)) throw new RecusaDoStudio('modulo_indisponivel', `"${linha.nome}" não está disponível para você nesta empresa`, {}, 'proibido');
  const acoes = acesso.acoesDoModulo(moduloId);
  if (!acoes.includes('visualizar') || !acoes.includes(permissao)) negarAcao();
  const [atual] = await a.lerVersoes([{ definicao_id: moduloId, numero: /** @type {number} */ (ambiente === 'teste' ? linha.versao_teste : linha.versao_real) }]);
  return { d: linha, atual: atual ?? naoAchei('a versão'), grupos: acesso.gruposDoModulo(moduloId) };
};

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeRegistros = (porta) => {
  /** @param {any} def @param {LinhaDoRegistro} r @param {import('../acesso.js').GruposDaPessoa} grupos */
  const umParaFora = (def, r, grupos) => {
    const resto = Object.fromEntries(Object.entries(r).filter(([k]) => !['busca', 'indice', 'versao_indice'].includes(k)));
    // O título guardado é o da versão em que foi gravado: sai sempre o de hoje, que não tem campo restrito.
    return { .../** @type {LinhaDoRegistro} */ (resto), titulo: tituloDoRegistro(def, r.valores, r.numero), valores: valoresVisiveis(def, comEtapa(def, r.valores), grupos), revisar: r.revisar.filter((id) => podeVerCampo(campoDe(def, id) ?? {}, grupos)) };
  };

  /** @param {Armazem} a @param {any} def @param {LinhaDoRegistro[]} linhas @param {import('../acesso.js').GruposDaPessoa} grupos */
  const todosParaFora = async (a, def, linhas, grupos) => {
    const valores = await comNomesDeHoje(a, def, linhas[0]?.ambiente, linhas.map((r) => r.valores));
    return linhas.map((r, i) => umParaFora(def, { ...r, valores: valores[i] }, grupos));
  };
  /** @param {Armazem} a @param {any} def @param {LinhaDoRegistro} r @param {import('../acesso.js').GruposDaPessoa} grupos */
  const paraFora = async (a, def, r, grupos) => (await todosParaFora(a, def, [r], grupos))[0];

  /**
   * As versões em que há registros com título, busca e filtros montados de outro jeito que o de hoje.
   * @param {Armazem} a @param {string} id @param {string} ambiente @param {{ numero: number, documento: any }} atual
   */
  const indicesVelhos = async (a, id, ambiente, atual) => {
    const usadas = (await a.versoesDoIndice(id, ambiente)).filter((n) => n !== atual.numero);
    if (!usadas.length) return [];
    const docs = new Map((await a.lerVersoes(usadas.map((n) => ({ definicao_id: id, numero: n })))).map((v) => [v.numero, v.documento]));
    const certa = assinaturaDoIndice(atual.documento);
    return usadas.filter((n) => !docs.has(n) || assinaturaDoIndice(docs.get(n)) !== certa);
  };

  /**
   * Foto citada pela primeira vez precisa vir junto do comando, com o conteúdo do tipo que diz ser. Devolve as novas,
   * para guardar depois do registro. @param {any} def @param {Record<string, any>} valores @param {Comando} c @param {Armazem} a
   */
  const arquivosNovos = async (def, valores, c, a) => {
    /** @type {any[]} */ const novos = [];
    const vieram = new Map((c.arquivos ?? []).map((x) => [x.arquivo_id, x]));
    for (const campo of camposVivos(def)) {
      if (tipoDe(campo.tipo)?.base !== 'arquivos') continue;
      for (const f of valores[campo.id] ?? []) {
        // A mesma foto em dois campos se guarda uma vez.
        if (novos.some((n) => n.id === f.arquivo_id)) continue;
        const dono = await a.donoDoArquivo(f.arquivo_id);
        if (dono) { if (dono !== c.registro_id) naoAchei('o arquivo'); continue; }
        const x = vieram.get(f.arquivo_id);
        const mime = x ? tipoDoConteudo(x.conteudo) : null;
        const tamanho = x ? Math.floor((x.conteudo.replace(/=+$/, '').length * 3) / 4) : 0;
        if (!x || mime !== f.mime || tamanho !== f.tamanho) {
          const mensagem = !ehDocumento(campo) ? `a ${campo.tipo === 'assinatura' ? 'assinatura' : 'foto'} não chegou inteira`
            : x && !mime ? `"${f.nome}" não é um PDF, uma planilha (XLSX ou CSV) nem uma imagem` : `"${f.nome}" não chegou inteiro`;
          throw new RecusaDoStudio('registro_invalido', `${campo.rotulo}: ${mensagem}`, { erros: [{ campo: campo.id, codigo: 'arquivo', mensagem }] });
        }
        novos.push({ id: f.arquivo_id, registro_id: c.registro_id, campo_id: campo.id, mime, tamanho, conteudo: x.conteudo });
      }
    }
    return novos;
  };

  /** O campo pedido, de um módulo ou dos campos a mais de um cadastro. @param {Armazem} a @param {Acesso} acesso @param {Onde & { campo_id: string }} p */
  const campoDeCadastro = async (a, acesso, p) => {
    const d = await a.lerDefinicao(p.modulo_id);
    if (d?.tipo === TIPO_EXTENSAO) return campoDaExtensao(a, acesso, d, p);
    const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
    const [id, item] = p.campo_id.split('.');
    const pai = campoDe(atual.documento, id);
    const campo = item ? pai?.campos?.find((/** @type {any} */ f) => f.id === item) : pai;
    if (!campo || campo.tipo !== 'vinculo' || campo.aposentado === true || pai.aposentado === true || !podeVerCampo(pai, grupos)) naoAchei('o campo');
    return { def: atual.documento, campo, grupos };
  };

  /** @param {Acesso} acesso @param {Comando} c @param {Armazem} a */
  const fazer = async (acesso, c, a) => {
    if (!Object.hasOwn(PERMISSAO_DA_ACAO, c.acao)) throw new RecusaDoStudio('acao_desconhecida', 'a ação não existe');
    const { d, atual, grupos } = await abrir(acesso, a, c.modulo_id, c.empresa_id, c.ambiente, PERMISSAO_DA_ACAO[c.acao]);
    // Confirmar já com mudanças é corrigir e confirmar: pede as duas permissões.
    if (c.acao === 'confirmar' && Object.keys(c.valores ?? {}).length && !acesso.acoesDoModulo(d.id).includes(PERMISSAO_DA_ACAO.alterar)) negarAcao();
    if (c.versao_definicao > atual.numero) throw new RecusaDoStudio('versao_desconhecida', 'a versão do módulo não está publicada', { versao: atual.numero });
    const feita = c.versao_definicao === atual.numero ? atual : ((await a.lerVersoes([{ definicao_id: d.id, numero: c.versao_definicao }]))[0] ?? naoAchei('a versão'));
    const def = feita.documento;
    const agora = porta.agora();
    // Relógio do aparelho adiantado não cria registro no futuro.
    const quando = c.criado_no_aparelho && Date.parse(c.criado_no_aparelho) < Date.parse(agora) ? c.criado_no_aparelho : agora;
    const autor = { alterado_por: acesso.usuario.id, alterado_em: agora };
    const antes = await a.lerRegistro(c.registro_id);

    if (c.acao === 'criar') {
      if (antes) throw new RecusaDoStudio('id_em_uso', 'este registro já existe', {}, 'conflito');
    } else {
      if (!antes || antes.excluido_em || antes.definicao_id !== d.id || antes.empresa_id !== c.empresa_id || antes.ambiente !== c.ambiente) naoAchei('o registro');
      const r = /** @type {LinhaDoRegistro} */ (antes);
      if (!SITUACOES_DA_ACAO[c.acao].includes(r.situacao)) throw new RecusaDoStudio('situacao_nao_permite', 'a situação do registro não permite esta ação', { situacao: r.situacao }, 'conflito');
      if (c.versao_registro !== r.versao) throw new RecusaDoStudio('registro_desatualizado', 'este registro foi mudado por outra pessoa', { atual: await paraFora(a, atual.documento, r, grupos), versao: r.versao }, 'conflito');
    }
    // As outras seguem a situação do registro: desligar a confirmação não prende quem já esperava ou já estava confirmado.
    if (c.acao === 'confirmar' && def.fluxo?.confirmacao !== true) throw new RecusaDoStudio('sem_confirmacao', 'este módulo não tem confirmação');

    /** @type {any[]} */ let avisos = [];
    /** @type {any[]} */ let novos = [];
    /** @type {Partial<LinhaDoRegistro>} */ let muda = {};
    const mexeNosValores = ['criar', 'alterar', 'confirmar'].includes(c.acao);
    let valores = antes?.valores ?? {};
    let pedeAprovacao = false;

    if (mexeNosValores) {
      // As que já chegaram contam como sempre; das outras, o registro fica para revisar.
      const depois = new Set(c.arquivos_depois ?? []);
      for (const id of [...depois]) if ((await a.donoDoArquivo(id)) === c.registro_id) depois.delete(id);
      const { def: semFotos, valores: vieram, campos: esperam } = semAsQueVem(def, c.valores ?? {}, depois);
      // Citar uma versão antiga não abre um campo que a de hoje restringe.
      const negados = feita.numero === atual.numero ? [] : mudancasSemPermissao(comRetirados(atual.documento, def), vieram, antes ? valores : null, grupos, def);
      if (negados.length) throw new RecusaDoStudio('registro_invalido', negados[0].mensagem, { erros: negados });
      const { valores: entrada, copias, avisos: dosCadastros } = await lerVinculos(def, vieram, valores, acesso, a, c.empresa_id, c.ambiente);
      // A hora do registro é a do aparelho quando ela veio: feito sem internet ontem, a data padrão é ontem.
      const ctx = { grupos, anteriores: antes ? valores : null, hoje: acesso.hoje(c.empresa_id, quando), fuso: acesso.fuso?.(c.empresa_id), agora: quando, usuario: acesso.usuario, copias };
      const r = prepararRegistro(await comPadroesRelidos(semFotos, vieram, !antes, acesso, a, c.empresa_id, c.ambiente), entrada, ctx);
      if (!r.ok) throw new RecusaDoStudio('registro_invalido', r.erros[0].mensagem, { erros: r.erros });
      ({ valores, pedeAprovacao } = r);
      avisos = [...r.avisos, ...dosCadastros];
      novos = await arquivosNovos(def, valores, c, a);
      // Quem trouxe outra etapa por uma versão de antes delas passa pelas mesmas regras de quem passa hoje.
      const etapas = feita.numero === atual.numero ? null : etapasDe(atual.documento);
      if (etapas) {
        const [era, veio] = [/** @type {string} */ (etapaDoRegistro(atual.documento, antes?.valores)), valores[etapas.campo]];
        const parada = { situacao: 'aberto', valores: { ...valores, [etapas.campo]: era } };
        if (veio !== era && (vazio(veio) || !passarDeEtapa(atual.documento, parada, veio, { ...ctx, acoes: acesso.acoesDoModulo(d.id) }).ok)) {
          valores = parada.valores;
          // Vazia nos dois lados, ninguém mexeu nela.
          if (!vazio(veio) || !vazio(antes?.valores[etapas.campo])) avisos.push(etapaSoPassando(atual.documento, etapas.campo));
        }
      }
      let pendentes = [...r.pendencias.map((p) => String(p.campo)), ...esperam];
      if (feita.numero !== atual.numero) {
        // Feito numa versão antiga: vale como foi feito, e a versão de hoje diz o que falta completar.
        const hoje = prepararRegistro(atual.documento, {}, { ...ctx, grupos: null, anteriores: valores, copias: {} });
        if (hoje.ok) valores = hoje.valores;
        pedeAprovacao = pedeAprovacao || hoje.pedeAprovacao;
        pendentes = [...pendentes, ...hoje.erros.map((e) => String(e.campo ?? e.codigo))];
      }
      // O que veio por uma versão antiga e a de hoje não aceita fica para revisar, até alguém corrigir.
      const suspeitos = [...(antes?.revisar ?? []), ...(feita.numero === atual.numero ? [] : Object.keys(c.valores ?? {}))];
      pendentes = [...pendentes, ...foraDaRegra(atual.documento, valores, suspeitos)];
      muda = { valores, revisar: [...new Set(pendentes)] };
    }

    if (c.acao === 'confirmar') {
      // Foto que ainda está num aparelho: confirmar agora faria a chegada dela ser recusada. Abrir e salvar dispensa a espera.
      const semChegar = camposDeFoto(def).map((x) => x.id).filter((id) => antes?.revisar?.includes(id) && iguais(valores[id] ?? null, antes.valores[id] ?? null));
      if (semChegar.length) muda.revisar = [...new Set([...(muda.revisar ?? []), ...semChegar])];
      if ((muda.revisar ?? []).length) throw new RecusaDoStudio('falta_revisar', 'complete o registro antes de confirmar', { revisar: muda.revisar });
      muda.situacao = pedeAprovacao ? 'aguardando_aprovacao' : 'confirmado';
      muda.motivo = null;
    }
    if (c.acao === 'passar') {
      // Vale sempre a definição de hoje: quem passou sem internet pode ter perdido o direito, ou a passagem, antes de subir.
      const p = passarDeEtapa(atual.documento, { situacao: String(antes?.situacao), valores }, c.etapa, { acoes: acesso.acoesDoModulo(d.id), grupos, hoje: acesso.hoje(c.empresa_id, quando), fuso: acesso.fuso?.(c.empresa_id), agora: quando, usuario: acesso.usuario });
      if (p.ok !== true) throw new RecusaDoStudio(p.codigo, p.mensagem, p.detalhes, p.codigo === 'sem_permissao_etapa' ? 'proibido' : 'conflito');
      ({ valores, avisos } = p);
      muda = { valores };
    }
    if (c.acao === 'aprovar') muda = { situacao: 'confirmado', motivo: null };
    if (c.acao === 'recusar') muda = { situacao: 'recusado', motivo: exigirMotivo(c.motivo) };
    if (c.acao === 'cancelar') muda = { situacao: 'cancelado', motivo: exigirMotivo(c.motivo) };
    if (c.acao === 'excluir') muda = { excluido_em: agora };

    const numero = antes?.numero ?? (await a.proximoNumero(`studio:${d.id}:${c.ambiente}:${c.empresa_id}`));
    const doc = atual.documento;
    if (muda.valores) Object.assign(muda, { titulo: tituloDoRegistro(doc, valores, numero), busca: buscaDoRegistro(doc, valores, numero), indice: indiceDoRegistro(doc, valores), ...(mexeNosValores ? { versao_atual: atual.numero } : {}), versao_indice: atual.numero });

    /** @type {LinhaDoRegistro} */
    const depois = /** @type {any} */ ({
      ...(antes ?? {
        id: c.registro_id, empresa_id: c.empresa_id, definicao_id: d.id, ambiente: c.ambiente, numero, versao_criacao: feita.numero, situacao: 'aberto', revisar: [], motivo: null,
        criado_por: acesso.usuario.id, criado_em: quando, excluido_em: null,
      }), ...muda, ...autor, versao: (antes?.versao ?? 0) + 1,
    });
    if (!antes) await a.criarRegistro(depois);
    else if (!(await a.alterarRegistro(antes.id, antes.versao, { ...muda, ...autor, versao: depois.versao }))) throw new RecusaDoStudio('registro_desatualizado', 'este registro foi mudado por outra pessoa', {}, 'conflito');
    for (const f of novos) await a.criarArquivo(f);

    if (depois.situacao === 'confirmado' && antes?.situacao !== 'confirmado') {
      // O dia da confirmação é o do aparelho: o que se confirmou ontem sem internet é de ontem.
      const dia = acesso.hoje(c.empresa_id, quando);
      for (const p of pedidosDeIntegracao(doc, depois.valores, { hoje: dia })) {
        // Nada é lançado daqui: com o destino ligado, fica um lançamento pronto, que só uma pessoa confirma. Teste é sempre simulado.
        const deVerdade = depois.ambiente === 'real' && Boolean(a.proporEfeito) && porta.efeitoLigado?.(p.tipo) === true;
        exigirPedidoInteiro(doc, porta.catalogo.integracoes[p.tipo], p, deVerdade);
        // Sem nenhum item não há o que lançar.
        if (p.pedido.itens?.length === 0) continue;
        const chave = `${depois.id}:${p.integracao_id}:${depois.versao}`;
        if (deVerdade) await a.proporEfeito?.({ chave, tipo: p.tipo, pedido: p.pedido, unidades: p.unidades, campos: p.campos, registro: depois, modulo: { id: d.id, nome: doc.nome, documento: doc }, hoje: dia });
        else await a.criarEfeito({ chave, registro_id: depois.id, integracao_id: p.integracao_id, tipo: p.tipo, modo: 'simulado', estado: 'simulado', pedido: p.pedido, criado_em: agora });
      }
    }
    if (c.acao === 'cancelar') {
      /** @type {Array<{ tipo: string, impede: string }>} */ const presos = [];
      for (const e of await a.efeitosDoRegistro(depois.id)) {
        if (e.estado === 'desfeito' && e.modo !== 'proposta') continue;
        const { impede } = e.modo === 'proposta' && a.desfazerProposta ? await a.desfazerProposta(e) : { impede: await a.desfazerEfeito(e.chave) };
        if (impede) presos.push({ tipo: e.tipo, impede });
      }
      // O que já entrou no destino se desfaz lá primeiro: cancelar aqui deixaria os dois contando histórias diferentes.
      if (presos.length) throw new RecusaDoStudio('efeito_lancado', presos.map((x) => x.impede).join('; '), { integracao: presos[0].tipo }, 'conflito');
    }

    const mudou = camposVivos(doc).filter((x) => !iguais(antes?.valores[x.id], depois.valores[x.id])).map((x) => x.id);
    const fato = c.acao === 'confirmar' && depois.situacao === 'aguardando_aprovacao' ? 'pedir_aprovacao' : c.acao;
    await a.anotar({
      acao: EVENTOS_DO_STUDIO[fato], entidade: ENTIDADE_DO_REGISTRO, id: depois.id,
      antes: antes ? { situacao: antes.situacao, versao: antes.versao, valores: recorte(antes.valores, mudou) } : undefined,
      depois: {
        // O que foi feito sem internet chega depois: a trilha guarda as duas horas.
        ...(Date.parse(agora) - Date.parse(quando) >= CHEGOU_DEPOIS_MS ? { feito_em: new Date(quando).toISOString() } : {}),
        modulo: d.id, ambiente: depois.ambiente, situacao: depois.situacao, versao: depois.versao, versao_definicao: feita.numero, valores: recorte(depois.valores, mudou), motivo: depois.motivo, aparelho: c.aparelho ?? null, aplicativo: c.aplicativo_id ?? null, feito_por: c.usuario_no_aparelho ?? null,
      },
    });
    return { registro_id: depois.id, versao: depois.versao, avisos };
  };

  return Object.freeze({
    /** @param {any} quem @param {Comando} c */
    executar: (quem, c) => porta.transacao(quem, async (a, acesso) => {
      const { operation_id, ...conteudo } = c;
      // O recibo guarda só o que aconteceu, nunca valores: num celular dividido, quem reenvia pode ser outra pessoa.
      const { repetido, resposta } = await a.umaVezSo('studio.registro', operation_id, conteudo, () => fazer(acesso, c, a));
      const { atual, grupos } = await abrir(acesso, a, c.modulo_id, c.empresa_id, c.ambiente, 'visualizar');
      const r = /** @type {LinhaDoRegistro} */ (await a.lerRegistro(resposta.registro_id));
      // Quem reenvia pode ver menos do que quem fez: cada um recebe só os avisos que são dele.
      return { registro: await paraFora(a, atual.documento, r, grupos), versao: resposta.versao, avisos: repetido ? resposta.avisos.filter((/** @type {any} */ x) => avisoParaQuem(atual.documento, x, grupos)) : resposta.avisos, repetido };
    }),

    /** Uma página da lista; `com_totais` soma o filtro inteiro, não só a página. @param {any} quem @param {Onde & import('../consulta.js').PedidoDeConsulta & { limite?: number, cursor?: string|null }} p */
    listar: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const def = atual.documento;
      const r = prepararConsulta(def, grupos, p);
      if (r.ok !== true) throw new RecusaDoStudio('filtro_invalido', r.mensagem, { campo: r.campo });
      const { palavras, filtros, ordem, totais } = r.consulta;
      const velhas = palavras.length || filtros.length || ordem.coluna || totais.length ? await indicesVelhos(a, p.modulo_id, p.ambiente, atual) : [];
      // A busca guardada numa versão antiga pode ter o que hoje é restrito: até ser refeita, a palavra não a alcança.
      const onde = { definicao_id: p.modulo_id, ambiente: p.ambiente, empresa_id: p.empresa_id, sem_busca_em: palavras.length ? velhas : [] };
      const { registros, proximo } = await a.listarRegistros({ ...onde, consulta: r.consulta, limite: Math.min(p.limite ?? 50, LIMITES.registrosPorPagina), cursor: p.cursor ?? null });
      const soma = p.com_totais ? await a.somarRegistros({ ...onde, consulta: r.consulta }) : null;
      return { registros: await todosParaFora(a, def, registros, grupos), proximo, versao_definicao: atual.numero, indice_atrasado: velhas.length > 0, ...(soma ?? {}) };
    }),

    /** @param {any} quem @param {Onde & { registro_id: string }} p */
    ler: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const linha = await lerVivo(a, p);
      // O pedido guardado cita também o campo que foi retirado depois: a restrição dele continua valendo enquanto o registro tem o valor.
      const veTudo = atual.documento.campos.every((/** @type {any} */ x) => podeVerCampo(x, grupos) || (x.aposentado === true && vazio(linha.valores[x.id])));
      const autor = await a.lerCadastro('usuario', linha.criado_por, p.empresa_id, { so_nome: true });
      return { registro: await paraFora(a, atual.documento, linha, grupos), lancado_por: autor?.rotulo ?? null, efeitos: veTudo ? await a.efeitosDoRegistro(linha.id) : [] };
    }),

    /**
     * O que aconteceu com o registro, do mais novo para o mais antigo, só com os campos que esta pessoa vê HOJE. Uma mudança em
     * campo que ela não vê aparece sem detalhe, igual à de quem salvou sem mudar nada.
     * @param {any} quem @param {Onde & { registro_id: string, cursor?: string|null, limite?: number }} p
     * @returns {Promise<{ passos: Passo[], proximo: string|null }>}
     */
    historico: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const linha = await lerVivo(a, p);
      const { linhas, proximo } = await a.trilhaDoRegistro(linha.id, { entidade: ENTIDADE_DO_REGISTRO, cursor: p.cursor ?? null, limite: Math.min(p.limite ?? 30, 100) });
      const deHoje = await comNomesDeHoje(a, atual.documento, linha.ambiente, linhas.flatMap((l) => [l.antes?.valores, l.depois?.valores]));
      return {
        passos: linhas.map(({ id, acao, quem: autor, em, antes, depois }, i) => {
          const feito = oQueFoiFeito(acao, antes?.situacao);
          return { id, feito, quem: autor, em, feito_em: depois?.feito_em ?? null, motivo: ['recusar', 'cancelar'].includes(feito) ? depois?.motivo ?? null : null, mudancas: feito === 'criar' ? [] : mudancasVisiveis(atual.documento, deHoje[2 * i] ?? undefined, deHoje[2 * i + 1] ?? undefined, grupos) };
        }),
        proximo,
      };
    }),

    /** Uma foto ou um documento do registro, para quem vê o campo dele; `nome`: com que se baixa. @param {any} quem @param {Onde & { registro_id: string, arquivo_id: string }} p */
    arquivo: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const linha = await lerVivo(a, p);
      const f = await a.lerArquivo(p.arquivo_id);
      const campo = f && campoDe(atual.documento, f.campo_id);
      if (!f || f.registro_id !== linha.id || !campo || !podeVerCampo(campo, grupos)) naoAchei('o arquivo');
      const { id, mime, tamanho, conteudo } = /** @type {any} */ (f);
      const citado = linha.valores[/** @type {any} */ (campo).id]?.find?.((/** @type {any} */ x) => x?.arquivo_id === id);
      return { id, mime, tamanho, conteudo, nome: nomeDoArquivo(citado?.nome, mime) };
    }),

    /**
     * Os itens de um campo de cadastro que esta pessoa pode escolher; `campo_id` de item de lista vem como `lista.campo`.
     * É também o que o aparelho guarda para preencher sem internet.
     * @param {any} quem @param {Onde & { campo_id: string, busca?: string }} p
     */
    opcoes: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { def, campo, grupos } = await campoDeCadastro(a, acesso, p);
      const alvo = String(campo.alvo);
      if (!alvo.startsWith('modulo:')) return a.listarCadastro(alvo, p.empresa_id, { so_nome: campo.so_nome === true, busca: p.busca, limite: LIMITES.opcoesDoCadastro });
      if (!acesso.acoesDoModulo(alvo.slice(7)).includes('visualizar')) return { itens: [], completo: true };
      const consulta = { palavras: /** @type {any} */ (prepararConsulta(def, grupos, { busca: p.busca })).consulta.palavras, situacoes: [], filtros: [], ordem: /** @type {const} */ ({ campo: 'numero', coluna: null, direcao: 'desc' }), totais: [] };
      const doc = await emVigor(a, alvo.slice(7), p.ambiente);
      if (!doc) return { itens: [], completo: true };
      const outro = await a.lerDefinicao(alvo.slice(7));
      const numero = /** @type {number} */ (p.ambiente === 'teste' ? outro?.versao_teste : outro?.versao_real);
      const sem_busca_em = consulta.palavras.length ? await indicesVelhos(a, alvo.slice(7), p.ambiente, { numero, documento: doc }) : [];
      const r = await a.listarRegistros({ definicao_id: alvo.slice(7), ambiente: p.ambiente, empresa_id: p.empresa_id, sem_busca_em, consulta, limite: LIMITES.opcoesDoCadastro, cursor: null });
      return { itens: r.registros.map((x) => ({ id: x.id, rotulo: tituloDoRegistro(doc, x.valores, x.numero), ativo: x.situacao !== 'cancelado', dados: {}, listas: {} })), completo: r.proximo === null };
    }),

    /**
     * O que mudou desde a marca do aparelho, em páginas: é como a lista do celular se mantém sem baixar tudo de novo. O
     * recorte é o da definição (dias, só os meus); o que ainda depende de alguém vem sempre.
     * `tudo` é a saída de emergência do aparelho que não conseguiu andar pelas páginas: os mil mais recentes de uma vez.
     * @param {any} quem @param {Onde & { desde?: string, cursor?: string, limite?: number, tudo?: boolean }} p
     */
    mudancas: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const agora = porta.agora();
      const recorte = recorteDoAparelho(atual.documento, p, acesso, agora);
      if (p.tudo) return { agora, itens: await todosParaFora(a, atual.documento, (await a.mudancasDosRegistros({ ...recorte, maximo: 1000, desde: null, cursor: null, limite: 1000 })).registros, grupos), excluidos: [], proximo: null, recarregar: false };
      const r = await a.mudancasDosRegistros({ ...recorte, desde: p.desde ?? null, cursor: p.cursor ?? null, limite: Math.min(p.limite ?? 500, 500) });
      return { agora, itens: await todosParaFora(a, atual.documento, r.registros, grupos), excluidos: r.excluidos, proximo: r.proximo, recarregar: false };
    }),

    /** Dos que o aparelho guarda, os que não deve mais guardar. @param {any} quem @param {Onde & { ids: string[] }} p */
    conferir: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const ficam = new Set(await a.registrosNoRecorte({ ...recorteDoAparelho(atual.documento, p, acesso, porta.agora()), ids: p.ids }));
      return { ausentes: p.ids.filter((id) => !ficam.has(id)) };
    }),

    /**
     * Refaz título, busca e filtros dos registros gravados numa versão que os montava de outro jeito, um lote por vez.
     * Depois de publicar uma versão com filtro novo, chama-se até `faltam` chegar a zero; repetir não estraga nada.
     * @param {any} quem @param {{ id: string, limite?: number }} p
     */
    refazerIndice: (quem, { id, limite = 300 }) => porta.transacao(quem, async (a, acesso) => {
      if (!acesso.construtor.includes('publicar')) negarAcao();
      const d = await a.lerDefinicao(id);
      if (!d || d.tipo !== 'modulo') naoAchei('o módulo');
      let feitos = 0;
      let faltam = 0;
      for (const ambiente of /** @type {const} */ (['teste', 'real'])) {
        const numero = ambiente === 'teste' ? d?.versao_teste : d?.versao_real;
        if (!numero) continue;
        const [atual] = await a.lerVersoes([{ definicao_id: id, numero }]);
        const doc = atual?.documento;
        const velhas = atual ? await indicesVelhos(a, id, ambiente, atual) : [];
        if (!velhas.length) continue;
        const lote = await a.registrosPorVersao(id, ambiente, velhas, limite - feitos);
        for (const r of lote.registros) await a.guardarIndice(r.id, r.versao, { titulo: tituloDoRegistro(doc, r.valores, r.numero), busca: buscaDoRegistro(doc, r.valores, r.numero), indice: indiceDoRegistro(doc, r.valores), versao_indice: numero });
        feitos += lote.registros.length;
        faltam += lote.quantos - lote.registros.length;
      }
      return { feitos, faltam };
    }),
  });
};

/**
 * O pedido tem tudo o que o outro módulo precisa? A recusa diz o campo e, na lista, qual item.
 * @param {any} doc @param {import('../catalogo.js').IntegracaoDeclarada|undefined} decl @param {ReturnType<typeof pedidosDeIntegracao>[number]} p @param {boolean} deVerdade
 */
const exigirPedidoInteiro = (doc, decl, p, deVerdade) => {
  if (!decl) throw new RecusaDoStudio('integracao_incompleta', `"${p.tipo}" não existe mais neste sistema`);
  /** @type {string[]} */ const falta = [];
  const liga = doc.integracoes.find((/** @type {any} */ i) => i.id === p.integracao_id)?.liga ?? {};
  const lista = campoDe(doc, p.lista);
  const { itens = [], ...cabecalho } = p.pedido;
  for (const [k, x] of Object.entries(decl.parametros)) {
    const doItem = liga[k]?.itens !== undefined;
    const rotulo = campoDe(doItem ? lista : doc, liga[k]?.campo)?.rotulo ?? x.nome;
    (doItem ? itens : [cabecalho]).forEach((/** @type {Record<string, any>} */ de, /** @type {number} */ i) => {
      const onde = doItem ? ` no item ${i + 1} de "${lista?.rotulo}"` : '';
      if (vazio(de[k])) { if (x.obrigatorio || (deVerdade && x.para_lancar)) falta.push(`${x.nome}${onde}`); return; }
      if (x.positivo && decimal.comparar(decimal.lerDecimal(de[k]), decimal.ZERO) <= 0) throw new RecusaDoStudio('integracao_sem_valor', `"${rotulo}"${onde} precisa ser maior que zero para "${decl.nome}"`);
    });
  }
  if (falta.length) throw new RecusaDoStudio('integracao_incompleta', `falta ${falta.slice(0, 3).join(', ')} para ${decl.nome}`);
  if (decl.maximo_de_itens && itens.length > decl.maximo_de_itens) throw new RecusaDoStudio('integracao_com_itens_demais', `"${decl.nome}" aceita até ${decl.maximo_de_itens} itens por vez, e "${lista?.rotulo}" tem ${itens.length}; divida em mais de um registro`);
};

/** O aviso guardado no recibo serve para quem o lê agora? O de uma regra segue os campos dela; os outros, o campo que citam. @param {any} def @param {any} aviso @param {import('../acesso.js').GruposDaPessoa} grupos */
const avisoParaQuem = (def, aviso, grupos) => {
  if (grupos === null) return true;
  if (!String(aviso.codigo).startsWith('regra:')) return podeVerCampo(campoDe(def, aviso.campo) ?? {}, grupos);
  const regra = (def.regras ?? []).find((/** @type {any} */ r) => `regra:${r.id}` === aviso.codigo);
  return Boolean(regra) && avisoServe(def, motorDe(camposVivos(def)), regra.quando, grupos);
};
/** @param {Armazem} a @param {Onde & { registro_id: string }} p */
export const lerVivo = async (a, p) => {
  const r = await a.lerRegistro(p.registro_id);
  if (!r || r.excluido_em || r.definicao_id !== p.modulo_id || r.empresa_id !== p.empresa_id || r.ambiente !== p.ambiente) naoAchei('o registro');
  return /** @type {LinhaDoRegistro} */ (r);
};

/** @param {any} def @param {Onde} p @param {Acesso} acesso @param {string} agora */
const recorteDoAparelho = (def, p, acesso, agora) => {
  const { consultar, dados } = politicaOffline(def);
  return {
    definicao_id: p.modulo_id, empresa_id: p.empresa_id, ambiente: p.ambiente, nenhum: !consultar,
    mexido_desde: dados.dias === null ? null : new Date(Date.parse(agora) - dados.dias * 86_400_000).toISOString(),
    pendentes: def.fluxo?.confirmacao === true ? ['aberto', 'recusado', 'aguardando_aprovacao'] : ['recusado', 'aguardando_aprovacao'],
    criado_por: dados.recorte === 'usuario' ? acesso.usuario.id : null, maximo: LIMITES.registrosNoAparelho,
  };
};

/** @param {unknown} motivo */
const exigirMotivo = (motivo) => {
  const m = cortar(String(motivo ?? '').trim(), 300);
  if (!textoLimpo(m)) throw new RecusaDoStudio('motivo_invalido', 'o motivo tem um caractere que não é aceito');
  if (!m) throw new RecusaDoStudio('falta_motivo', 'escreva o motivo');
  return m;
};
/** O fato gravado → o que a pessoa fez. Confirmar direto e aprovar gravam o mesmo fato: quem os separa é a situação de antes. @param {string} fato @param {string} [antes] */
const oQueFoiFeito = (fato, antes) => {
  const feito = Object.entries(EVENTOS_DO_STUDIO).find(([, e]) => e === fato)?.[0] ?? 'alterar';
  return feito === 'confirmar' && antes === 'aguardando_aprovacao' ? 'aprovar' : feito;
};
/**
 * O valor ainda diz o que era? A trilha troca documento e segredo por uma marca, que num número ou numa data não se lê.
 * @param {Record<string, any>} c @param {any} v
 */
const legivel = (c, v) => vazio(v) || (v !== '[removido]' && (campoAutomatico(c) ? !['numero', 'sequencia'].includes(String(tipoDe(c.tipo)?.base)) || /^-?\d+(\.\d+)?$/.test(String(v)) : lerValor(c, v, v).ok));
/** @param {any} def @param {Record<string, any>|undefined} antes @param {Record<string, any>|undefined} depois @param {import('../acesso.js').GruposDaPessoa} grupos */
const mudancasVisiveis = (def, antes = {}, depois = {}, grupos) => (def.campos ?? []).filter((/** @type {any} */ c) => (Object.hasOwn(depois, c.id) || Object.hasOwn(antes, c.id)) && podeVerCampo(c, grupos) && !iguais(antes[c.id] ?? null, depois[c.id] ?? null))
  .map((/** @type {any} */ c) => (legivel(c, antes[c.id]) && legivel(c, depois[c.id]) ? { campo: c.id, de: antes[c.id] ?? null, para: depois[c.id] ?? null } : { campo: c.id, de: null, para: null, sem_valor: /** @type {const} */ (true) }));
/** @param {Record<string, any>} valores @param {string[]} ids */
const recorte = (valores, ids) => Object.fromEntries(ids.map((id) => [id, valores?.[id] ?? null]));
