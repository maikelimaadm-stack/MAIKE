/**
 * D-PROD-405 — gravação de pontos NOVOS: um ponto (o formulário do ponto) e o lote (o editor do Mapa Geral, aberto
 * também pelo "Cadastrar em lote" do Cadastro do Mapa). Uma regra só (`cadastroPontosEmLote`).
 *
 * Cada ponto grava o ponto de referência e, conforme o tipo, o bebedouro (ligado pelo id do ponto) e o cocho ou o
 * depósito (o depósito leva o local no mesmo POST). Se o bebedouro ou o cocho/depósito falham, o ponto recém-criado é
 * desfeito (`desfazerCriacaoDePonto`): não fica ponto órfão.
 *
 * Sem React, React Query, toast nem provider: fala com os services do mapa e do bebedouro.
 */
import {
  criarPonto,
  criarPontoSuplementacao,
  desfazerCriacaoDePonto,
  listarTodosPontosSuplementacao,
} from "@/services/mapaService";
import { criarBebedouro } from "@/services/bebedouroDataService";
import { mensagemDaFalha, montarGravacao } from "@/domain/mapa/cadastroPontosEmLote";

/** A falha de um ponto novo: já desfeito (`desfeito`) ou não. */
export class FalhaDoPontoNovo extends Error {
  /** @param {unknown} causa @param {boolean} desfeito @param {string} nome */
  constructor(causa, desfeito, nome) {
    super(mensagemDaFalha(causa, { desfeito, nome }));
    this.name = "FalhaDoPontoNovo";
    this.causa = causa;
    this.desfeito = desfeito;
    this.nome = nome;
  }
}

/**
 * Grava UM ponto novo (e o bebedouro ou o cocho/depósito dele).
 * @param {any} valores os valores do ponto (formulário ou item do lote)
 * @param {{ empresaId: string, areas?: any[], setores?: any[], iconesConfig?: any[], depositos?: any[], coordenadas: any, id?: string }} ctx
 * @param {(passo: "ponto" | "bebedouro" | "suplementacao") => void} [aoAvancar]
 * @returns {Promise<any>} o ponto de referência criado
 */
export async function gravarPontoNovo(valores, ctx, aoAvancar = () => {}) {
  const { dados, ponto, bebedouro, suplementacao } = montarGravacao(valores, ctx);
  aoAvancar("ponto");
  const criado = await criarPonto(ponto);
  const pontoId = criado?.id || ponto.id;
  try {
    if (bebedouro) {
      aoAvancar("bebedouro");
      await criarBebedouro(bebedouro(pontoId));
    }
    if (suplementacao) {
      aoAvancar("suplementacao");
      await criarPontoSuplementacao(suplementacao);
    }
    return criado;
  } catch (erro) {
    const desfeito = await desfazerCriacaoDePonto({ pontoId });
    throw new FalhaDoPontoNovo(erro, desfeito, dados.nome);
  }
}

/**
 * Grava os pontos do lote, um por um, na ordem da lista. Para no primeiro que falha: o que ele criou é desfeito, os
 * anteriores ficam gravados (e saem da lista de quem chamou, pelos `salvos`) e os seguintes não são tentados.
 * @param {any[]} itens os pontos do lote (já conferidos)
 * @param {{ empresaId: string, areas?: any[], setores?: any[], iconesConfig?: any[] }} ctx
 * @param {(feitos: number, total: number) => void} [aoAvancar]
 * @returns {Promise<{ salvos: string[], falha: null | { tempId: string, mensagem: string, desfeito: boolean, trocarId: boolean } }>}
 * `trocarId`: o ponto foi criado e desfeito — o servidor não recria um id excluído, então a próxima tentativa usa
 * outro id. Sem isso (o ponto nem chegou a ser criado, ou ficou incompleto), repetir com o MESMO id não duplica.
 */
export async function gravarPontosEmLote(itens, ctx, aoAvancar = () => {}) {
  const lista = itens || [];
  /** @type {string[]} */
  const salvos = [];
  // o depósito de origem do cocho: a lista de agora (outro aparelho pode ter mudado o nome do depósito)
  const temCocho = lista.some((item) => item?.tipo_categoria === "COCHO" || /COCHO/i.test(String(item?.tipo || "")));
  const depositos = temCocho
    ? (await listarTodosPontosSuplementacao()).filter((p) => p.empresa_id === ctx.empresaId && p.status === "Ativo")
    : [];
  for (let i = 0; i < lista.length; i += 1) {
    const item = lista[i];
    aoAvancar(i, lista.length);
    try {
      await gravarPontoNovo(item, { ...ctx, depositos, coordenadas: item.coordenadas, id: item.id_ponto || undefined });
      salvos.push(item.tempId);
    } catch (erro) {
      const desfeito = erro instanceof FalhaDoPontoNovo ? erro.desfeito : true;
      const nome = String(item?.nome || "").toUpperCase();
      return {
        salvos,
        falha: { tempId: item.tempId, desfeito, trocarId: erro instanceof FalhaDoPontoNovo && erro.desfeito, mensagem: mensagemDaFalha(erro instanceof FalhaDoPontoNovo ? erro.causa : erro, { nome, desfeito, salvosAntes: salvos.length }) },
      };
    }
  }
  aoAvancar(lista.length, lista.length);
  return { salvos, falha: null };
}
