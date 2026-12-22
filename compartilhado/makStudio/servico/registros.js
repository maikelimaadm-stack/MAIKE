/**
 * MAK Studio — serviço dos registros: um comando só para criar, alterar, confirmar, aprovar, recusar, cancelar e excluir.
 *
 * O comando nasce no aparelho (com ou sem internet) com um código próprio e com a versão da definição em que foi feito.
 * Aqui ele é conferido contra ESSA versão; se a definição já mudou, o registro é aceito e fica marcado para revisão no
 * que faltar, em vez de se perder. Repetir o mesmo comando devolve a mesma resposta, sem gravar de novo.
 */

import { podeVerCampo, valoresVisiveis } from '../acesso.js';
import { iguais } from '../constantes.js';
import { campoDe, camposVivos } from '../definicao.js';
import { buscaDoRegistro, indiceDoRegistro, pedidosDeIntegracao, prepararRegistro, tituloDoRegistro } from '../registro.js';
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

/** Ação → permissão pedida e situações em que cabe. */
const REGRAS = Object.freeze({
  criar: { permissao: 'novo', de: [] },
  alterar: { permissao: 'editar', de: ['aberto', 'recusado'] },
  confirmar: { permissao: 'confirmar', de: ['aberto', 'recusado'] },
  aprovar: { permissao: 'aprovar', de: ['aguardando_aprovacao'] },
  recusar: { permissao: 'aprovar', de: ['aguardando_aprovacao'] },
  cancelar: { permissao: 'cancelar', de: ['confirmado', 'aguardando_aprovacao'] },
  excluir: { permissao: 'excluir', de: ['aberto', 'recusado', 'cancelado'] },
});

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeRegistros = (porta) => {
  /** @param {any} def @param {LinhaDoRegistro} r @param {import('../acesso.js').GruposDaPessoa} grupos */
  const paraFora = (def, r, grupos) => {
    const resto = Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'busca' && k !== 'indice'));
    return { .../** @type {LinhaDoRegistro} */ (resto), valores: valoresVisiveis(def, r.valores, grupos), revisar: r.revisar.filter((id) => podeVerCampo(campoDe(def, id) ?? {}, grupos)) };
  };

  /**
   * Relê no sistema cada cadastro citado: existe, a pessoa pode ver, e o que se copia é o valor de hoje.
   * @param {any} def @param {Record<string, any>} entrada @param {Record<string, any>} antes @param {Acesso} acesso @param {Armazem} a @param {string} empresaId @param {string} ambiente
   */
  const lerVinculos = async (def, entrada, antes, acesso, a, empresaId, ambiente) => {
    /** @type {Record<string, any>} */ const valores = { ...entrada };
    /** @type {Record<string, any>} */ const copias = {};
    /** @type {Map<string, any>} */ const lidos = new Map();
    /** @param {Record<string, any>} campo @param {any} v */
    const um = async (campo, v) => {
      const alvo = String(campo.alvo);
      if (!v || typeof v.id !== 'string') return v;
      let c;
      if (alvo.startsWith('modulo:')) {
        const r = await a.lerRegistro(v.id);
        c = r && r.definicao_id === alvo.slice(7) && r.empresa_id === empresaId && r.ambiente === ambiente && !r.excluido_em && acesso.acoesDoModulo(r.definicao_id).includes('visualizar') ? { id: r.id, rotulo: r.titulo, dados: {} } : null;
      } else c = await a.lerCadastro(alvo, v.id, empresaId, { so_nome: campo.so_nome === true });
      if (!c) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo}: este cadastro não existe ou não está liberado para você`, { erros: [{ campo: campo.id, codigo: 'vinculo', mensagem: 'cadastro não encontrado' }] });
      lidos.set(campo.id, c);
      return { id: c.id, rotulo: c.rotulo };
    };
    for (const campo of camposVivos(def)) {
      if (campo.tipo !== 'vinculo' || vazio(entrada[campo.id])) continue;
      valores[campo.id] = campo.multiplo === true && Array.isArray(entrada[campo.id]) ? await Promise.all(entrada[campo.id].map((/** @type {any} */ v) => um(campo, v))) : await um(campo, entrada[campo.id]);
    }
    for (const campo of camposVivos(def)) {
      const origem = campo.copiado_de?.vinculo;
      if (origem && Object.hasOwn(entrada, origem)) copias[campo.id] = lidos.get(origem)?.dados?.[campo.copiado_de.dado] ?? null;
      const r = campo.restrito_por;
      const escolhido = valores[campo.id];
      if (!r || vazio(escolhido)) continue;
      const dono = valores[r.vinculo] ?? antes[r.vinculo];
      const c = lidos.get(r.vinculo) ?? (dono ? await a.lerCadastro(campoDe(def, r.vinculo).alvo, dono.id, empresaId, { so_nome: true }) : null);
      const aceitos = c?.listas?.[r.lista];
      const ids = (Array.isArray(escolhido) ? escolhido : [escolhido]).map((/** @type {any} */ v) => v.id);
      if (aceitos && ids.some((/** @type {string} */ id) => !aceitos.includes(id))) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo} não serve para ${c.rotulo}`, { erros: [{ campo: campo.id, codigo: 'fora_da_lista', mensagem: 'não é aceito pelo cadastro escolhido' }] });
    }
    return { valores, copias };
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
   * Foto citada pela primeira vez precisa vir junto do comando, com o conteúdo do tipo que diz ser.
   * @param {any} def @param {Record<string, any>} valores @param {Comando} c @param {Armazem} a
   */
  const guardarArquivos = async (def, valores, c, a) => {
    const vieram = new Map((c.arquivos ?? []).map((x) => [x.arquivo_id, x]));
    for (const campo of camposVivos(def)) {
      if (tipoDe(campo.tipo)?.base !== 'arquivos') continue;
      for (const f of valores[campo.id] ?? []) {
        const ja = await a.lerArquivo(f.arquivo_id);
        if (ja) { if (ja.registro_id !== c.registro_id) naoAchei('o arquivo'); continue; }
        const x = vieram.get(f.arquivo_id);
        const mime = x ? tipoDoConteudo(x.conteudo) : null;
        const tamanho = x ? Math.floor((x.conteudo.replace(/=+$/, '').length * 3) / 4) : 0;
        if (!x || mime !== f.mime || tamanho !== f.tamanho) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo}: a foto não chegou inteira`, { erros: [{ campo: campo.id, codigo: 'arquivo', mensagem: 'a foto não chegou inteira' }] });
        await a.criarArquivo({ id: f.arquivo_id, registro_id: c.registro_id, campo_id: campo.id, mime, tamanho, conteudo: x.conteudo });
      }
    }
  };

  /** @param {Acesso} acesso @param {Comando} c @param {Armazem} a */
  const fazer = async (acesso, c, a) => {
    const regra = Object.hasOwn(REGRAS, c.acao) ? REGRAS[c.acao] : null;
    if (!regra) throw new RecusaDoStudio('acao_desconhecida', 'a ação não existe');
    const { d, atual, grupos } = await abrir(acesso, a, c.modulo_id, c.empresa_id, c.ambiente, regra.permissao);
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
      if (!regra.de.includes(r.situacao)) throw new RecusaDoStudio('situacao_nao_permite', 'a situação do registro não permite esta ação', { situacao: r.situacao }, 'conflito');
      if (c.versao_registro !== r.versao) throw new RecusaDoStudio('registro_desatualizado', 'este registro foi mudado por outra pessoa', { atual: paraFora(def, r, grupos), versao: r.versao }, 'conflito');
    }
    if (['confirmar', 'aprovar', 'recusar', 'cancelar'].includes(c.acao) && def.fluxo?.confirmacao !== true) throw new RecusaDoStudio('sem_confirmacao', 'este módulo não tem confirmação');

    /** @type {any[]} */ let avisos = [];
    /** @type {Partial<LinhaDoRegistro>} */ let muda = {};
    const mexeNosValores = ['criar', 'alterar', 'confirmar'].includes(c.acao);
    let valores = antes?.valores ?? {};
    let pedeAprovacao = false;

    if (mexeNosValores) {
      const { valores: entrada, copias } = await lerVinculos(def, c.valores ?? {}, valores, acesso, a, c.empresa_id, c.ambiente);
      // A hora do registro é a do aparelho quando ela veio: feito sem internet ontem, a data padrão é ontem.
      const ctx = { grupos, anteriores: antes ? valores : null, hoje: acesso.hoje(c.empresa_id, quando), agora: quando, usuario: acesso.usuario, copias };
      const r = prepararRegistro(def, entrada, ctx);
      if (!r.ok) throw new RecusaDoStudio('registro_invalido', r.erros[0].mensagem, { erros: r.erros });
      ({ valores, avisos, pedeAprovacao } = r);
      await guardarArquivos(def, valores, c, a);
      let pendentes = r.pendencias.map((p) => String(p.campo));
      if (feita.numero !== atual.numero) {
        // Feito numa versão antiga: vale como foi feito, e a versão de hoje diz o que falta completar.
        const hoje = prepararRegistro(atual.documento, {}, { ...ctx, grupos: null, anteriores: valores, copias: {} });
        if (hoje.ok) valores = hoje.valores;
        pedeAprovacao = pedeAprovacao || hoje.pedeAprovacao;
        pendentes = [...pendentes, ...hoje.erros.map((e) => String(e.campo ?? e.codigo))];
      }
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
    if (mexeNosValores) Object.assign(muda, { titulo: tituloDoRegistro(doc, valores, numero), busca: buscaDoRegistro(doc, valores, numero), indice: indiceDoRegistro(doc, valores), versao_atual: atual.numero });

    /** @type {LinhaDoRegistro} */
    const depois = /** @type {any} */ ({
      ...(antes ?? {
        id: c.registro_id, empresa_id: c.empresa_id, definicao_id: d.id, ambiente: c.ambiente, numero, versao_criacao: feita.numero, situacao: 'aberto', revisar: [], motivo: null,
        criado_por: acesso.usuario.id, criado_em: quando, excluido_em: null,
      }), ...muda, ...autor, versao: (antes?.versao ?? 0) + 1,
    });
    if (!antes) await a.criarRegistro(depois);
    else if (!(await a.alterarRegistro(antes.id, antes.versao, { ...muda, ...autor, versao: depois.versao }))) throw new RecusaDoStudio('registro_desatualizado', 'este registro foi mudado por outra pessoa', {}, 'conflito');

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
    await a.anotar({
      acao: c.acao, entidade: `studio:${d.id}`, id: depois.id,
      antes: antes ? { situacao: antes.situacao, versao: antes.versao, valores: recorte(antes.valores, mudou) } : undefined,
      depois: { situacao: depois.situacao, versao: depois.versao, versao_definicao: feita.numero, valores: recorte(depois.valores, mudou), motivo: depois.motivo, aparelho: c.aparelho ?? null, aplicativo: c.aplicativo_id ?? null, feito_por: c.usuario_no_aparelho ?? null },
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

    /** @param {any} quem @param {{ modulo_id: string, empresa_id: string, ambiente: 'teste'|'real', busca?: string, filtros?: Array<{ campo: string, op: string, valor: any }>, ordem?: { campo: string, direcao: string }, limite?: number, cursor?: string|null }} p */
    listar: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const def = atual.documento;
      // Filtrar por campo que não se vê seria um jeito de descobrir o valor dele.
      for (const campo of [...(p.filtros ?? []).map((f) => f.campo), ...(p.ordem && !['numero', 'criado_em', 'atualizado_em'].includes(p.ordem.campo) ? [p.ordem.campo] : [])]) {
        const c = campoDe(def, campo);
        if (!c || c.aposentado === true || !podeVerCampo(c, grupos) || !tipoDe(c.tipo)?.indice || !(c.filtro || c.ordenavel || c.tipo === 'vinculo')) throw new RecusaDoStudio('filtro_invalido', 'este campo não pode ser usado para filtrar ou ordenar', { campo });
      }
      const r = await a.listarRegistros({ definicao_id: p.modulo_id, ambiente: p.ambiente, empresa_id: p.empresa_id, busca: p.busca, filtros: p.filtros, ordem: p.ordem ?? def.telas?.listagem?.ordem, limite: Math.min(p.limite ?? 50, 200), cursor: p.cursor });
      return { registros: r.registros.map((x) => paraFora(def, x, grupos)), proximo: r.proximo, versao_definicao: atual.numero };
    }),

    /** @param {any} quem @param {{ modulo_id: string, empresa_id: string, ambiente: 'teste'|'real', registro_id: string }} p */
    ler: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const r = await a.lerRegistro(p.registro_id);
      if (!r || r.excluido_em || r.definicao_id !== p.modulo_id || r.empresa_id !== p.empresa_id || r.ambiente !== p.ambiente) naoAchei('o registro');
      const linha = /** @type {LinhaDoRegistro} */ (r);
      const veTudo = camposVivos(atual.documento).every((x) => podeVerCampo(x, grupos));
      return { registro: paraFora(atual.documento, linha, grupos), efeitos: veTudo ? await a.efeitosDoRegistro(linha.id) : [] };
    }),
  });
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
