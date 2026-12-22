import React, { useState } from "react";
import { ArrowLeft, Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/cadastro/base1/SelectDoMotor";
import LancField from "@/components/cadastro/base1/LancField";
import { MobileSheetPortalCtx } from "@/components/common/MobileSheet";
import { conferirPonto, dadosComunsDoTipo } from "@/domain/mapa/cadastroPontosEmLote";
import FormularioPonto, { FORMULARIO_PONTO_ID, ProdutoSuplementacaoSelect } from "./FormularioPonto";
import { useTiposDePonto } from "./useTiposDePonto";
import FaixaEscolhaNoMapa from "./FaixaEscolhaNoMapa";
import { useCabecalhoDoSistema } from "@/lib/nativo/useTopoNativoIos";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

const CLS_INPUT = "h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent";
const CLS_SELECT = "h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent";
// as mesmas opções do formulário de um ponto
// `value` é o que se grava; `label`, o que se lê
const TIPOS_BEBEDOURO = [
  { value: "Caixa d’água", get label() { return t("inventory.caixaDAgua", "Caixa d’água"); } },
  { value: "Bebedouro australiano", get label() { return t("inventory.bebedouroAustraliano", "Bebedouro australiano"); } },
  { value: "Concreto", get label() { return t("inventory.concreto", "Concreto"); } },
  { value: "Tambor", get label() { return t("inventory.tambor", "Tambor"); } },
  { value: "Natural", get label() { return t("livestock.natural", "Natural"); } },
  { value: "Outro", get label() { return t("finance.outro", "Outro"); } },
];
const ORIGENS_AGUA = [
  { value: "Poço", get label() { return t("inventory.poco", "Poço"); } },
  { value: "Água encanada", get label() { return t("inventory.aguaEncanada", "Água encanada"); } },
  { value: "Mina", get label() { return t("inventory.minaDeAgua", "Mina"); } },
  { value: "Rio", get label() { return t("maps.rio", "Rio"); } },
  { value: "Represa", get label() { return t("inventory.represa", "Represa"); } },
  { value: "Rede", get label() { return t("inventory.redeDeAgua", "Rede"); } },
  { value: "Outro", get label() { return t("finance.outro", "Outro"); } },
];
/** os padrões do formulário de um ponto para os dados do tipo */
const DADOS_COMUNS_INICIAIS = Object.freeze({
  deposito_origem_id: "",
  produto_padrao: "",
  capacidade_cocho_kg: "",
  metragem_cocho_m: "",
  cobertura_cocho: "",
  estoque_minimo_kg: "",
  tipo_bebedouro: "Bebedouro australiano",
  capacidade_agua_litros: "",
  origem_agua: "Poço",
  dias_limpeza_personalizado: "30",
  dias_inspecao_personalizado: "7",
});

/** O formulário de um ponto do lote (o mesmo do cadastro de um ponto), com id próprio. */
export const FORMULARIO_PONTO_DO_LOTE_ID = `${FORMULARIO_PONTO_ID}-lote`;

/**
 * D-PROD-405 — a lista do lote de pontos, no editor do Mapa Geral: um tipo para todos (com nomes em sequência), cada
 * ponto com o que falta, e o formulário de sempre para os dados de cada um.
 *
 * No computador (`aoLado`) é um painel à esquerda, com o mapa à vista: o clique no mapa continua marcando pontos. No
 * celular é a janela por cima do mapa (✕ volta ao mapa, ✓ salva todos), aberta pela "Lista" da barra de baixo.
 *
 * @param {{
 *   lote: ReturnType<typeof import("./useLoteDePontos").useLoteDePontos>,
 *   aoLado: boolean,
 *   onVoltarAoMapa?: () => void,
 *   onSalvar: () => void,
 *   escolhaNoMapa?: null | { ativa: null | "areas" | "deposito", pedir: (tipo: null | "areas" | "deposito") => void, toque: any, aoMudar: (ids: string[]) => void },
 *   marcadosNaEscolha?: number,
 * }} p `escolhaNoMapa` (D-PROD-474): o ponto aberto escolhe os pastos do cocho e o depósito no mapa que já está na
 *   tela, como na janela de um ponto só (D-PROD-471); no celular o painel encolhe para a faixa enquanto escolhe.
 */
export default function PainelPontosEmLote({ lote, aoLado, onVoltarAoMapa = () => {}, onSalvar, escolhaNoMapa = null, marcadosNaEscolha = 0 }) {
  const { itens, aberto, abrir, remover, alterar, aplicarATodos, salvando, progresso, conferido, depositos = [] } = lote;
  const { tiposPonto } = useTiposDePonto();
  const [comum, setComum] = useState({ valor: "", nomeBase: "", siglaBase: "" });
  /** os dados do tipo para todos (cocho, depósito, bebedouro): os mesmos campos do formulário de um ponto */
  const [dadosComuns, setDadosComuns] = useState(/** @type {Record<string, string>} */ ({ ...DADOS_COMUNS_INICIAIS }));
  const tipoComum = tiposPonto.find((t) => t.valor === comum.valor)?.categoria || "";
  const camposDoTipo = dadosComunsDoTipo(tipoComum);
  const temCampo = (/** @type {string} */ k) => camposDoTipo.includes(k);
  const mudarDado = (/** @type {string} */ k, /** @type {string} */ v) => setDadosComuns((d) => ({ ...d, [k]: v }));
  const [alvoFolha, setAlvoFolha] = useState(/** @type {HTMLElement | null} */ (null));
  // D-PROD-484: no iPhone, o cabeçalho da lista (a janela por cima do mapa) é a barra de cima do sistema.
  const cabDoLote = useCabecalhoDoSistema(!aoLado);
  const indiceAberto = aberto ? itens.findIndex((i) => i.tempId === aberto.tempId) : -1;
  // no computador o cabeçalho do editor já diz "Pontos em lote": o painel diz quantos foram marcados
  const titulo = aberto ? t("livestock.pontoDe", "Ponto {{indiceAberto}} de {{nItens}}", { indiceAberto: indiceAberto + 1, nItens: itens.length }) : aoLado ? t("livestock.pontosMarcados", "Pontos marcados ({{nItens}})", { nItens: itens.length }) : t("livestock.pontosEmLote2", "Pontos em lote ({{nItens}})", { nItens: itens.length });

  const aplicar = () => {
    const opcao = tiposPonto.find((t) => t.valor === comum.valor);
    aplicarATodos({ tipo: opcao?.categoria || "", configuracao_icone_id: opcao?.iconeId || "", nomeBase: comum.nomeBase, siglaBase: comum.siglaBase, dados: dadosComuns });
  };
  /** D-PROD-474: o ponto aberto está escolhendo no mapa */
  const escolhendo = aberto ? escolhaNoMapa?.ativa || null : null;
  const podeAplicar = Boolean(itens.length && (comum.valor || comum.nomeBase.trim() || comum.siglaBase.trim()));

  return (
    <div className={`mk-editor-lote${aoLado ? " mk-editor-lote--lado" : " mk-editor-janela"}${!aoLado && escolhendo ? " mk-editor-janela--escolhendo" : ""}`} role={aoLado ? "region" : "dialog"} aria-label={t("livestock.pontosEmLote", "Pontos em lote")} data-testid="editor-lote">
      {escolhendo && <FaixaEscolhaNoMapa tipo={escolhendo} marcados={marcadosNaEscolha} onConcluir={() => escolhaNoMapa?.pedir(null)} />}
      <div className="mk-mhdr mk-mhdr--edit mk-editor-janela__cab" {...cabDoLote}>
        {aberto ? (
          <button type="button" className="mk-mhdr__round" aria-label={t("livestock.voltarALista", "Voltar à lista")} title={t("livestock.voltarALista", "Voltar à lista")} onClick={() => abrir(null)} data-testid="lote-voltar-lista">
            <ArrowLeft size={20} aria-hidden />
          </button>
        ) : aoLado ? (
          <span className="mk-mhdr__round-gap" aria-hidden />
        ) : (
          <button type="button" className="mk-mhdr__round" aria-label={t("livestock.voltarAoMapa", "Voltar ao mapa")} title={t("livestock.voltarAoMapa", "Voltar ao mapa")} onClick={onVoltarAoMapa} data-testid="lote-voltar-mapa">
            <X size={20} aria-hidden />
          </button>
        )}
        <div className="mk-mhdr__center">
          <span className="mk-mhdr__title">{titulo}</span>
        </div>
        {aberto ? (
          <button type="submit" form={FORMULARIO_PONTO_DO_LOTE_ID} className="mk-mhdr__round mk-mhdr__round--salvar" aria-label={t("livestock.confirmarPonto", "Confirmar ponto")} title={t("livestock.confirmarPonto", "Confirmar ponto")} data-testid="lote-confirmar-ponto-topo">
            <Check size={22} aria-hidden />
          </button>
        ) : (
          <button type="button" className="mk-mhdr__round mk-mhdr__round--salvar" disabled={salvando || !itens.length} aria-label={salvando ? t("common.salvando", "Salvando…") : t("livestock.salvarTodos", "Salvar todos")} title={t("livestock.salvarTodos", "Salvar todos")} onClick={onSalvar} data-testid="lote-salvar-topo">
            {salvando ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
          </button>
        )}
      </div>

      <div className="mk-editor-janela__corpo cadastro-b1 b1ref">
        <MobileSheetPortalCtx.Provider value={alvoFolha}>
          {aberto ? (
            <>
              <FormularioPonto
                key={aberto.tempId}
                layout="registro"
                formId={FORMULARIO_PONTO_DO_LOTE_ID}
                item={aberto}
                coordenadas={aberto.coordenadas}
                suggestedDepositoId={aberto.deposito_origem_id || ""}
                escolhaNoMapa={escolhaNoMapa}
                onBatchUpdate={(dados) => {
                  alterar(aberto.tempId, dados);
                  abrir(null);
                }}
                onCancel={() => abrir(null)}
              />
              <div className="mk-editor-lote__acoes">
                <button type="button" className="tb-btn tb-btn-red mk-editor-janela__outra" onClick={() => remover(aberto.tempId)} data-testid="lote-remover-aberto">
                  <Trash2 size={16} aria-hidden /> {t("livestock.tirarDoLote", "Tirar do lote")}
                </button>
                <button type="submit" form={FORMULARIO_PONTO_DO_LOTE_ID} className="tb-btn tb-btn-green mk-editor-janela__outra" data-testid="lote-confirmar-ponto">
                  <Check size={16} aria-hidden /> {t("livestock.confirmarPonto", "Confirmar ponto")}
                </button>
              </div>
            </>
          ) : (
            <>
              {!itens.length && (
                <p className="mk-editor-lote__vazio" data-testid="lote-vazio">
                  {aoLado ? t("livestock.cliqueNoMapaParaMarcarOsPontos", "Clique no mapa para marcar os pontos. Cada clique é um ponto.") : t("livestock.arrasteOMapaAteOLugarE", "Arraste o mapa até o lugar e toque em Adicionar. Cada toque é um ponto.")}
                </p>
              )}

              <fieldset className="mk-editor-lote__comum" disabled={!itens.length || salvando}>
                <legend>{t("livestock.paraTodosTipoNomesEmSequenciaE", "Para todos: tipo, nomes em sequência e dados do tipo")}</legend>
                <LancField label={t("livestock.tipoDoPonto", "Tipo do ponto")}>
                  <Select value={comum.valor} onValueChange={(valor) => setComum((c) => ({ ...c, valor }))} aria-label={t("livestock.tipoParaTodos", "Tipo para todos")}>
                    <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("livestock.selecioneOTipo", "Selecione o tipo")} /></SelectTrigger>
                    <SelectContent>{tiposPonto.map((t) => <SelectItem key={t.valor} value={t.valor}>{mostrarGravado(t.categoria)}</SelectItem>)}</SelectContent>
                  </Select>
                </LancField>
                <div className="mk-editor-lote__dois">
                  <LancField label={t("common.nome", "Nome")}>
                    <Input value={comum.nomeBase} onChange={(e) => setComum((c) => ({ ...c, nomeBase: e.target.value }))} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" aria-label={t("livestock.nomeBase", "Nome base")} data-testid="lote-nome-base" />
                  </LancField>
                  <LancField label={t("livestock.sigla", "Sigla")}>
                    <Input value={comum.siglaBase} onChange={(e) => setComum((c) => ({ ...c, siglaBase: e.target.value }))} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" maxLength={8} aria-label={t("livestock.siglaBase", "Sigla base")} data-testid="lote-sigla-base" />
                  </LancField>
                </div>
                {camposDoTipo.length > 0 && (
                  <div className="mk-editor-lote__dados" data-testid="lote-dados-do-tipo">
                    {temCampo("deposito_origem_id") && (
                      <LancField label={t("livestock.depositoDeOndeSaiOProduto", "Depósito de onde sai o produto")}>
                        <Select value={dadosComuns.deposito_origem_id || "__none__"} onValueChange={(v) => mudarDado("deposito_origem_id", v === "__none__" ? "" : v)} aria-label={t("livestock.depositoParaTodos", "Depósito para todos")}>
                          <SelectTrigger className={CLS_SELECT}><SelectValue placeholder={t("livestock.oMaisPertoDeCadaPonto", "O mais perto de cada ponto")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">{t("livestock.oMaisPertoDeCadaPonto", "O mais perto de cada ponto")}</SelectItem>
                            {depositos.map((d) => <SelectItem key={d.id} value={d.id}>{d.nome_ponto}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </LancField>
                    )}
                    {temCampo("produto_padrao") && (
                      <LancField label={t("livestock.produtoPadrao", "Produto padrão")}>
                        <ProdutoSuplementacaoSelect value={dadosComuns.produto_padrao} onChange={(v) => mudarDado("produto_padrao", v)} />
                      </LancField>
                    )}
                    <div className="mk-editor-lote__dois">
                      {temCampo("capacidade_cocho_kg") && (
                        <LancField label={temCampo("metragem_cocho_m") ? t("livestock.limiteDoCochoKg", "Limite do cocho (kg)") : t("livestock.limiteDoDepositoKg", "Limite do depósito (kg)")} required>
                          <Input type="number" step="0.01" value={dadosComuns.capacidade_cocho_kg} onChange={(e) => mudarDado("capacidade_cocho_kg", e.target.value)} className={CLS_INPUT} aria-label={t("livestock.limiteKgParaTodos", "Limite (kg) para todos")} data-testid="lote-capacidade" />
                        </LancField>
                      )}
                      {temCampo("metragem_cocho_m") && (
                        <LancField label={t("livestock.metragemDoCochoM", "Metragem do cocho (m)")} required>
                          <Input type="number" step="0.01" value={dadosComuns.metragem_cocho_m} onChange={(e) => mudarDado("metragem_cocho_m", e.target.value)} className={CLS_INPUT} aria-label={t("livestock.metragemParaTodos", "Metragem para todos")} data-testid="lote-metragem" />
                        </LancField>
                      )}
                      {temCampo("estoque_minimo_kg") && (
                        <LancField label={t("livestock.estoqueMinimoKg", "Estoque mínimo (kg)")} required>
                          <Input type="number" step="0.01" value={dadosComuns.estoque_minimo_kg} onChange={(e) => mudarDado("estoque_minimo_kg", e.target.value)} className={CLS_INPUT} aria-label={t("livestock.estoqueMinimoParaTodos", "Estoque mínimo para todos")} data-testid="lote-estoque-minimo" />
                        </LancField>
                      )}
                    </div>
                    {temCampo("cobertura_cocho") && (
                      <LancField label={t("livestock.cobertura", "Cobertura")} required>
                        <Select value={dadosComuns.cobertura_cocho} onValueChange={(v) => mudarDado("cobertura_cocho", v)} aria-label={t("livestock.coberturaParaTodos", "Cobertura para todos")}>
                          <SelectTrigger className={CLS_SELECT}><SelectValue placeholder={t("common.selecione", "Selecione")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Coberto">{t("livestock.coberto", "Coberto")}</SelectItem>
                            <SelectItem value="Não Coberto">{t("livestock.naoCoberto", "Não Coberto")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </LancField>
                    )}
                    {temCampo("tipo_bebedouro") && (
                      <div className="mk-editor-lote__dois">
                        <LancField label={t("livestock.tipoDoBebedouro", "Tipo do bebedouro")} required>
                          <Select value={dadosComuns.tipo_bebedouro} onValueChange={(v) => mudarDado("tipo_bebedouro", v)} aria-label={t("livestock.tipoDoBebedouroParaTodos", "Tipo do bebedouro para todos")}>
                            <SelectTrigger className={CLS_SELECT}><SelectValue placeholder={t("common.selecione", "Selecione")} /></SelectTrigger>
                            <SelectContent>{TIPOS_BEBEDOURO.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                          </Select>
                        </LancField>
                        <LancField label={t("livestock.capacidadeDeAguaLitros", "Capacidade de água (litros)")} required>
                          <Input type="number" step="0.01" value={dadosComuns.capacidade_agua_litros} onChange={(e) => mudarDado("capacidade_agua_litros", e.target.value)} className={CLS_INPUT} aria-label={t("livestock.capacidadeDeAguaParaTodos", "Capacidade de água para todos")} data-testid="lote-capacidade-agua" />
                        </LancField>
                      </div>
                    )}
                    {temCampo("origem_agua") && (
                      <LancField label={t("livestock.origemTipoDeAgua", "Origem / tipo de água")}>
                        <Select value={dadosComuns.origem_agua} onValueChange={(v) => mudarDado("origem_agua", v)} aria-label={t("livestock.origemDaAguaParaTodos", "Origem da água para todos")}>
                          <SelectTrigger className={CLS_SELECT}><SelectValue placeholder={t("common.selecione", "Selecione")} /></SelectTrigger>
                          <SelectContent>{ORIGENS_AGUA.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                        </Select>
                      </LancField>
                    )}
                    {temCampo("dias_limpeza_personalizado") && (
                      <div className="mk-editor-lote__dois">
                        <LancField label={t("livestock.rotinaDeLimpezaDias", "Rotina de limpeza (dias)")}>
                          <Input type="number" value={dadosComuns.dias_limpeza_personalizado} onChange={(e) => mudarDado("dias_limpeza_personalizado", e.target.value)} className={CLS_INPUT} aria-label={t("livestock.rotinaDeLimpezaParaTodos", "Rotina de limpeza para todos")} />
                        </LancField>
                        <LancField label={t("livestock.rotinaDeInspecaoDias", "Rotina de inspeção (dias)")}>
                          <Input type="number" value={dadosComuns.dias_inspecao_personalizado} onChange={(e) => mudarDado("dias_inspecao_personalizado", e.target.value)} className={CLS_INPUT} aria-label={t("livestock.rotinaDeInspecaoParaTodos", "Rotina de inspeção para todos")} />
                        </LancField>
                      </div>
                    )}
                    <p className="mk-editor-lote__nota">{t("livestock.setorEPastosVemDoPastoEm", "Setor e pastos vêm do pasto em que cada ponto foi marcado.")}</p>
                  </div>
                )}
                <button type="button" className="tb-btn tb-btn-gray mk-editor-janela__outra" disabled={!podeAplicar} onClick={aplicar} data-testid="lote-aplicar">
                  <Check size={16} aria-hidden /> {t("livestock.aplicarATodos", "Aplicar a todos")}
                </button>
              </fieldset>

              <ol className="mk-editor-lote__lista" data-testid="lote-lista">
                {itens.map((item, i) => {
                  const falta = conferirPonto(item);
                  return (
                    <li key={item.tempId} className={`mk-editor-lote__item${falta ? " is-pendente" : " is-pronto"}`} data-testid={`lote-item-${i + 1}`}>
                      <button type="button" className="mk-editor-lote__abrir" onClick={() => abrir(item.tempId)} disabled={salvando} aria-label={t("livestock.editar", "Editar {{nome}}", { nome: item.nome || t("livestock.ponto2", "ponto {{i}}", { i: i + 1 }) })}>
                        <b className="mk-editor-lote__num">{i + 1}</b>
                        <span className="mk-editor-lote__texto">
                          <span className="mk-editor-lote__nome">{item.nome || t("livestock.ponto", "Ponto {{i}}", { i: i + 1 })}{item.sigla ? ` · ${item.sigla}` : ""}</span>
                          <small className={falta && conferido ? "is-erro" : ""}>{falta ? (item.tipo ? `${mostrarGravado(item.tipo)} — ${falta}` : falta) : mostrarGravado(item.tipo)}</small>
                        </span>
                        <Pencil size={16} aria-hidden />
                      </button>
                      <button type="button" className="mk-editor-lote__tirar" onClick={() => remover(item.tempId)} disabled={salvando} aria-label={t("livestock.tirarDoLote2", "Tirar {{nome}} do lote", { nome: item.nome || t("livestock.oPonto", "o ponto {{i}}", { i: i + 1 }) })} title={t("livestock.tirarDoLote", "Tirar do lote")}>
                        <Trash2 size={16} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ol>

              {itens.length > 0 && (
                <button type="button" className="tb-btn tb-btn-green mk-editor-janela__outra" disabled={salvando} onClick={onSalvar} data-testid="lote-salvar">
                  {salvando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />}
                  {salvando ? t("livestock.salvandoDe", "Salvando {{feitos}} de {{total}}…", { feitos: Math.min(progresso.feitos + 1, progresso.total || itens.length), total: progresso.total || itens.length }) : t("livestock.salvarOsPontos", { one: "Salvar o ponto", other: "Salvar os {{count}} pontos" }, { count: itens.length })}
                </button>
              )}
            </>
          )}
        </MobileSheetPortalCtx.Provider>
      </div>
      <div ref={setAlvoFolha} />
    </div>
  );
}
