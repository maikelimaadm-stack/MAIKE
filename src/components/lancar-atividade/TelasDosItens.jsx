import React, { useEffect, useMemo } from "react";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { B1Conteudo, B1TituloInterno } from "@/components/cadastro/base1/B1Linha";
import { B1Linha, B1LinhaAcao, B1LinhaTexto, B1LinhaValor, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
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

/**
 * D-PROD-540 — as telas cheias dos itens do lançamento de atividades (desenho aprovado): Produto, Máquina e Pessoa.
 * Cada uma é um cartão de campos no padrão dos lançamentos de lote; a escolha do produto, do depósito, da unidade,
 * da máquina, do implemento e da pessoa é um campo que abre a lista (com pesquisa). O ✓ do cabeçalho adiciona (ou
 * salva) o item; "Adicionar e incluir outro" grava e abre a tela vazia; "Tirar do lançamento" fica dentro da tela.
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular as telas desenham só com as peças do modelo — cartões, linhas de
 * escolha (`CampoEscolha`), de digitar (`CampoNumero`), de leitura, de chave e de ação (incluir outro, tirar). No
 * computador e no tablet, o desenho de sempre.
 */

// R17: os ícones vêm da biblioteca única.
const Lock = ICONE_DO_STATUS.travado.web;

/** Campo de digitar número no mesmo campo cinza. @param {{ rotulo: string, valor: string, onMudar: (v: string) => void, placeholder?: string, erro?: boolean, testId?: string, obrigatorio?: boolean }} props */
export function CampoNumero({ rotulo, valor, onMudar, placeholder = "", erro = false, testId, obrigatorio = false }) {
  const id = React.useId();
  const celular = useCelular();
  // No celular é a linha de digitar do modelo: o vazio é o do modelo ("0,00") e a unidade do nome vai para o lado do valor.
  if (celular) return <B1LinhaTexto rotulo={rotulo} obrigatorio={obrigatorio} valor={valor} onMudar={(v) => onMudar(soDecimal(v))} erro={erro} modo="decimal" testId={testId} />;
  return (
    <label htmlFor={id} className={`mk-mv__campo mk-ati__entrada${erro ? " mk-ati__campo--erro" : ""}`}>
      <span className="mk-mv__rotulo">{rotulo}{obrigatorio ? <> <span className="req">*</span></> : null}</span>
      <input id={id} type="text" inputMode="decimal" autoComplete="off" value={valor} placeholder={placeholder} aria-invalid={erro || undefined} onChange={(e) => onMudar(soDecimal(e.target.value))} data-testid={testId} />
    </label>
  );
}

/**
 * O total travado ao lado de um campo: "de 🔒 20 ha". No celular é a linha só de leitura do modelo, embaixo do campo
 * ("Área do pasto · 20 ha").
 * @param {{ texto: string, rotulo: string }} props
 */
export function TotalTravado({ texto, rotulo }) {
  const celular = useCelular();
  if (celular) return <B1LinhaValor rotulo={rotulo} valor={texto} />;
  return (
    <>
      <span className="mk-mv__de">de</span>
      <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={rotulo}><Lock size={12} aria-hidden />{texto}</span>
    </>
  );
}

/**
 * A linha com a chave liga/desliga e a explicação embaixo do nome ("Terminou a etapa", "Confirmo o uso"). No celular é
 * a linha de chave do modelo; no computador, o desenho de sempre.
 * @param {{ nome: React.ReactNode, nota: React.ReactNode, ligada: boolean, onMudar: (v: boolean) => void, ariaLabel: string, testId?: string }} props
 */
export function LinhaDaChave({ nome, nota, ligada, onMudar, ariaLabel, testId = undefined }) {
  const celular = useCelular();
  const chave = <ToggleSwitch checked={ligada} onChange={(v) => onMudar(Boolean(v))} ariaLabel={ariaLabel} />;
  if (celular) return <B1Linha rotulo={nome} detalhe={nota} tipo="chave" testId={testId}>{chave}</B1Linha>;
  return (
    <div className="mk-ati__chave" data-testid={testId}>
      <span className="mk-ati__chave-txt">
        <span className="mk-ati__chave-nome">{nome}</span>
        <span className="mk-ati__chave-nota">{nota}</span>
      </span>
      {chave}
    </div>
  );
}

/**
 * Ação de texto ("Usar o que falta", "Escolher lote", "Tentar de novo"). `noTitulo`: fica à direita do título do
 * cartão ("Repetir último"). No celular, dentro do cartão é a linha de ação do modelo (sem o "+") e no título é a
 * ação de texto do título; no computador, o link de sempre.
 * @param {{ rotulo: React.ReactNode, onClick: () => void, noTitulo?: boolean, testId?: string }} props
 */
export function AcaoDeTexto({ rotulo, onClick, noTitulo = false, testId = undefined }) {
  const celular = useCelular();
  if (celular && noTitulo) return <button type="button" className="b1l-secao__acao" onClick={onClick} data-testid={testId}>{rotulo}</button>;
  if (celular) return <B1LinhaAcao rotulo={rotulo} aoTocar={onClick} semIcone testId={testId} />;
  return <button type="button" className="mk-ati__link" onClick={onClick} data-testid={testId}>{rotulo}</button>;
}

/**
 * O corpo da tela do item. No celular não desenha nada (o lugar da linha cuida da tela); no computador, a coluna de
 * sempre.
 * @param {{ testId: string, children: React.ReactNode }} props
 */
function CorpoDoItem({ testId, children }) {
  const celular = useCelular();
  return <div className={celular ? undefined : "mk-ati__corpo"} data-testid={testId}>{children}</div>;
}

/**
 * O fim de toda tela de item: "Adicionar e incluir outro …" (só ao adicionar) ou "Tirar do lançamento" (ao editar).
 * No celular, a linha de ação do modelo no cartão dela (verde para incluir, vermelha para tirar).
 * @param {{ adicionando: boolean, nome: string, onIncluirOutro: () => void, onTirar: () => void, testId: string }} props
 */
function FimDoItem({ adicionando, nome, onIncluirOutro, onTirar, testId }) {
  const celular = useCelular();
  if (celular) {
    return (
      <B1LinhasGrupo>
        {adicionando ? (
          <B1LinhaAcao rotulo={`Adicionar e incluir ${nome}`} aoTocar={onIncluirOutro} testId={`${testId}-incluir-outro`} />
        ) : (
          <B1LinhaAcao rotulo="Tirar do lançamento" aoTocar={onTirar} tom="erro" semIcone testId={`${testId}-tirar`} />
        )}
      </B1LinhasGrupo>
    );
  }
  if (adicionando) return <LancLoteAdicionar onClick={onIncluirOutro} testId={`${testId}-incluir-outro`}>{`Adicionar e incluir ${nome}`}</LancLoteAdicionar>;
  return <button type="button" className="mk-ati__tirar" onClick={onTirar} data-testid={`${testId}-tirar`}>Tirar do lançamento</button>;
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
      base.push({ id: String(rascunho.local_estoque_id), nome: dep?.nome || rascunho.local_nome || "Depósito", saldo: null });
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
  const celular = useCelular();

  const opcoesProduto = produtos.map((p) => ({
    id: String(p.id),
    rotulo: String(p.nome || "").toUpperCase(),
    detalhe: [p.codigo, doses.has(String(p.id)) ? "Previsto na etapa" : null, unidadeDoEstoque(p)].filter(Boolean).join(" · "),
  }));
  const escolherProduto = (/** @type {string} */ id) => {
    const p = produtos.find((x) => String(x.id) === id);
    const d = doses.get(id) ?? null;
    mudar({ produto_id: id, produto_nome: p?.nome || "", local_estoque_id: "", local_nome: "", unidade: p ? unidadeDeEstoqueDoProduto(p) : "", dose: d?.dose ?? null, dose_unidade: d?.unidade ?? "", manual: !d, quantidade: "", lotes: null });
  };

  return (
    <CorpoDoItem testId="atividade-tela-produto">
      <AvisoAdicionado texto={avisoAdicionado} />
      <Cartao titulo="Produto">
        <CampoEscolha rotulo="Produto" obrigatorio valor={String(rascunho.produto_id || "")} opcoes={opcoesProduto} onEscolher={escolherProduto} vazio="Escolher o produto" erro={erros.includes("produto")} testId="atividade-produto" dica="Pesquisar produto…" textoVazio="Nenhum produto ativo" />
        <CampoEscolha
          rotulo="Depósito"
          obrigatorio
          travado={!produto}
          textoTravado="Escolha o produto"
          valor={String(rascunho.local_estoque_id || "")}
          opcoes={lista.map((d) => ({ id: d.id, rotulo: String(d.nome || "").toUpperCase(), detalhe: d.saldo === null ? null : `Saldo ${numeroBr(d.saldo)} ${un}`, alerta: d.saldo !== null && d.saldo <= 0 }))}
          onEscolher={(id) => mudar({ local_estoque_id: id, lotes: null })}
          vazio={lendoSaldo ? "Lendo os depósitos…" : "Escolher o depósito"}
          erro={erros.includes("deposito")}
          testId="atividade-deposito"
          textoVazio="Nenhum depósito tem este produto"
        />
        <CampoEscolha
          rotulo="Unidade"
          travado={!produto || unidades.length <= 1}
          textoTravado={produto ? unidade : "—"}
          valor={unidade}
          opcoes={unidades}
          onEscolher={(id) => mudar(rascunho.manual || !dose ? { unidade: id, quantidade: converterQuantidade(quantidade, produto, unidade, id), manual: true } : { unidade: id })}
          testId="atividade-unidade"
          semPesquisa
        />
        <CampoNumero
          rotulo={`Quantidade${produto ? ` (${unidade === estoque ? un : unidade})` : ""}`}
          obrigatorio
          valor={quantidade}
          onMudar={(v) => mudar({ quantidade: v, manual: true, lotes: null })}
          erro={erros.includes("quantidade")}
          testId="atividade-quantidade"
        />
        {dose && produto && notaDose ? (
          // D-PROD-567: a dose na unidade do planejamento (ex.: SC/ha) e o resultado na unidade da linha, pela mesma conta da quantidade.
          <Nota testId="atividade-dose">
            {notaDose.resultado !== null ? <>Dose {notaDose.dose} {notaDose.unidadeDose}/ha × {notaDose.ha} ha = <b>{notaDose.resultado} {notaDose.unidadeResultado}</b></> : <>Dose {notaDose.dose} {notaDose.unidadeDose}/ha: informe a área feita para fazer a conta</>}
          </Nota>
        ) : null}
        {produto && unidade !== estoque && est !== null ? (
          celular ? <Nota testId="atividade-em-estoque">= {numeroBr(est)} {un} no estoque</Nota> : <p className="mk-ati__conta" data-testid="atividade-em-estoque">= {numeroBr(est)} {un} no estoque</p>
        ) : null}
        {barra ? (
          // No celular a barra é um bloco de conteúdo do cartão (só ganha o recuo do modelo).
          <B1Conteudo classeNoComputador="mk-ati__saldo" className={celular ? "mk-ati__saldo" : ""} data-testid="atividade-saldo">
            <div className={`mk-ati__barra is-${barra.tom}`} aria-hidden="true"><span style={{ width: `${barra.pct}%` }} /></div>
            <span className={`mk-ati__saldo-txt is-${barra.tom}`}>{barra.texto}</span>
          </B1Conteudo>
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
      <FimDoItem adicionando={adicionando} nome="outro produto" onIncluirOutro={onIncluirOutro} onTirar={onTirar} testId="atividade-produto" />
    </CorpoDoItem>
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
  const celular = useCelular();
  const conta = contaDosLotes({ lotes: lotes ?? [], total, escolha });
  const manual = Array.isArray(escolha);
  const escolher = () => {
    const auto = contaDosLotes({ lotes: lotes ?? [], total, escolha: null });
    onEscolha((lotes ?? []).map((l) => ({ id: String(l.id), quantidade: numeroNoCampo(auto.fatias.find((f) => f.id === String(l.id))?.quantidade ?? "") })));
  };
  const acao =
    lotes && lotes.length && podeEscolher ? (
      <AcaoDeTexto noTitulo rotulo={manual ? "Voltar para automático" : "Escolher lote"} onClick={manual ? () => onEscolha(null) : escolher} testId="atividade-lote-alternar" />
    ) : null;
  let corpo;
  if (carregando) corpo = <Nota>Lendo os lotes…</Nota>;
  else if (!lotes) corpo = <Nota>Não deu para ler os lotes agora. Ao lançar, sai pelo vencimento (o mais velho primeiro).</Nota>;
  else if (!lotes.length) corpo = <Nota alerta>Nenhum lote com saldo neste depósito.</Nota>;
  else if (!manual) {
    corpo = !(Number(total) > 0) ? (
      <Nota>Informe a quantidade para ver de qual lote sai.</Nota>
    ) : celular ? (
      // No celular: o título interno e uma linha por lote usado; o vencido só com o nome em vermelho, sem aviso.
      <div data-testid="atividade-lote-auto">
        <B1TituloInterno titulo="Automático pelo vencimento" />
        {conta.fatias.map((f) => (
          <B1LinhaValor key={f.id} rotulo={f.vencido ? <span className="mk-ati__vencido">{f.nome}</span> : f.nome} valor={`${numeroBr(f.quantidade)} ${un}`} />
        ))}
      </div>
    ) : (
      <div className="mk-ati__auto" data-testid="atividade-lote-auto">
        <span className="mk-ati__auto-tit">Automático pelo vencimento</span>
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
          const caixa = (
            <input
              type="text"
              inputMode="decimal"
              className={celular ? undefined : "mk-mv__qtd-ed"}
              aria-label={`Quantidade do lote ${l.lote_fabricante || ""}`.trim()}
              value={f?.quantidade ?? ""}
              placeholder="0"
              onChange={(e) => {
                const v = soDecimal(e.target.value);
                onEscolha((escolha ?? []).map((x) => (x.id === String(l.id) ? { ...x, quantidade: v } : x)));
              }}
            />
          );
          const validade = l.data_validade ? `${l.vencido ? "Vencido em" : "Vence"} ${diaBr(l.data_validade)}` : "Sem validade";
          // No celular: a linha de item do modelo (o lote, a validade embaixo — vermelha no vencido — e "X de saldo").
          if (celular) {
            return (
              <LinhaItem key={l.id} nome={l.lote_fabricante || "Sem número"} sub={validade} alerta={Boolean(l.vencido)} total={numeroBr(l.quantidade_disponivel)} totalRotulo={`saldo do lote ${numeroBr(l.quantidade_disponivel)}`}>
                {caixa}
              </LinhaItem>
            );
          }
          return (
            <div key={l.id} className="mk-mv__cat mk-ati__lote">
              <span className="mk-mv__cat-txt">
                <span className="mk-mv__cat-nome">{l.lote_fabricante || "Sem número"}</span>
                <span className={`mk-ati__lote-venc${l.vencido ? " is-vencido" : ""}`}>{validade}</span>
              </span>
              <span className="mk-mv__qtd">
                {caixa}
                <TotalTravado texto={numeroBr(l.quantidade_disponivel)} rotulo={`saldo do lote ${numeroBr(l.quantidade_disponivel)}`} />
              </span>
            </div>
          );
        })}
        <Resumo rotulo="Usando" testId="atividade-lote-usando">{`${numeroBr(conta.soma)} de ${numeroBr(total ?? 0)} ${un}`}</Resumo>
      </div>
    );
  }
  return (
    <Cartao titulo="Lote" acao={acao} testId="atividade-lote">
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
 * @param {{ rascunho: any, mudar: (patch: Record<string, any>) => void, erros: string[], maquinas: any[], implementos: any[],
 *   leitura: { carregando: boolean, info: any }|undefined, data: string, adicionando: boolean, avisoAdicionado: string|null,
 *   onIncluirOutro: () => void, onTirar: () => void, onEscolherMaquina?: (maquina: any) => void }} props
 */
export function TelaMaquina({ rascunho, mudar, erros, maquinas, implementos, leitura, data, adicionando, avisoAdicionado, onIncluirOutro, onTirar, onEscolherMaquina }) {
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
  const opcoesMaquina = maquinas.map((m) => ({ id: String(m.id), rotulo: nomeComFrota(m), detalhe: m.medidor_tipo === "ODOMETRO" ? "Odômetro" : m.medidor_tipo ? "Horímetro" : "Sem medidor" }));
  if (rascunho.bem_id && !opcoesMaquina.some((o) => o.id === String(rascunho.bem_id))) opcoesMaquina.unshift({ id: String(rascunho.bem_id), rotulo: String(rascunho.bem_nome || "—").toUpperCase(), detalhe: "Inativa" });
  const opcoesImplemento = [{ id: "", rotulo: "NENHUM", detalhe: "Só a máquina" }, ...implementos.map((i) => ({ id: String(i.id), rotulo: String(i.nome || "").toUpperCase(), detalhe: i.codigo_frota ? `Implemento · ${i.codigo_frota}` : "Implemento" }))];
  if (rascunho.implemento_bem_id && !opcoesImplemento.some((o) => o.id === String(rascunho.implemento_bem_id))) opcoesImplemento.push({ id: String(rascunho.implemento_bem_id), rotulo: String(rascunho.implemento_nome || "—").toUpperCase(), detalhe: "Inativo" });
  const horas = conta.uso !== null && conta.uso > 0 ? `${numeroBr(conta.uso)} ${unidade}` : "—";
  const celular = useCelular();
  return (
    <CorpoDoItem testId="atividade-tela-maquina">
      <AvisoAdicionado texto={avisoAdicionado} />
      <Cartao titulo="Máquina">
        <CampoEscolha
          rotulo="Máquina"
          obrigatorio
          valor={String(rascunho.bem_id || "")}
          opcoes={opcoesMaquina}
          onEscolher={(id) => {
            const m = maquinas.find((x) => String(x.id) === id);
            mudar({ bem_id: id, bem_nome: m?.nome || "", leitura_inicial: "", inicial_auto: "", inicial_mexida: false, confirmar_salto: false });
            onEscolherMaquina?.(m ?? null);
          }}
          vazio="Escolher a máquina"
          erro={erros.includes("bem")}
          testId="atividade-maquina"
          textoVazio="Nenhuma máquina ativa"
        />
        <CampoEscolha
          rotulo="Implemento"
          valor={String(rascunho.implemento_bem_id || "")}
          opcoes={opcoesImplemento}
          onEscolher={(id) => mudar({ implemento_bem_id: id, implemento_nome: implementos.find((i) => String(i.id) === id)?.nome || "" })}
          testId="atividade-implemento"
          dica="Pesquisar implemento…"
        />
      </Cartao>
      {rascunho.bem_id ? (
        <Cartao titulo={celular ? `${medidor.cartao} (opcional)` : <>{medidor.cartao} <span className="mk-ati-sa__opcional">opcional</span></>} testId="atividade-horimetro">
          {leitura?.carregando ? <Nota>{medidor.lendo}</Nota> : null}
          <CampoNumero
            rotulo={medidor.inicial}
            valor={rascunho.leitura_inicial || ""}
            onMudar={(v) => mudar({ leitura_inicial: v, inicial_mexida: true, confirmar_salto: false })}
            erro={erros.includes("inicial") || conta.menorQueAnterior}
            testId="atividade-inicial"
          />
          {conta.menorQueAnterior ? (
            <Nota alerta testId="atividade-inicial-menor">A hora inicial não pode ser menor que a última lançada ({numeroBr(conta.anterior)}).</Nota>
          ) : conta.anterior !== null && conta.anteriorData ? (
            <Nota testId="atividade-inicial-nota">Última hora lançada desta máquina, em {diaBr(conta.anteriorData)}.</Nota>
          ) : null}
          <CampoNumero rotulo={medidor.final} placeholder="Opcional" valor={rascunho.leitura_final || ""} onMudar={(v) => mudar({ leitura_final: v, confirmar_salto: false })} erro={erros.includes("final")} testId="atividade-final" />
          <CampoEscolha rotulo={medidor.uso} travado textoTravado={horas} valor="" opcoes={[]} onEscolher={() => {}} testId="atividade-horas-trabalhadas" />
          {aviso ? <Nota alerta>{aviso}</Nota> : null}
          {conta.saltoGrande ? (
            <LinhaDaChave
              nome={`Confirmo o uso de ${numeroBr(conta.uso)} ${unidade}`}
              nota={`Passa do máximo do tipo da máquina (${numeroBr(conta.teto)} ${unidade}).`}
              ligada={Boolean(rascunho.confirmar_salto)}
              onMudar={(v) => mudar({ confirmar_salto: v })}
              ariaLabel="Confirmo o uso"
            />
          ) : null}
        </Cartao>
      ) : null}
      <FimDoItem adicionando={adicionando} nome="outra máquina" onIncluirOutro={onIncluirOutro} onTirar={onTirar} testId="atividade-maquina" />
    </CorpoDoItem>
  );
}

// ─── Pessoa ──────────────────────────────────────────────────────────────────

/**
 * @param {{ rascunho: any, mudar: (patch: Record<string, any>) => void, erros: string[], funcionarios: any[], adicionando: boolean,
 *   avisoAdicionado: string|null, onIncluirOutro: () => void, onTirar: () => void }} props
 */
export function TelaPessoa({ rascunho, mudar, erros, funcionarios, adicionando, avisoAdicionado, onIncluirOutro, onTirar }) {
  const diaria = rascunho.unidade === "DIARIA";
  const opcoes = funcionarios.map((f) => ({ id: String(f.id), rotulo: String(f.nome || "").toUpperCase(), detalhe: f.funcionario_tipo === "DIARISTA" ? "Diarista" : f.cargo || null }));
  if (rascunho.parceiro_id && !opcoes.some((o) => o.id === String(rascunho.parceiro_id))) opcoes.unshift({ id: String(rascunho.parceiro_id), rotulo: String(rascunho.parceiro_nome || "—").toUpperCase(), detalhe: "Inativo" });
  const q = parseDecimalPtBR(rascunho.quantidade);
  return (
    <CorpoDoItem testId="atividade-tela-pessoa">
      <AvisoAdicionado texto={avisoAdicionado} />
      <Cartao titulo="Mão de obra">
        <CampoEscolha
          rotulo="Pessoa"
          obrigatorio
          valor={String(rascunho.parceiro_id || "")}
          opcoes={opcoes}
          onEscolher={(id) => {
            const f = funcionarios.find((x) => String(x.id) === id);
            mudar({ parceiro_id: id, parceiro_nome: f?.nome || "", unidade: f?.funcionario_tipo === "DIARISTA" ? "DIARIA" : "HORA" });
          }}
          vazio="Escolher a pessoa"
          erro={erros.includes("pessoa")}
          testId="atividade-pessoa"
          textoVazio="Nenhum funcionário ativo"
        />
        <Escolhas titulo="Como conta" opcoes={[{ valor: "HORA", rotulo: "Por hora" }, { valor: "DIARIA", rotulo: "Por diária" }]} value={diaria ? "DIARIA" : "HORA"} onChange={(v) => mudar({ unidade: v })} />
        <CampoNumero rotulo={diaria ? "Diárias" : "Horas"} obrigatorio valor={rascunho.quantidade || ""} onMudar={(v) => mudar({ quantidade: v })} erro={erros.includes("quantidade")} testId="atividade-pessoa-quantidade" />
        {diaria ? <Nota alerta={q !== null && q > DIARIAS_MAX}>Diárias de 1 a {DIARIAS_MAX}.</Nota> : null}
      </Cartao>
      <FimDoItem adicionando={adicionando} nome="outra pessoa" onIncluirOutro={onIncluirOutro} onTirar={onTirar} testId="atividade-pessoa" />
    </CorpoDoItem>
  );
}
