import React, { useEffect, useMemo } from "react";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { B1Linha, B1LinhaAcao, B1LinhaTexto } from "@/components/cadastro/base1/B1Linhas";
import { LancLoteAdicionar, LancLoteAviso } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Escolhas, LinhaItem, Nota, Resumo } from "@/components/lotes/LancLotePadrao";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { avisoDoHorimetro } from "@/domain/atividades/lancarAtividadeLogica";
import { unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";
import { DIARIAS_MAX, contaDaMaquina } from "@/components/processos-area/SecoesRecursos";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { useLotesDoProduto, useSaldosDoProduto } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import {
  barraDoSaldo,
  contaDaDose,
  contaDosLotes,
  converterQuantidade,
  depositoPadrao,
  depositosDoProduto,
  diaBr,
  emEstoque,
  numeroBr,
  numeroNoCampo,
  q4,
  quantidadeDaLinha,
  soDecimal,
  textosDoMedidor,
  unidadeDoEstoque,
  unidadesDoProduto,
} from "@/components/lancar-atividade/regrasDaTela";
import { t, tn } from "@/lib/i18n";

/**
 * D-PROD-540 — as telas cheias dos itens do lançamento de atividades (desenho aprovado): Produto, Máquina e Pessoa.
 * Cada uma é um cartão de campos no padrão dos lançamentos de lote; a escolha do produto, do depósito, da unidade,
 * da máquina, do implemento e da pessoa é um campo que abre a lista (com pesquisa). O ✓ do cabeçalho adiciona (ou
 * salva) o item; "Adicionar e incluir outro" grava e abre a tela vazia; "Tirar do lançamento" fica dentro da tela.
 *
 * As peças pequenas daqui (campo de número, total travado, linha de chave, botão de texto, dado e serviço) desenham
 * no celular com as linhas do modelo Base1 e, no computador e no tablet, com o desenho de sempre. A coluna das telas,
 * a conta "= X no estoque", a barra do saldo e os lotes são os mesmos nos dois.
 */

// R17: os ícones vêm da biblioteca única.
const Lock = ICONE_DO_STATUS.travado.web;

/**
 * Campo de digitar número no mesmo campo cinza. No celular é a linha de digitar do modelo.
 * @param {{ rotulo: React.ReactNode, valor: string, onMudar: (v: string) => void, placeholder?: string, erro?: boolean, testId?: string, obrigatorio?: boolean }} props
 */
export function CampoNumero({ rotulo, valor, onMudar, placeholder = "", erro = false, testId, obrigatorio = false }) {
  const id = React.useId();
  const celular = useCelular();
  if (celular) return <B1LinhaTexto rotulo={rotulo} obrigatorio={obrigatorio} valor={valor} onMudar={(v) => onMudar(soDecimal(v))} placeholder={placeholder} erro={erro} modo="decimal" testId={testId} />;
  return (
    <label htmlFor={id} className={`mk-mv__campo mk-ati__entrada${erro ? " mk-ati__campo--erro" : ""}`}>
      <span className="mk-mv__rotulo">{rotulo}{obrigatorio ? <> <span className="req">*</span></> : null}</span>
      <input id={id} type="text" inputMode="decimal" autoComplete="off" value={valor} placeholder={placeholder} aria-invalid={erro || undefined} onChange={(e) => onMudar(soDecimal(e.target.value))} data-testid={testId} />
    </label>
  );
}

/**
 * O total travado ao lado de um campo: "de 🔒 20 ha". No celular é a linha travada do modelo ("Área do pasto · 20 ha").
 * @param {{ texto: string, rotulo: string }} props
 */
export function TotalTravado({ texto, rotulo }) {
  const celular = useCelular();
  if (celular) return <B1Linha rotulo={rotulo} valor={texto} travado />;
  return (
    <>
      <span className="mk-mv__de">{t("activities.de2", "de")}</span>
      <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={rotulo}><Lock size={12} aria-hidden />{texto}</span>
    </>
  );
}

/**
 * A linha com a chave liga/desliga (em `children`) e a explicação embaixo do nome ("Terminou a etapa", "Confirmo o
 * uso"). No celular é a linha de chave do modelo.
 * @param {{ nome: React.ReactNode, nota?: React.ReactNode, testId?: string, children: React.ReactNode }} props
 */
export function LinhaDaChave({ nome, nota = null, testId = undefined, children }) {
  const celular = useCelular();
  if (celular) return <B1Linha rotulo={nome} detalhe={nota} tipo="chave" testId={testId}>{children}</B1Linha>;
  return (
    <div className="mk-ati__chave" data-testid={testId}>
      <span className="mk-ati__chave-txt">
        <span className="mk-ati__chave-nome">{nome}</span>
        {nota ? <span className="mk-ati__chave-nota">{nota}</span> : null}
      </span>
      {children}
    </div>
  );
}

/**
 * Botão de texto ("Usar o que falta", "Escolher lote", "Tirar do lançamento"). No celular é a linha de ação do modelo
 * (`tom` acento ou erro; o "+" só com `comMais`); no computador, o botão com a classe dele.
 * @param {{ children: React.ReactNode, onClick: () => void, classeNoComputador?: string, tom?: "acento"|"erro", comMais?: boolean,
 *   disabled?: boolean, testId?: string, [k: string]: any }} props
 */
export function BotaoDeTexto({ children, onClick, classeNoComputador = undefined, tom = "acento", comMais = false, disabled = false, testId = undefined, ...resto }) {
  const celular = useCelular();
  if (celular) return <B1LinhaAcao rotulo={children} aoTocar={onClick} tom={tom} semIcone={!comMais} desabilitado={disabled} testId={testId} />;
  return <button type="button" className={classeNoComputador} onClick={onClick} disabled={disabled} data-testid={testId} {...resto}>{children}</button>;
}

/**
 * O invólucro que só existe no computador (a fileira "Área feita de 20 ha"). No celular as linhas ficam soltas no
 * cartão, ou dentro de `noCelular` quando vier.
 * @param {{ className: string, noCelular?: string, children: React.ReactNode, [k: string]: any }} props
 */
export function Embrulho({ className, noCelular = "", children, ...resto }) {
  const celular = useCelular();
  if (celular) return noCelular ? <div className={noCelular}>{children}</div> : <>{children}</>;
  return <div className={className} {...resto}>{children}</div>;
}

/**
 * Um dado só de leitura ("Pasto · PASTO 1 · 20 ha"). No celular é a linha cinza do modelo.
 * @param {{ rotulo: React.ReactNode, valor?: React.ReactNode, children?: React.ReactNode, testId?: string, classeNoComputador?: string }} props
 */
export function Dado({ rotulo, valor = undefined, children = undefined, testId = undefined, classeNoComputador = "mk-atp__dado" }) {
  const celular = useCelular();
  const texto = children ?? valor ?? "—";
  const mostrado = texto === "" ? "—" : texto;
  if (celular) return <B1Linha rotulo={rotulo} valor={mostrado} cinza testId={testId} />;
  return (
    <div className={classeNoComputador} data-testid={testId}>
      <span>{rotulo}</span>
      <strong>{mostrado}</strong>
    </div>
  );
}

/**
 * O serviço do lançamento (nome e, embaixo, a fase ou o tipo). No celular é a linha de item do modelo.
 * @param {{ nome: React.ReactNode, sub?: React.ReactNode, testId?: string }} props
 */
export function LinhaDoServico({ nome, sub = null, testId = undefined }) {
  const celular = useCelular();
  if (celular) return <B1Linha rotulo={nome} detalhe={sub} tipo="item" testId={testId} />;
  return (
    <div className="mk-ati__servico" data-testid={testId}>
      <span className="mk-ati__servico-nome">{nome}</span>
      {sub ? <span className="mk-ati__servico-sub">{sub}</span> : null}
    </div>
  );
}

/**
 * O fim de toda tela de item: "Adicionar e incluir outro …" (só ao adicionar) ou "Tirar do lançamento" (ao editar).
 * @param {{ adicionando: boolean, nome: string, onIncluirOutro: () => void, onTirar: () => void, testId: string }} props
 */
function FimDoItem({ adicionando, nome, onIncluirOutro, onTirar, testId }) {
  if (adicionando) return <LancLoteAdicionar onClick={onIncluirOutro} testId={`${testId}-incluir-outro`}>{t("activities.adicionarEIncluir", "Adicionar e incluir {{nome}}", { nome })}</LancLoteAdicionar>;
  return <BotaoDeTexto classeNoComputador="mk-ati__tirar" tom="erro" onClick={onTirar} testId={`${testId}-tirar`}>{t("activities.tirarDoLancamento", "Tirar do lançamento")}</BotaoDeTexto>;
}

/** A nota verde depois de "incluir outro": "UREIA adicionado · 2 no lançamento". @param {{ texto: string|null }} props */
function AvisoAdicionado({ texto }) {
  if (!texto) return null;
  return <LancLoteAviso tom="verde" role="status" data-testid="atividade-item-adicionado">{texto}</LancLoteAviso>;
}

// ─── Produto ─────────────────────────────────────────────────────────────────

/**
 * @param {{ rascunho: any, mudar: (patch: Record<string, any>) => void, erros: string[], produtos: any[], depositos: any[],
 *   fazenda: string, ha: number|null, doses: Map<string, { dose: number, unidade: string }>, devolve: Map<string, number>, outrosUsos: Map<string, number>,
 *   adicionando: boolean, avisoAdicionado: string|null, onIncluirOutro: () => void, onTirar: () => void, escolhaDeLote: boolean }} props
 */
export function TelaProduto({ rascunho, mudar, erros, produtos, depositos, fazenda, ha, doses, devolve, outrosUsos, adicionando, avisoAdicionado, onIncluirOutro, onTirar, escolhaDeLote }) {
  const produto = produtos.find((p) => String(p.id) === String(rascunho.produto_id)) || null;
  const { saldos, carregando: lendoSaldo } = useSaldosDoProduto(fazenda, rascunho.produto_id ? String(rascunho.produto_id) : "");
  const lista = useMemo(() => {
    const base = depositosDoProduto(saldos, depositos, produto);
    // Ao editar, o depósito gravado continua na lista mesmo sem registro de saldo.
    if (rascunho.local_estoque_id && !base.some((d) => d.id === String(rascunho.local_estoque_id))) {
      const dep = depositos.find((d) => String(d.id) === String(rascunho.local_estoque_id));
      base.push({ id: String(rascunho.local_estoque_id), nome: dep?.nome || rascunho.local_nome || t("activities.deposito", "Depósito"), saldo: null });
    }
    return base;
  }, [saldos, depositos, produto, rascunho.local_estoque_id, rascunho.local_nome]);
  // O depósito que já vem escolhido: o único; com mais de um, o de maior saldo (só quando a pessoa ainda não escolheu).
  const padrao = depositoPadrao(lista);
  useEffect(() => {
    if (rascunho.produto_id && !rascunho.local_estoque_id && padrao && !lendoSaldo) mudar({ local_estoque_id: padrao });
  }, [rascunho.produto_id, rascunho.local_estoque_id, padrao, lendoSaldo, mudar]);

  const estoque = produto ? unidadeDeEstoqueDoProduto(produto) : "";
  const un = produto ? unidadeDoEstoque(produto) : "";
  const unidade = rascunho.unidade || estoque;
  const unidades = unidadesDoProduto(produto);
  const quantidade = quantidadeDaLinha(rascunho, produto, ha);
  const est = emEstoque(quantidade, produto, unidade);
  const chave = `${rascunho.produto_id}|${rascunho.local_estoque_id}`;
  const dep = lista.find((d) => d.id === String(rascunho.local_estoque_id)) || null;
  const disponivel = dep && dep.saldo !== null ? q4(dep.saldo + (devolve.get(chave) ?? 0) - (outrosUsos.get(chave) ?? 0)) : null;
  const barra = rascunho.local_estoque_id ? barraDoSaldo(disponivel, est, un) : null;
  const dose = Number(rascunho.dose) > 0 ? Number(rascunho.dose) : null;
  const notaDose = contaDaDose({ ...rascunho, unidade }, produto, ha);
  const temLote = Boolean(produto?.controla_lote) && Boolean(rascunho.local_estoque_id);

  const opcoesProduto = produtos.map((p) => ({
    id: String(p.id),
    rotulo: String(p.nome || "").toUpperCase(),
    detalhe: [p.codigo, doses.has(String(p.id)) ? t("activities.previstoNaEtapa", "Previsto na etapa") : null, unidadeDoEstoque(p)].filter(Boolean).join(" · "),
  }));
  const escolherProduto = (/** @type {string} */ id) => {
    const p = produtos.find((x) => String(x.id) === id);
    const d = doses.get(id) ?? null;
    mudar({ produto_id: id, produto_nome: p?.nome || "", local_estoque_id: "", local_nome: "", unidade: p ? unidadeDeEstoqueDoProduto(p) : "", dose: d?.dose ?? null, dose_unidade: d?.unidade ?? "", manual: !d, quantidade: "", lotes: null });
  };

  return (
    <div className="mk-ati__corpo" data-testid="atividade-tela-produto">
      <AvisoAdicionado texto={avisoAdicionado} />
      <Cartao titulo={t("activities.produto", "Produto")}>
        <CampoEscolha rotulo={t("activities.produto", "Produto")} obrigatorio valor={String(rascunho.produto_id || "")} opcoes={opcoesProduto} onEscolher={escolherProduto} vazio={t("activities.escolherOProduto", "Escolher o produto")} erro={erros.includes("produto")} testId="atividade-produto" dica={t("activities.pesquisarProduto", "Pesquisar produto…")} textoVazio={t("activities.nenhumProdutoAtivo", "Nenhum produto ativo")} />
        <CampoEscolha
          rotulo={t("activities.deposito", "Depósito")}
          obrigatorio
          travado={!produto}
          textoTravado={t("inventory.escolhaOProduto", "Escolha o produto")}
          valor={String(rascunho.local_estoque_id || "")}
          opcoes={lista.map((d) => ({ id: d.id, rotulo: String(d.nome || "").toUpperCase(), detalhe: d.saldo === null ? null : t("activities.saldo", "Saldo {{saldo}} {{un}}", { saldo: numeroBr(d.saldo), un }), alerta: d.saldo !== null && d.saldo <= 0 }))}
          onEscolher={(id) => mudar({ local_estoque_id: id, lotes: null })}
          vazio={lendoSaldo ? t("activities.lendoOsDepositos", "Lendo os depósitos…") : t("activities.escolherODeposito", "Escolher o depósito")}
          erro={erros.includes("deposito")}
          testId="atividade-deposito"
          textoVazio={t("activities.nenhumDepositoTemEsteProduto", "Nenhum depósito tem este produto")}
        />
        <CampoEscolha
          rotulo={t("common.unidade", "Unidade")}
          travado={!produto || unidades.length <= 1}
          textoTravado={produto ? unidade : "—"}
          valor={unidade}
          opcoes={unidades}
          onEscolher={(id) => mudar(rascunho.manual || !dose ? { unidade: id, quantidade: converterQuantidade(quantidade, produto, unidade, id), manual: true } : { unidade: id })}
          testId="atividade-unidade"
          semPesquisa
        />
        <CampoNumero
          rotulo={t("activities.quantidade2", "Quantidade{{valor}}", { valor: produto ? ` (${unidade === estoque ? un : unidade})` : "" })}
          obrigatorio
          valor={quantidade}
          onMudar={(v) => mudar({ quantidade: v, manual: true, lotes: null })}
          erro={erros.includes("quantidade")}
          testId="atividade-quantidade"
        />
        {dose && produto && notaDose ? (
          // D-PROD-567: a dose na unidade do planejamento (ex.: SC/ha) e o resultado na unidade da linha, pela mesma conta da quantidade.
          <Nota testId="atividade-dose">
            {notaDose.resultado !== null ? <>{tn("activities.doseHaHa", "Dose {{dose}} {{unidadeDose}}/ha × {{ha}} ha =", { dose: notaDose.dose, unidadeDose: notaDose.unidadeDose, ha: notaDose.ha })} <b>{notaDose.resultado} {notaDose.unidadeResultado}</b></> : <>{tn("activities.doseHaInformeAAreaFeitaPara", "Dose {{dose}} {{unidadeDose}}/ha: informe a área feita para fazer a conta", { dose: notaDose.dose, unidadeDose: notaDose.unidadeDose })}</>}
          </Nota>
        ) : null}
        {produto && unidade !== estoque && est !== null ? (
          <p className="mk-ati__conta" data-testid="atividade-em-estoque">{tn("activities.noEstoque", "= {{est}} {{un}} no estoque", { est: numeroBr(est), un })}</p>
        ) : null}
        {barra ? (
          <div className="mk-ati__saldo" data-testid="atividade-saldo">
            <div className={`mk-ati__barra is-${barra.tom}`} aria-hidden="true"><span style={{ width: `${barra.pct}%` }} /></div>
            <span className={`mk-ati__saldo-txt is-${barra.tom}`}>{barra.texto}</span>
          </div>
        ) : null}
      </Cartao>
      {temLote ? (
        <LoteDoProduto
          fazenda={fazenda}
          produtoId={String(rascunho.produto_id)}
          localId={String(rascunho.local_estoque_id)}
          total={est}
          un={un}
          escolha={rascunho.lotes}
          onEscolha={(lotes) => mudar({ lotes })}
          erro={erros.includes("lote")}
          podeEscolher={escolhaDeLote}
        />
      ) : null}
      <FimDoItem adicionando={adicionando} nome={t("activities.outroProduto", "outro produto")} onIncluirOutro={onIncluirOutro} onTirar={onTirar} testId="atividade-produto" />
    </div>
  );
}

/**
 * Lote do produto que controla lote: AUTOMÁTICO pelo vencimento (o mais velho primeiro, o vencido entra, só com o
 * nome em vermelho, sem aviso nem confirmação) ou escolhido lote a lote ("Usando X de Y"; a soma tem de fechar).
 * @param {{ fazenda: string, produtoId: string, localId: string, total: number|null, un: string, escolha: Array<{ id: string, quantidade: string }>|null,
 *   onEscolha: (e: Array<{ id: string, quantidade: string }>|null) => void, erro: boolean, podeEscolher: boolean }} props
 */
export function LoteDoProduto({ fazenda, produtoId, localId, total, un, escolha, onEscolha, erro, podeEscolher }) {
  const { lotes, carregando } = useLotesDoProduto(fazenda, produtoId, localId, true);
  const conta = contaDosLotes({ lotes: lotes ?? [], total, escolha });
  const manual = Array.isArray(escolha);
  const escolher = () => {
    const auto = contaDosLotes({ lotes: lotes ?? [], total, escolha: null });
    onEscolha((lotes ?? []).map((l) => ({ id: String(l.id), quantidade: numeroNoCampo(auto.fatias.find((f) => f.id === String(l.id))?.quantidade ?? "") })));
  };
  const acao =
    lotes && lotes.length && podeEscolher ? (
      <BotaoDeTexto classeNoComputador="mk-ati__link" onClick={manual ? () => onEscolha(null) : escolher} testId="atividade-lote-alternar">
        {manual ? t("activities.voltarParaAutomatico", "Voltar para automático") : t("activities.escolherLote", "Escolher lote")}
      </BotaoDeTexto>
    ) : null;
  let corpo;
  if (carregando) corpo = <Nota>{t("activities.lendoOsLotes", "Lendo os lotes…")}</Nota>;
  else if (!lotes) corpo = <Nota>{t("activities.naoDeuParaLerOsLotesAgora", "Não deu para ler os lotes agora. Ao lançar, sai pelo vencimento (o mais velho primeiro).")}</Nota>;
  else if (!lotes.length) corpo = <Nota alerta>{t("activities.nenhumLoteComSaldoNesteDeposito", "Nenhum lote com saldo neste depósito.")}</Nota>;
  else if (!manual) {
    corpo = !(Number(total) > 0) ? (
      <Nota>{t("activities.informeAQuantidadeParaVerDeQual", "Informe a quantidade para ver de qual lote sai.")}</Nota>
    ) : (
      <div className="mk-ati__auto" data-testid="atividade-lote-auto">
        <span className="mk-ati__auto-tit">{t("activities.automaticoPeloVencimento", "Automático pelo vencimento")}</span>
        {conta.fatias.map((f) => (
          <span key={f.id} className="mk-ati__auto-lin">
            <b className={f.vencido ? "is-vencido" : undefined}>{f.nome}</b> · {numeroBr(f.quantidade)} {un}
          </span>
        ))}
      </div>
    );
  } else {
    corpo = (
      <div data-testid="atividade-lote-manual">
        {lotes.map((l) => {
          const f = escolha?.find((x) => x.id === String(l.id));
          const validade = l.data_validade ? (l.vencido ? t("livestock.vencidoEm", "Vencido em {{dia}}", { dia: diaBr(l.data_validade) }) : t("livestock.venceEm", "Vence {{dia}}", { dia: diaBr(l.data_validade) })) : t("livestock.semValidade", "Sem validade");
          return (
            <LinhaItem
              key={l.id}
              className="mk-ati__lote"
              nome={l.lote_fabricante || t("activities.semNumero", "Sem número")}
              sub={validade}
              subClasse={`mk-ati__lote-venc${l.vencido ? " is-vencido" : ""}`}
              alerta={Boolean(l.vencido)}
              total={numeroBr(l.quantidade_disponivel)}
              totalRotulo={t("inventory.saldoDoLote", "saldo do lote {{saldo}}", { saldo: numeroBr(l.quantidade_disponivel) })}
            >
              <input
                type="text"
                inputMode="decimal"
                className="mk-mv__qtd-ed"
                aria-label={t("inventory.quantidadeDoLoteN", "Quantidade do lote {{lote}}", { lote: l.lote_fabricante || "" }).trim()}
                value={f?.quantidade ?? ""}
                placeholder="0"
                onChange={(e) => {
                  const v = soDecimal(e.target.value);
                  onEscolha((escolha ?? []).map((x) => (x.id === String(l.id) ? { ...x, quantidade: v } : x)));
                }}
              />
            </LinhaItem>
          );
        })}
        <Resumo rotulo={t("activities.usando", "Usando")} testId="atividade-lote-usando">{t("activities.de", "{{soma}} de {{total}} {{un}}", { soma: numeroBr(conta.soma), total: numeroBr(total ?? 0), un })}</Resumo>
      </div>
    );
  }
  return (
    <Cartao titulo={t("activities.lote", "Lote")} acao={acao} testId="atividade-lote">
      {corpo}
      {lotes && lotes.length && conta.erro && (manual || erro) ? <Nota alerta testId="atividade-lote-erro">{conta.erro}</Nota> : null}
    </Cartao>
  );
}

// ─── Máquina ─────────────────────────────────────────────────────────────────

const nomeComFrota = (/** @type {any} */ b) => [b?.codigo_frota, b?.nome].filter(Boolean).join(" · ").toUpperCase();

/**
 * D-PROD-561 — o cartão "Horímetro" é opcional: a "Hora inicial" já vem com a última hora lançada da máquina e dá
 * para trocar; a "Hora final" é opcional e as "Horas trabalhadas" saem da conta. A inicial não pode ser menor que a
 * última lançada.
 *
 * O cartão "O que esta máquina fez" guarda o particular de cada máquina: quem operou (já vem com o operador do
 * lançamento), o serviço (só quando o grupo da atividade tem mais de um) e quanto ela fez (opcional).
 * @param {{ rascunho: any, mudar: (patch: Record<string, any>) => void, erros: string[], maquinas: any[], implementos: any[],
 *   leitura: { carregando: boolean, info: any }|undefined, data: string, adicionando: boolean, avisoAdicionado: string|null,
 *   onIncluirOutro: () => void, onTirar: () => void, onEscolherMaquina?: (maquina: any) => void,
 *   operadores?: Array<{ id: string, rotulo: string, detalhe?: string|null }>, servicos?: Array<{ id: string, rotulo: string, detalhe?: string|null }>,
 *   unidadeFeita?: string }} props
 */
export function TelaMaquina({ rascunho, mudar, erros, maquinas, implementos, leitura, data, adicionando, avisoAdicionado, onIncluirOutro, onTirar, onEscolherMaquina, operadores = [], servicos = [], unidadeFeita = "ha" }) {
  const conta = contaDaMaquina(rascunho, leitura, { inicialEditavel: true });
  // D-PROD-567: os textos pelo medidor da máquina (horímetro, odômetro ou contador de ciclos).
  const medidor = textosDoMedidor(leitura?.info?.medidor_tipo || maquinas.find((m) => String(m.id) === String(rascunho.bem_id))?.medidor_tipo, conta.unidade);
  const unidade = medidor.unidade;
  const aviso = conta.final !== null ? avisoDoHorimetro({ inicial: conta.inicial, final: conta.final, dataAnterior: conta.anteriorData, data }) : null;
  // A última hora lançada entra no campo assim que chega, se a pessoa ainda não mexeu nele. Se a data muda, a última
  // hora é a da data nova: o valor que veio sozinho é trocado; o digitado pela pessoa fica.
  const anterior = conta.anterior;
  useEffect(() => {
    if (rascunho.inicial_mexida) return;
    const novo = anterior === null ? "" : numeroNoCampo(anterior);
    const atual = String(rascunho.leitura_inicial ?? "");
    if (atual === novo) return;
    if (atual.trim() && atual !== String(rascunho.inicial_auto ?? "")) return;
    mudar({ leitura_inicial: novo, inicial_auto: novo });
  }, [anterior, rascunho.inicial_mexida, rascunho.leitura_inicial, rascunho.inicial_auto, mudar]);
  const opcoesMaquina = maquinas.map((m) => ({ id: String(m.id), rotulo: nomeComFrota(m), detalhe: m.medidor_tipo === "ODOMETRO" ? t("activities.odometro", "Odômetro") : m.medidor_tipo ? t("activities.horimetro", "Horímetro") : t("activities.semMedidor", "Sem medidor") }));
  if (rascunho.bem_id && !opcoesMaquina.some((o) => o.id === String(rascunho.bem_id))) opcoesMaquina.unshift({ id: String(rascunho.bem_id), rotulo: String(rascunho.bem_nome || "—").toUpperCase(), detalhe: t("activities.inativa", "Inativa") });
  const opcoesImplemento = [{ id: "", rotulo: t("activities.nenhum", "NENHUM"), detalhe: t("activities.soAMaquina", "Só a máquina") }, ...implementos.map((i) => ({ id: String(i.id), rotulo: String(i.nome || "").toUpperCase(), detalhe: i.codigo_frota ? t("activities.implemento2", "Implemento · {{codigo_frota}}", { codigo_frota: i.codigo_frota }) : t("activities.implemento", "Implemento") }))];
  if (rascunho.implemento_bem_id && !opcoesImplemento.some((o) => o.id === String(rascunho.implemento_bem_id))) opcoesImplemento.push({ id: String(rascunho.implemento_bem_id), rotulo: String(rascunho.implemento_nome || "—").toUpperCase(), detalhe: t("common.inativo", "Inativo") });
  const horas = conta.uso !== null && conta.uso > 0 ? `${numeroBr(conta.uso)} ${unidade}` : "—";
  return (
    <div className="mk-ati__corpo" data-testid="atividade-tela-maquina">
      <AvisoAdicionado texto={avisoAdicionado} />
      <Cartao titulo={t("activities.maquina", "Máquina")}>
        <CampoEscolha
          rotulo={t("activities.maquina", "Máquina")}
          obrigatorio
          valor={String(rascunho.bem_id || "")}
          opcoes={opcoesMaquina}
          onEscolher={(id) => {
            const m = maquinas.find((x) => String(x.id) === id);
            mudar({ bem_id: id, bem_nome: m?.nome || "", leitura_inicial: "", inicial_auto: "", inicial_mexida: false, confirmar_salto: false });
            onEscolherMaquina?.(m ?? null);
          }}
          vazio={t("activities.escolherAMaquina", "Escolher a máquina")}
          erro={erros.includes("bem")}
          testId="atividade-maquina"
          textoVazio={t("activities.nenhumaMaquinaAtiva", "Nenhuma máquina ativa")}
        />
        <CampoEscolha
          rotulo={t("activities.implemento", "Implemento")}
          valor={String(rascunho.implemento_bem_id || "")}
          opcoes={opcoesImplemento}
          onEscolher={(id) => mudar({ implemento_bem_id: id, implemento_nome: implementos.find((i) => String(i.id) === id)?.nome || "" })}
          testId="atividade-implemento"
          dica={t("activities.pesquisarImplemento", "Pesquisar implemento…")}
        />
      </Cartao>
      <Cartao titulo={t("activities.oQueEstaMaquinaFez", "O que esta máquina fez")} testId="atividade-maquina-particular">
        <CampoEscolha
          rotulo={t("activities.operador", "Operador")}
          valor={String(rascunho.operador_id || "")}
          opcoes={operadores}
          onEscolher={(id) => mudar({ operador_id: id, operador_nome: operadores.find((o) => o.id === id)?.rotulo || "" })}
          vazio={t("activities.escolherQuemOperou", "Escolher quem operou")}
          testId="atividade-maquina-operador"
          dica={t("activities.pesquisarOperador", "Pesquisar operador…")}
          textoVazio={t("activities.nenhumOperador", "Nenhum operador")}
        />
        {servicos.length > 1 ? (
          <CampoEscolha
            rotulo={t("activities.servico", "Serviço")}
            valor={String(rascunho.servico_tipo_id || "")}
            opcoes={servicos}
            onEscolher={(id) => mudar({ servico_tipo_id: id, servico_nome: servicos.find((o) => o.id === id)?.rotulo || "" })}
            vazio={t("activities.oMesmoDaAtividade", "O mesmo da atividade")}
            testId="atividade-maquina-servico"
            dica={t("activities.pesquisarServico", "Pesquisar serviço…")}
          />
        ) : null}
        <CampoNumero rotulo={t("activities.feitoPorEla", "Feito por ela ({{unidadeFeita}})", { unidadeFeita })} placeholder={t("activities.opcional", "Opcional")} valor={rascunho.area_feita || ""} onMudar={(v) => mudar({ area_feita: v })} testId="atividade-maquina-feito" />
      </Cartao>
      {rascunho.bem_id ? (
        <Cartao titulo={<>{medidor.cartao} <span className="mk-ati-sa__opcional">{t("activities.opcional2", "opcional")}</span></>} testId="atividade-horimetro">
          {leitura?.carregando ? <Nota>{medidor.lendo}</Nota> : null}
          <CampoNumero
            rotulo={medidor.inicial}
            valor={rascunho.leitura_inicial || ""}
            onMudar={(v) => mudar({ leitura_inicial: v, inicial_mexida: true, confirmar_salto: false })}
            erro={erros.includes("inicial") || conta.menorQueAnterior}
            testId="atividade-inicial"
          />
          {conta.menorQueAnterior ? (
            <Nota alerta testId="atividade-inicial-menor">{tn("activities.aHoraInicialNaoPodeSerMenor2", "A hora inicial não pode ser menor que a última lançada ({{anterior}}).", { anterior: numeroBr(conta.anterior) })}</Nota>
          ) : conta.anterior !== null && conta.anteriorData ? (
            <Nota testId="atividade-inicial-nota">{tn("activities.ultimaHoraLancadaDestaMaquinaEm", "Última hora lançada desta máquina, em {{anteriorData}}.", { anteriorData: diaBr(conta.anteriorData) })}</Nota>
          ) : null}
          <CampoNumero rotulo={medidor.final} placeholder={t("activities.opcional", "Opcional")} valor={rascunho.leitura_final || ""} onMudar={(v) => mudar({ leitura_final: v, confirmar_salto: false })} erro={erros.includes("final")} testId="atividade-final" />
          <CampoEscolha rotulo={medidor.uso} travado textoTravado={horas} valor="" opcoes={[]} onEscolher={() => {}} testId="atividade-horas-trabalhadas" />
          {aviso ? <Nota alerta>{aviso}</Nota> : null}
          {conta.saltoGrande ? (
            <LinhaDaChave nome={t("activities.confirmoOUsoDe", "Confirmo o uso de {{uso}} {{unidade}}", { uso: numeroBr(conta.uso), unidade })} nota={t("activities.passaDoMaximoDoTipoDaMaquina", "Passa do máximo do tipo da máquina ({{teto}} {{unidade}}).", { teto: numeroBr(conta.teto), unidade })}>
              <ToggleSwitch checked={Boolean(rascunho.confirmar_salto)} onChange={(v) => mudar({ confirmar_salto: Boolean(v) })} ariaLabel={t("activities.confirmoOUso", "Confirmo o uso")} />
            </LinhaDaChave>
          ) : null}
        </Cartao>
      ) : null}
      <FimDoItem adicionando={adicionando} nome={t("activities.outraMaquina", "outra máquina")} onIncluirOutro={onIncluirOutro} onTirar={onTirar} testId="atividade-maquina" />
    </div>
  );
}

// ─── Pessoa ──────────────────────────────────────────────────────────────────

/**
 * @param {{ rascunho: any, mudar: (patch: Record<string, any>) => void, erros: string[], funcionarios: any[], adicionando: boolean,
 *   avisoAdicionado: string|null, onIncluirOutro: () => void, onTirar: () => void }} props
 */
export function TelaPessoa({ rascunho, mudar, erros, funcionarios, adicionando, avisoAdicionado, onIncluirOutro, onTirar }) {
  const diaria = rascunho.unidade === "DIARIA";
  const opcoes = funcionarios.map((f) => ({ id: String(f.id), rotulo: String(f.nome || "").toUpperCase(), detalhe: f.funcionario_tipo === "DIARISTA" ? t("activities.diarista", "Diarista") : f.cargo || null }));
  if (rascunho.parceiro_id && !opcoes.some((o) => o.id === String(rascunho.parceiro_id))) opcoes.unshift({ id: String(rascunho.parceiro_id), rotulo: String(rascunho.parceiro_nome || "—").toUpperCase(), detalhe: t("common.inativo", "Inativo") });
  const q = parseDecimalPtBR(rascunho.quantidade);
  return (
    <div className="mk-ati__corpo" data-testid="atividade-tela-pessoa">
      <AvisoAdicionado texto={avisoAdicionado} />
      <Cartao titulo={t("activities.maoDeObra", "Mão de obra")}>
        <CampoEscolha
          rotulo={t("activities.pessoa", "Pessoa")}
          obrigatorio
          valor={String(rascunho.parceiro_id || "")}
          opcoes={opcoes}
          onEscolher={(id) => {
            const f = funcionarios.find((x) => String(x.id) === id);
            mudar({ parceiro_id: id, parceiro_nome: f?.nome || "", unidade: f?.funcionario_tipo === "DIARISTA" ? "DIARIA" : "HORA" });
          }}
          vazio={t("activities.escolherAPessoa", "Escolher a pessoa")}
          erro={erros.includes("pessoa")}
          testId="atividade-pessoa"
          textoVazio={t("activities.nenhumFuncionarioAtivo", "Nenhum funcionário ativo")}
        />
        <Escolhas titulo={t("activities.comoConta", "Como conta")} opcoes={[{ valor: "HORA", rotulo: t("activities.porHora", "Por hora") }, { valor: "DIARIA", rotulo: t("activities.porDiaria", "Por diária") }]} value={diaria ? "DIARIA" : "HORA"} onChange={(v) => mudar({ unidade: v })} />
        <CampoNumero rotulo={diaria ? t("activities.diarias", "Diárias") : t("activities.horas", "Horas")} obrigatorio valor={rascunho.quantidade || ""} onMudar={(v) => mudar({ quantidade: v })} erro={erros.includes("quantidade")} testId="atividade-pessoa-quantidade" />
        {diaria ? <Nota alerta={q !== null && q > DIARIAS_MAX}>{tn("activities.diariasDe1A", "Diárias de 1 a {{DIARIAS_MAX}}.", { DIARIAS_MAX })}</Nota> : null}
      </Cartao>
      <FimDoItem adicionando={adicionando} nome={t("activities.outraPessoa", "outra pessoa")} onIncluirOutro={onIncluirOutro} onTirar={onTirar} testId="atividade-pessoa" />
    </div>
  );
}
