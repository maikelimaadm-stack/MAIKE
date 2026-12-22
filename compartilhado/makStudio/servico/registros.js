/**
 * MAK Studio — serviço dos registros: um comando só para criar, alterar, confirmar, aprovar, recusar, cancelar e excluir.
 *
 * O comando nasce no aparelho (com ou sem internet) com um código próprio e com a versão da definição em que foi feito.
 * Aqui ele é conferido contra ESSA versão; se a definição já mudou, o registro é aceito e fica marcado para revisão no
 * que faltar, em vez de se perder. Repetir o mesmo comando devolve a mesma resposta, sem gravar de novo.
 */

import { podeVerCampo, valoresVisiveis } from '../acesso.js';
import { LIMITES, iguais } from '../constantes.js';
import { prepararConsulta } from '../consulta.js';
import { campoDe, camposVivos, politicaOffline } from '../definicao.js';
import { EVENTOS_DO_STUDIO } from '../fonte.js';
import { assinaturaDoIndice, buscaDoRegistro, foraDaRegra, indiceDoRegistro, mudancasSemPermissao, pedidosDeIntegracao, prepararRegistro, tituloDoRegistro } from '../registro.js';
import { PERMISSAO_DA_ACAO, SITUACOES_DA_ACAO } from '../tela.js';
import { tipoDe, vazio } from '../tipos.js';
import { recebe } from './definicoes.js';
import { RecusaDoStudio, naoAchei, negarAcao } from './porta.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./porta.js').LinhaDoRegistro} LinhaDoRegistro */
/**
 * @typedef {{
 *   operation_id: string, acao: 'criar'|'alterar'|'confirmar'|'aprovar'|'recusar'|'cancelar'|'excluir', modulo_id: string, versao_definicao: number,
 *   empresa_id: string, ambiente: 'teste'|'real', registro_id: string, versao_registro?: number, valores?: Record<string, any>, motivo?: string,
 *   criado_no_aparelho?: string, aparelho?: string, aplicativo_id?: string, usuario_no_aparelho?: string,
 *   arquivos?: Array<{ arquivo_id: string, mime: string, conteudo: string }>,
 * }} Comando
 */

/** Onde ficam os registros na trilha do sistema: um nome só para todos os módulos. */
export const ENTIDADE_DO_REGISTRO = 'RegistroStudio';
/** @typedef {{ modulo_id: string, empresa_id: string, ambiente: 'teste'|'real' }} Onde */

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeRegistros = (porta) => {
  /** @param {any} def @param {LinhaDoRegistro} r @param {import('../acesso.js').GruposDaPessoa} grupos */
  const paraFora = (def, r, grupos) => {
    const resto = Object.fromEntries(Object.entries(r).filter(([k]) => !['busca', 'indice', 'versao_indice'].includes(k)));
    // O título guardado é o da versão em que foi gravado: sai sempre o de hoje, que não tem campo restrito.
    return { .../** @type {LinhaDoRegistro} */ (resto), titulo: tituloDoRegistro(def, r.valores, r.numero), valores: valoresVisiveis(def, r.valores, grupos), revisar: r.revisar.filter((id) => podeVerCampo(campoDe(def, id) ?? {}, grupos)) };
  };

  /** O documento que vale agora num módulo citado por outro. @param {Armazem} a @param {string} id @param {string} ambiente */
  const emVigor = async (a, id, ambiente) => {
    const d = await a.lerDefinicao(id);
    const numero = ambiente === 'teste' ? d?.versao_teste : d?.versao_real;
    return numero ? (await a.lerVersoes([{ definicao_id: id, numero }]))[0]?.documento ?? null : null;
  };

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
   * Relê no sistema cada cadastro citado, também dentro dos itens: existe, a pessoa pode ver, e o que se copia é o valor
   * de hoje. O que já estava gravado e não mudou continua valendo, mesmo que o cadastro tenha saído do alcance dela.
   * @param {any} def @param {Record<string, any>} entrada @param {Record<string, any>} antes @param {Acesso} acesso @param {Armazem} a @param {string} empresaId @param {string} ambiente
   */
  const lerVinculos = async (def, entrada, antes, acesso, a, empresaId, ambiente) => {
    /** @type {Record<string, any>} */ const valores = { ...entrada };
    /** @type {Record<string, any>} */ const copias = {};
    /** @type {any[]} */ const avisos = [];
    /** @type {Map<string, any>} */ const lidos = new Map();
    /** @param {Record<string, any>} campo @param {string} id */
    const achar = async (campo, id) => {
      const alvo = String(campo.alvo);
      const chave = `${alvo}:${id}:${campo.so_nome === true}`;
      if (!lidos.has(chave)) {
        if (alvo.startsWith('modulo:')) {
          const r = await a.lerRegistro(id);
          const doc = r && r.definicao_id === alvo.slice(7) && r.empresa_id === empresaId && r.ambiente === ambiente && !r.excluido_em && acesso.acoesDoModulo(r.definicao_id).includes('visualizar') ? await emVigor(a, r.definicao_id, ambiente) : null;
          lidos.set(chave, r && doc ? { id: r.id, rotulo: tituloDoRegistro(doc, r.valores, r.numero), dados: {} } : null);
        } else {
          // A própria pessoa sempre pode se pôr como responsável, mesmo sem ver a lista de usuários.
          const euMesmo = alvo === 'usuario' && id === acesso.usuario.id ? { id, rotulo: acesso.usuario.rotulo, dados: {} } : null;
          lidos.set(chave, (await a.lerCadastro(alvo, id, empresaId, { so_nome: campo.so_nome === true })) ?? euMesmo);
        }
      }
      return lidos.get(chave);
    };
    /** @param {Record<string, any>} campo @param {any} v @param {any} anterior @param {Record<string, any>} onde */
    const um = async (campo, v, anterior, onde) => {
      if (!v || typeof v.id !== 'string') return v;
      const ja = (Array.isArray(anterior) ? anterior : [anterior]).find((/** @type {any} */ x) => x?.id === v.id);
      const c = await achar(campo, v.id);
      if (!c && ja) return ja;
      if (!c) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo}: este cadastro não existe ou não está liberado para você`, { erros: [{ ...onde, codigo: 'vinculo', mensagem: 'cadastro não encontrado' }] });
      if (c.ativo === false && !ja) avisos.push({ ...onde, codigo: 'inativo', mensagem: `${campo.rotulo}: "${c.rotulo}" está inativo no cadastro` });
      return { id: c.id, rotulo: c.rotulo };
    };
    /** @param {Record<string, any>} campo @param {any} v @param {any} anterior @param {Record<string, any>} onde */
    const doCampo = async (campo, v, anterior, onde) => {
      if (campo.multiplo !== true || !Array.isArray(v)) return um(campo, v, anterior, onde);
      const saida = [];
      for (const x of v.slice(0, LIMITES.linhas + 1)) saida.push(await um(campo, x, anterior, onde));
      return saida;
    };
    for (const campo of camposVivos(def)) {
      const v = entrada[campo.id];
      if (vazio(v)) continue;
      if (campo.tipo === 'vinculo') valores[campo.id] = await doCampo(campo, v, antes[campo.id], { campo: campo.id });
      const doItem = campo.tipo === 'subtabela' ? (campo.campos ?? []).filter((/** @type {any} */ f) => f.tipo === 'vinculo' && f.aposentado !== true) : [];
      if (!doItem.length || !Array.isArray(v)) continue;
      valores[campo.id] = [];
      for (const l of v.slice(0, LIMITES.linhas + 1)) {
        const antiga = (Array.isArray(antes[campo.id]) ? antes[campo.id] : []).find((/** @type {any} */ x) => x.linha_id === l?.linha_id);
        const novos = { ...(l?.valores ?? {}) };
        for (const f of doItem) if (!vazio(novos[f.id])) novos[f.id] = await doCampo(f, novos[f.id], antiga?.valores?.[f.id], { campo: campo.id, linha: l?.linha_id, item: f.id });
        valores[campo.id].push({ ...l, valores: novos });
      }
    }
    const escolhidoEm = async (/** @type {string} */ id) => { const v = valores[id] ?? (Object.hasOwn(entrada, id) ? null : antes[id]); return v && !Array.isArray(v) ? achar({ ...campoDe(def, id), so_nome: campoDe(def, id).so_nome === true }, v.id) : null; };
    for (const campo of camposVivos(def)) {
      const origem = campo.copiado_de?.vinculo;
      if (origem && Object.hasOwn(entrada, origem)) {
        const c = await escolhidoEm(origem);
        // O mesmo cadastro, que saiu do alcance da pessoa: a cópia fica como estava.
        const mesmo = !c && valores[origem]?.id !== undefined && valores[origem].id === antes[origem]?.id;
        copias[campo.id] = mesmo ? antes[campo.id] ?? null : c?.dados?.[campo.copiado_de.dado] ?? null;
      }
      const r = campo.restrito_por;
      // Mudar a máquina também confere o combustível que já estava escolhido.
      if (!r || !(Object.hasOwn(entrada, campo.id) || Object.hasOwn(entrada, r.vinculo))) continue;
      const escolhido = Object.hasOwn(entrada, campo.id) ? valores[campo.id] : antes[campo.id];
      if (vazio(escolhido)) continue;
      const c = await escolhidoEm(r.vinculo);
      const aceitos = c?.listas?.[r.lista];
      const ids = (Array.isArray(escolhido) ? escolhido : [escolhido]).map((/** @type {any} */ v) => v.id);
      if (aceitos && ids.some((/** @type {string} */ id) => !aceitos.includes(id))) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo} não serve para ${c.rotulo}`, { erros: [{ campo: campo.id, codigo: 'fora_da_lista', mensagem: 'não é aceito pelo cadastro escolhido' }] });
    }
    return { valores, copias, avisos };
  };

  /** @param {Acesso} acesso @param {Armazem} a @param {string} moduloId @param {string} empresaId @param {'teste'|'real'} ambiente @param {string} permissao */
  const abrir = async (acesso, a, moduloId, empresaId, ambiente, permissao) => {
    const d = await a.lerDefinicao(moduloId);
    if (!d || d.tipo !== 'modulo') naoAchei('o módulo');
    const linha = /** @type {import('./porta.js').LinhaDaDefinicao} */ (d);
    if (!recebe(linha, acesso, empresaId, ambiente)) throw new RecusaDoStudio('modulo_indisponivel', `"${linha.nome}" não está disponível para você nesta empresa`, {}, 'proibido');
    const acoes = acesso.acoesDoModulo(moduloId);
    if (!acoes.includes('visualizar') || !acoes.includes(permissao)) negarAcao();
    const [atual] = await a.lerVersoes([{ definicao_id: moduloId, numero: /** @type {number} */ (ambiente === 'teste' ? linha.versao_teste : linha.versao_real) }]);
    return { d: linha, atual: atual ?? naoAchei('a versão'), grupos: acesso.gruposDoModulo(moduloId) };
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
        const dono = await a.donoDoArquivo(f.arquivo_id);
        if (dono) { if (dono !== c.registro_id) naoAchei('o arquivo'); continue; }
        const x = vieram.get(f.arquivo_id);
        const mime = x ? tipoDoConteudo(x.conteudo) : null;
        const tamanho = x ? Math.floor((x.conteudo.replace(/=+$/, '').length * 3) / 4) : 0;
        if (!x || mime !== f.mime || tamanho !== f.tamanho) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo}: a foto não chegou inteira`, { erros: [{ campo: campo.id, codigo: 'arquivo', mensagem: 'a foto não chegou inteira' }] });
        novos.push({ id: f.arquivo_id, registro_id: c.registro_id, campo_id: campo.id, mime, tamanho, conteudo: x.conteudo });
      }
    }
    return novos;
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
      if (c.versao_registro !== r.versao) throw new RecusaDoStudio('registro_desatualizado', 'este registro foi mudado por outra pessoa', { atual: paraFora(atual.documento, r, grupos), versao: r.versao }, 'conflito');
    }
    if (['confirmar', 'aprovar', 'recusar', 'cancelar'].includes(c.acao) && def.fluxo?.confirmacao !== true) throw new RecusaDoStudio('sem_confirmacao', 'este módulo não tem confirmação');

    /** @type {any[]} */ let avisos = [];
    /** @type {any[]} */ let novos = [];
    /** @type {Partial<LinhaDoRegistro>} */ let muda = {};
    const mexeNosValores = ['criar', 'alterar', 'confirmar'].includes(c.acao);
    let valores = antes?.valores ?? {};
    let pedeAprovacao = false;

    if (mexeNosValores) {
      // Citar uma versão antiga não abre um campo que a de hoje restringe.
      const negados = feita.numero === atual.numero ? [] : mudancasSemPermissao(atual.documento, c.valores ?? {}, antes ? valores : null, grupos);
      if (negados.length) throw new RecusaDoStudio('registro_invalido', negados[0].mensagem, { erros: negados });
      const { valores: entrada, copias, avisos: dosCadastros } = await lerVinculos(def, c.valores ?? {}, valores, acesso, a, c.empresa_id, c.ambiente);
      // A hora do registro é a do aparelho quando ela veio: feito sem internet ontem, a data padrão é ontem.
      const ctx = { grupos, anteriores: antes ? valores : null, hoje: acesso.hoje(c.empresa_id, quando), agora: quando, usuario: acesso.usuario, copias };
      const r = prepararRegistro(def, entrada, ctx);
      if (!r.ok) throw new RecusaDoStudio('registro_invalido', r.erros[0].mensagem, { erros: r.erros });
      ({ valores, pedeAprovacao } = r);
      avisos = [...r.avisos, ...dosCadastros];
      novos = await arquivosNovos(def, valores, c, a);
      let pendentes = r.pendencias.map((p) => String(p.campo));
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
      if ((muda.revisar ?? []).length) throw new RecusaDoStudio('falta_revisar', 'complete o registro antes de confirmar', { revisar: muda.revisar });
      muda.situacao = pedeAprovacao ? 'aguardando_aprovacao' : 'confirmado';
      muda.motivo = null;
    }
    if (c.acao === 'aprovar') muda = { situacao: 'confirmado', motivo: null };
    if (c.acao === 'recusar') muda = { situacao: 'recusado', motivo: exigirMotivo(c.motivo) };
    if (c.acao === 'cancelar') muda = { situacao: 'cancelado', motivo: exigirMotivo(c.motivo) };
    if (c.acao === 'excluir') muda = { excluido_em: agora };

    const numero = antes?.numero ?? (await a.proximoNumero(`studio:${d.id}:${c.ambiente}:${c.empresa_id}`));
    const doc = atual.documento;
    if (mexeNosValores) Object.assign(muda, { titulo: tituloDoRegistro(doc, valores, numero), busca: buscaDoRegistro(doc, valores, numero), indice: indiceDoRegistro(doc, valores), versao_atual: atual.numero, versao_indice: atual.numero });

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
      for (const p of pedidosDeIntegracao(doc, depois.valores, { hoje: acesso.hoje(c.empresa_id, agora) })) {
        const decl = porta.catalogo.integracoes[p.tipo];
        const falta = Object.entries(decl?.parametros ?? {}).filter(([k, x]) => x.obrigatorio && vazio(p.pedido[k])).map(([, x]) => x.nome);
        if (!decl || falta.length) throw new RecusaDoStudio('integracao_incompleta', `falta ${falta.join(', ')} para ${decl?.nome ?? p.tipo}`);
        await a.criarEfeito({ chave: `${depois.id}:${p.integracao_id}:${depois.versao}`, registro_id: depois.id, integracao_id: p.integracao_id, tipo: p.tipo, modo: 'simulado', estado: 'simulado', pedido: p.pedido, criado_em: agora });
      }
    }
    if (c.acao === 'cancelar') for (const e of await a.efeitosDoRegistro(depois.id)) if (e.estado !== 'desfeito') await a.desfazerEfeito(e.chave);

    const mudou = camposVivos(doc).filter((x) => !iguais(antes?.valores[x.id], depois.valores[x.id])).map((x) => x.id);
    const fato = c.acao === 'confirmar' && depois.situacao === 'aguardando_aprovacao' ? 'pedir_aprovacao' : c.acao;
    await a.anotar({
      acao: EVENTOS_DO_STUDIO[fato], entidade: ENTIDADE_DO_REGISTRO, id: depois.id,
      antes: antes ? { situacao: antes.situacao, versao: antes.versao, valores: recorte(antes.valores, mudou) } : undefined,
      depois: { modulo: d.id, ambiente: depois.ambiente, situacao: depois.situacao, versao: depois.versao, versao_definicao: feita.numero, valores: recorte(depois.valores, mudou), motivo: depois.motivo, aparelho: c.aparelho ?? null, aplicativo: c.aplicativo_id ?? null, feito_por: c.usuario_no_aparelho ?? null },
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
      return { registro: paraFora(atual.documento, r, grupos), versao: resposta.versao, avisos: resposta.avisos, repetido };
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
      return { registros: registros.map((x) => paraFora(def, x, grupos)), proximo, versao_definicao: atual.numero, indice_atrasado: velhas.length > 0, ...(soma ?? {}) };
    }),

    /** @param {any} quem @param {Onde & { registro_id: string }} p */
    ler: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const linha = await lerVivo(a, p);
      const veTudo = camposVivos(atual.documento).every((x) => podeVerCampo(x, grupos));
      return { registro: paraFora(atual.documento, linha, grupos), efeitos: veTudo ? await a.efeitosDoRegistro(linha.id) : [] };
    }),

    /** Uma foto do registro, para quem vê o campo dela. @param {any} quem @param {Onde & { registro_id: string, arquivo_id: string }} p */
    arquivo: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const linha = await lerVivo(a, p);
      const f = await a.lerArquivo(p.arquivo_id);
      const campo = f && campoDe(atual.documento, f.campo_id);
      if (!f || f.registro_id !== linha.id || !campo || !podeVerCampo(campo, grupos)) naoAchei('o arquivo');
      const { id, mime, tamanho, conteudo } = /** @type {any} */ (f);
      return { id, mime, tamanho, conteudo };
    }),

    /**
     * Os itens de um campo de cadastro que esta pessoa pode escolher; `campo_id` de item de lista vem como `lista.campo`.
     * É também o que o aparelho guarda para preencher sem internet.
     * @param {any} quem @param {Onde & { campo_id: string, busca?: string }} p
     */
    opcoes: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const [id, item] = p.campo_id.split('.');
      const pai = campoDe(atual.documento, id);
      const campo = item ? pai?.campos?.find((/** @type {any} */ f) => f.id === item) : pai;
      if (!campo || campo.tipo !== 'vinculo' || campo.aposentado === true || pai.aposentado === true || !podeVerCampo(pai, grupos)) naoAchei('o campo');
      const alvo = String(campo.alvo);
      if (!alvo.startsWith('modulo:')) return a.listarCadastro(alvo, p.empresa_id, { so_nome: campo.so_nome === true, busca: p.busca, limite: LIMITES.opcoesDoCadastro });
      if (!acesso.acoesDoModulo(alvo.slice(7)).includes('visualizar')) return { itens: [], completo: true };
      const consulta = { palavras: /** @type {any} */ (prepararConsulta(atual.documento, grupos, { busca: p.busca })).consulta.palavras, situacoes: [], filtros: [], ordem: /** @type {const} */ ({ campo: 'numero', coluna: null, direcao: 'desc' }), totais: [] };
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
      if (p.tudo) return { agora, itens: (await a.mudancasDosRegistros({ ...recorte, maximo: 1000, desde: null, cursor: null, limite: 1000 })).registros.map((x) => paraFora(atual.documento, x, grupos)), excluidos: [], proximo: null, recarregar: false };
      const r = await a.mudancasDosRegistros({ ...recorte, desde: p.desde ?? null, cursor: p.cursor ?? null, limite: Math.min(p.limite ?? 500, 500) });
      return { agora, itens: r.registros.map((x) => paraFora(atual.documento, x, grupos)), excluidos: r.excluidos, proximo: r.proximo, recarregar: false };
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

/** @param {Armazem} a @param {Onde & { registro_id: string }} p */
const lerVivo = async (a, p) => {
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
    pendentes: def.fluxo?.confirmacao === true ? ['aberto', 'recusado', 'aguardando_aprovacao'] : [],
    criado_por: dados.recorte === 'usuario' ? acesso.usuario.id : null, maximo: LIMITES.registrosNoAparelho,
  };
};

/** O tipo pela assinatura dos primeiros bytes (texto base64), nunca pelo que o pedido diz. @param {unknown} conteudo */
const tipoDoConteudo = (conteudo) => {
  if (typeof conteudo !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(conteudo)) return null;
  if (conteudo.startsWith('/9j/')) return 'image/jpeg';
  if (conteudo.startsWith('iVBORw0KGgo')) return 'image/png';
  return conteudo.startsWith('UklGR') ? 'image/webp' : null;
};
/** @param {unknown} motivo */
const exigirMotivo = (motivo) => {
  const m = String(motivo ?? '').trim().slice(0, 300);
  if (!m) throw new RecusaDoStudio('falta_motivo', 'escreva o motivo');
  return m;
};
/** @param {Record<string, any>} valores @param {string[]} ids */
const recorte = (valores, ids) => Object.fromEntries(ids.map((id) => [id, valores?.[id] ?? null]));
