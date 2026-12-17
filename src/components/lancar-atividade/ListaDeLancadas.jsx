import React from "react";
import "@/styles/lancar-atividade.css";
import "@/styles/atividades-sem-areas.css";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { B1Linha, B1LinhaEscolha, B1LinhaValor, B1LinhasGrupo, textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { LancLoteAdicionar, LancLoteAviso } from "@/components/lotes/LancamentoLoteUi";
import ErroDeLeitura from "@/components/lancar-atividade/ErroDeLeitura";
import { textoDaMaquina, textoDaPessoa } from "@/components/processos-area/SecoesRecursos";
import {
  FILTROS_LANCADAS,
  diaBr,
  etiquetaDaLancada,
  filtrarLancadas,
  lancadasPorMes,
  mesCurto,
  numeroBr,
  origemDaLancada,
  quantidadeDaLancada,
  rotuloDaQuantidadeFeita,
  temPasto,
} from "@/components/lancar-atividade/regrasDaTela";

// R17: os ícones vêm da biblioteca única.
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;

/**
 * D-PROD-540 — "Lançadas" (desenho aprovado): o filtro Todas / Planejado / Sem planejamento e as lançadas por mês,
 * com o total de ha do mês. Cada linha: o dia, o tipo, a origem (Planejado · Etapa N ou Sem planejamento) e a
 * quantidade. Tocar na linha abre o detalhe (Voltar / Excluir / Editar). `comPasto` mostra o pasto na linha (a tela do
 * menu, que lista todos os pastos).
 *
 *
 * D-PROD-561: na lista de todos os pastos o filtro é Todas / Com áreas / Sem áreas (`FILTROS_LANCADAS`) e cada linha
 * tem a etiqueta do pasto ou, sem áreas, do centro de custo. A lista de UM pasto passa `filtros={FILTROS_ORIGEM}`
 * (Planejado / Sem planejamento). `onLancar` põe o "+ Lançar atividade" no fim da lista.
 *
 * D-PROD-567: `falhou` (a leitura deu erro): no lugar de "Nada lançado ainda", a nota de erro com "Tentar de novo".
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular o filtro é a linha de escolha do modelo (poucas opções também são
 * linha), cada mês é um cartão do modelo com o total no título e cada lançada é uma linha que abre o detalhe (o tipo,
 * embaixo o dia, o pasto ou o centro de custo e a origem; a quantidade e ›). O detalhe é feito de linhas de leitura.
 *
 * @param {{ itens: any[], filtro: string, onFiltro: (f: string) => void, onAbrir: (item: any) => void, comPasto?: boolean, carregando?: boolean,
 *   filtros?: ReadonlyArray<{ valor: string, rotulo: string }>, onLancar?: (() => void) | null, falhou?: boolean, onTentarDeNovo?: (() => void) | null }} props
 */
export default function ListaDeLancadas({ itens, filtro, onFiltro, onAbrir, comPasto = false, carregando = false, filtros = FILTROS_LANCADAS, onLancar = null, falhou = false, onTentarDeNovo = null }) {
  const meses = lancadasPorMes(filtrarLancadas(itens, filtro));
  const celular = useCelular();
  /** "12 lançamentos · 60 ha" do mês. @param {{ ha: number, itens: any[] }} m */
  const totalDoMes = (m) => [m.ha > 0 ? `${numeroBr(m.ha)} ha` : null, `${m.itens.length} ${m.itens.length === 1 ? "lançamento" : "lançamentos"}`].filter(Boolean).join(" · ");
  if (celular) {
    return (
      <div data-testid="atividade-lancadas">
        <B1LinhasGrupo>
          <B1LinhaEscolha rotulo="Mostrar" valor={filtro} opcoes={filtros.map((f) => ({ id: f.valor, rotulo: f.rotulo }))} onEscolher={onFiltro} semPesquisa testId="atividade-lancadas-filtro" />
        </B1LinhasGrupo>
        {carregando ? <Nota>Lendo os lançamentos…</Nota> : null}
        {falhou ? <ErroDeLeitura texto="Não deu para ler as atividades. Confira a internet." onTentarDeNovo={onTentarDeNovo} /> : null}
        {!carregando && !falhou && !meses.length ? <Nota>Nada lançado ainda.</Nota> : null}
        {meses.map((m) => (
          <B1LinhasGrupo key={m.chave} titulo={`${m.titulo} · ${totalDoMes(m)}`} aria-label={m.titulo} testId="atividade-mes">
            {m.itens.map((i) => (
              <B1Linha
                key={i.chave}
                rotulo={textoDeLinha(String(i.tipo_nome || "Atividade").toUpperCase())}
                detalhe={[`${String(i.data || "").slice(8, 10)} ${mesCurto(i.data)}`.trim(), comPasto || !temPasto(i) ? textoDeLinha(etiquetaDaLancada(i)) : null, origemDaLancada(i)].filter(Boolean).join(" · ")}
                valor={quantidadeDaLancada(i)}
                cinza
                seta="abrir"
                aoTocar={() => onAbrir(i)}
                testId="atividade-lancada"
              />
            ))}
          </B1LinhasGrupo>
        ))}
        {onLancar ? (
          <B1LinhasGrupo>
            <LancLoteAdicionar onClick={onLancar} testId="atividade-lista-lancar">Lançar atividade</LancLoteAdicionar>
          </B1LinhasGrupo>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mk-ati__lista" data-testid="atividade-lancadas">
      <div className="mk-mv__setores mk-lt__chips mk-ati__filtro" role="radiogroup" aria-label="Filtro das lançadas">
        {filtros.map((f) => (
          <button key={f.valor} type="button" role="radio" aria-checked={filtro === f.valor} className={`mk-mv__setor${filtro === f.valor ? " is-on" : ""}`} onClick={() => onFiltro(f.valor)}>
            {f.rotulo}
          </button>
        ))}
      </div>
      {carregando ? <Nota>Lendo os lançamentos…</Nota> : null}
      {falhou ? <ErroDeLeitura texto="Não deu para ler as atividades. Confira a internet." onTentarDeNovo={onTentarDeNovo} /> : null}
      {!carregando && !falhou && !meses.length ? <p className="mk-ati__vazio">Nada lançado ainda.</p> : null}
      {meses.map((m) => (
        <section key={m.chave} className="mk-mv__card" aria-label={m.titulo} data-testid="atividade-mes">
          <div className="mk-ati__mes">
            <h3 className="mk-mv__card-tit">{m.titulo}</h3>
            <span className="mk-ati__mes-total">{totalDoMes(m)}</span>
          </div>
          {m.itens.map((i) => (
            <button key={i.chave} type="button" className="mk-ati__lancada" onClick={() => onAbrir(i)} data-testid="atividade-lancada">
              <span className="mk-ati__dia" aria-hidden="true">
                <b>{String(i.data || "").slice(8, 10)}</b>
                <span>{mesCurto(i.data)}</span>
              </span>
              <span className="mk-ati__linha-txt">
                <span className="mk-ati__linha-nome">{String(i.tipo_nome || "Atividade").toUpperCase()}</span>
                <span className="mk-ati__linha-sub">
                  {comPasto || !temPasto(i) ? (
                    <span className={`mk-ati-sa__etiqueta${temPasto(i) ? "" : " is-centro"}`} data-testid="atividade-lancada-etiqueta">{etiquetaDaLancada(i)}</span>
                  ) : null}
                  {origemDaLancada(i)}
                </span>
              </span>
              <span className="mk-ati__linha-qtd">{quantidadeDaLancada(i)}</span>
              <ChevronRight size={16} className="mk-ati__linha-chev" aria-hidden />
            </button>
          ))}
        </section>
      ))}
      {onLancar ? <LancLoteAdicionar onClick={onLancar} testId="atividade-lista-lancar">Lançar atividade</LancLoteAdicionar> : null}
    </div>
  );
}

/** O texto com quebras ("\n") em linhas de verdade (o valor da linha do modelo não guarda a quebra). @param {string} texto */
const emLinhas = (texto) =>
  String(texto)
    .split("\n")
    .map((t, k) => (k ? <React.Fragment key={k}><br />{t}</React.Fragment> : <React.Fragment key={k}>{t}</React.Fragment>));

/** "UREIA · 15 SC = 750 kg" (com a unidade convertida) ou "UREIA · 750 kg". @param {any} p */
const textoDoProduto = (p) => {
  const nome = String(p?.produto_nome || "Produto").toUpperCase();
  const est = Number(p?.quantidade_estoque);
  const q = Number(p?.quantidade);
  const unEst = String(p?.unidade_estoque || "").toUpperCase() === "KG" ? "kg" : String(p?.unidade_estoque || "");
  const convertida = p?.unidade && p?.unidade_estoque && String(p.unidade).toUpperCase() !== String(p.unidade_estoque).toUpperCase() && Number.isFinite(est);
  const quanto = convertida ? `${numeroBr(q)} ${p.unidade} = ${numeroBr(est)} ${unEst}` : `${numeroBr(q)} ${unEst || p?.unidade || ""}`.trim();
  return [nome, quanto, p?.local_nome ? String(p.local_nome).toUpperCase() : null].filter(Boolean).join(" · ");
};

/**
 * O detalhe da lançada: origem, data, área, produtos, máquinas e mão de obra; a nota do Excluir.
 * @param {{ item: any, erro?: string|null }} props
 */
export function DetalheDaLancada({ item, erro = null }) {
  const celular = useCelular();
  const linhas = [
    { rotulo: "Origem", valor: origemDaLancada(item) },
    temPasto(item) ? { rotulo: "Pasto", valor: String(item.area_nome || "—").toUpperCase() } : { rotulo: "Centro de custo", valor: String(item.centro_custo_nome || "—").toUpperCase() },
    { rotulo: "Data", valor: diaBr(item.data) || "—" },
    { rotulo: rotuloDaQuantidadeFeita(item, temPasto(item)), valor: Number(item.quantidade) > 0 ? quantidadeDaLancada(item) : "Não informada" },
    { rotulo: "Produtos", valor: (item.produtos ?? []).map(textoDoProduto).join("\n") || "Nenhum" },
    { rotulo: "Máquinas", valor: (item.maquinas ?? []).map(textoDaMaquina).join("\n") || "Nenhuma" },
    { rotulo: "Mão de obra", valor: (item.mao_de_obra ?? []).map(textoDaPessoa).join("\n") || "Ninguém" },
    ...(item.observacao ? [{ rotulo: "Observação", valor: String(item.observacao) }] : []),
  ];
  if (celular) {
    // No celular: as linhas de leitura do modelo (cada linha do valor numa linha do texto).
    return (
      <>
        <Cartao titulo={String(item.tipo_nome || "Atividade").toUpperCase()} testId="atividade-lancada-detalhe">
          {linhas.map((l) => (
            <B1LinhaValor key={l.rotulo} rotulo={l.rotulo} valor={emLinhas(l.valor)} />
          ))}
        </Cartao>
        <Nota>Excluir tira o lançamento das telas e das contas, e o estoque volta ao que era.</Nota>
        {erro ? <LancLoteAviso tom="vermelho" role="alert">{erro}</LancLoteAviso> : null}
      </>
    );
  }
  return (
    <>
      <Cartao titulo={String(item.tipo_nome || "Atividade").toUpperCase()} testId="atividade-lancada-detalhe">
        <dl className="mk-ati__dados">
          {linhas.map((l) => (
            <div key={l.rotulo}>
              <dt>{l.rotulo}</dt>
              <dd>{l.valor}</dd>
            </div>
          ))}
        </dl>
      </Cartao>
      <Nota>Excluir tira o lançamento das telas e das contas, e o estoque volta ao que era.</Nota>
      {erro ? <LancLoteAviso tom="vermelho" role="alert">{erro}</LancLoteAviso> : null}
    </>
  );
}
