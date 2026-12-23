import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import B1Linha from "@/components/cadastro/base1/B1Linha";
import B1Select from "@/components/cadastro/base1/B1Select";
import { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { Campos, Escolha, Resumo } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Cartao, paradoEnquanto } from "@/components/makStudio/PecasDoStudio";
import { Olhe } from "./PecasDaImportacao";
import { CHAVE_DO_IMPORTADOR } from "./useMesaDaImportacao";
import { comOsQueExistem, duvidaDaColuna, igualParaTodas, lerComo, ligar, modelosQueServem, numeroEscrito, numeroParaGuardar, tipoDoCampoNaTela, tituloDaColuna, valorDaCelula } from "@/domain/makImportador/colunas";
import { COMO_LER, contado, faltaEmPalavras, frase } from "@/domain/makImportador/palavras";
import { listarModelos } from "@/services/makImportadorService";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { hojeNoFuso } from "@/lib/diaCivil";
import { lerNumeroLocal } from "@/lib/dinheiroDecimal";
import { t } from "@/lib/i18n";

const Mais = ICONE_DA_ACAO.novo.web;
const Tirar = ICONE_DA_ACAO.fechar.web;
const Seta = ICONE_DO_CONTROLE.setaAbaixo.web;
const Vai = ICONE_DO_CONTROLE.seguinte.web;
const CTL = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");
/** "Não trazer" também é uma escolha, e aparece com o nome. */
const NAO = "#nao";
const LINHAS_DA_PREVIA = 5;
const COLUNAS_DA_PREVIA = 4;
/** O que fazer com quem já está no cadastro. */
const [DEIXAR, MUDAR] = ["deixar", "mudar"];
const DE_NUMERO = ["inteiro", "decimal", "dinheiro"];
/** @typedef {{ mesa: import("./useMesaDaImportacao").MesaDaImportacao }} PropsDoPasso */

/** No celular: o título e o cartão do modelo de linhas. @param {{ titulo: string, acao?: React.ReactNode, testId: string, children: React.ReactNode }} props */
const Grupo = ({ titulo, acao = null, testId, children }) => (
  <section data-testid={testId}>
    <div className={`b1l-secao${acao ? " b1l-secao--acao" : ""}`} role="heading" aria-level={3}><span className="mk-aut__titulo">{titulo}</span>{acao}</div>
    {children}
  </section>
);

/** A aba do arquivo e a linha dos títulos. @param {PropsDoPasso} props */
function QualPlanilha({ mesa }) {
  const celular = useCelular();
  const { importacao, sugestao, rascunho } = mesa;
  const comLinhas = importacao.abas.map((/** @type {any} */ a, /** @type {number} */ i) => ({ value: String(i), label: a.nome, linhas: a.linhas })).filter((/** @type {any} */ a) => a.linhas);
  const { muda } = sugestao.destino;
  const linhas = sugestao.primeiras.some((/** @type {any} */ l) => l.numero === rascunho?.cabecalho) ? sugestao.primeiras : [...sugestao.primeiras, { numero: rascunho?.cabecalho, celulas: [] }];
  const campos = (
    <>
        <CampoTexto label={t("importer.cadastro", "Cadastro")} value={importacao.destino_nome} onChange={() => {}} readOnly keepCase span={4} />
        <Escolha label={t("importer.aba", "Aba")} value={String(rascunho?.aba)} onChange={(v) => void mesa.trocarLugar({ aba: Number(v) })} span={4} options={comLinhas} />
        <Escolha label={t("importer.linhaDosTitulos", "Linha dos títulos")} value={String(rascunho?.cabecalho)} onChange={(v) => void mesa.trocarLugar({ aba: Number(rascunho?.aba), cabecalho: Number(v) })} span={4} options={linhas.map((/** @type {any} */ l) => ({ value: String(l.numero), label: [l.numero, l.celulas.join(", ")].filter(Boolean).join(": ") }))} />
        {muda ? (
          <Escolha
            label={t("importer.seJaExistir", "Se já estiver no cadastro")} value={rascunho?.atualizar ? MUDAR : DEIXAR} span={12} onChange={(v) => mesa.mudar((r) => comOsQueExistem(r, v === MUDAR, sugestao.destino))}
            options={[{ value: DEIXAR, label: t("importer.deixarDeFora", "Deixar de fora") }, { value: MUDAR, label: t("importer.mudarComAPlanilha", "Mudar com o que a planilha traz") }]}
          />
        ) : null}
    </>
  );
  const titulo = t("importer.planilha", "Planilha");
  return celular ? <Grupo titulo={titulo} testId="importacao-planilha"><div className="b1l-grupo">{campos}</div></Grupo> : <Cartao titulo={titulo} testId="importacao-planilha"><Campos>{campos}</Campos></Cartao>;
}

/** Uma coluna da planilha e o campo dela. @param {PropsDoPasso & { c: any }} props */
function LinhaDaColuna({ mesa, c }) {
  const celular = useCelular();
  const { rascunho, sugestao, mudar } = mesa;
  const { campos } = sugestao.destino;
  const ligada = rascunho?.colunas[c.coluna] ?? null;
  const campo = campos.find((/** @type {any} */ x) => x.id === ligada?.campo) ?? null;
  const duvida = duvidaDaColuna(c, campo);
  const titulo = tituloDaColuna(c);
  const exemplos = c.exemplos.join(", ");
  const detalhe = (!ligada && c.sugestao.motivo && !c.sugestao.campo ? frase(c.sugestao.motivo) : exemplos) || t("importer.semDados", "sem dados");
  const rotulo = t("importer.campoDaColuna", "Campo de {{coluna}}", { coluna: titulo });
  const escolhaDoCampo = (
    <B1Select aria-label={rotulo} value={ligada?.campo ?? NAO} onChange={(/** @type {any} */ e) => mudar((r) => ligar(r, c.coluna, e.target.value === NAO ? "" : e.target.value))} className={CTL} semOpcaoVazia>
      <option value={NAO}>{t("importer.naoTrazer", "Não trazer")}</option>
      {campos.map((/** @type {any} */ x) => <option key={x.id} value={x.id}>{x.obrigatorio && !rascunho?.atualizar ? `${x.nome} *` : x.nome}</option>)}
    </B1Select>
  );
  const comoLer = duvida ? (
    <B1Select aria-label={t("importer.comoLerColuna", "Como ler {{coluna}}", { coluna: titulo })} value={ligada?.formato ?? ""} onChange={(/** @type {any} */ e) => mudar((r) => lerComo(r, c.coluna, e.target.value))} className={CTL} semOpcaoVazia>
      {ligada?.formato ? null : <option value="">{t("common.selecione", "Selecione")}</option>}
      {COMO_LER[duvida].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </B1Select>
  ) : null;
  if (celular) {
    return (
      <>
        <B1Linha rotulo={titulo} detalhe={detalhe} testId="importacao-coluna">{escolhaDoCampo}</B1Linha>
        {comoLer ? <B1Linha rotulo={t("importer.comoLer", "Como ler")} obrigatorio erro={!ligada?.formato}>{comoLer}</B1Linha> : null}
      </>
    );
  }
  return (
    <li className="mk-imp__coluna" data-testid="importacao-coluna">
      <div className="mk-studio__texto"><b>{titulo}</b><span>{detalhe}</span></div>
      <Vai size={16} aria-hidden />
      <div className="mk-imp__campos"><div className={ligada ? "mk-imp__campo" : "mk-imp__campo is-fora"}>{escolhaDoCampo}</div>{comoLer ? <div className={ligada?.formato ? "mk-imp__campo" : "mk-imp__campo is-falta"}>{comoLer}</div> : null}</div>
    </li>
  );
}

/** Um número do jeito que a fazenda escreve. O que não dá para ler fica à vista, com o aviso, e não vai. @param {{ campo: any, valor: string, onChange: (v: string) => void }} props */
function NumeroIgual({ campo, valor, onChange }) {
  const [digitado, setDigitado] = useState(/** @type {string|null} */ (null));
  const limites = { casas: campo.tipo === "inteiro" ? 0 : campo.casas ?? 4, inteiros: 14 };
  const ler = (/** @type {string} */ v) => lerNumeroLocal(v, undefined, limites);
  const errado = Boolean(digitado?.trim()) && !ler(digitado ?? "").ok;
  // O valor mudou por outro caminho (um modelo escolhido): o que estava digitado não é mais o que vai.
  const enviado = useRef(valor);
  useEffect(() => { if (valor !== enviado.current) { enviado.current = valor; setDigitado(null); } }, [valor]);
  return (
    <CampoNumero
      label={campo.nome} span={12} required={campo.obrigatorio} locale={/** @type {any} */ (undefined)} limites={limites} value={digitado ?? numeroEscrito(valor)} testId="importacao-igual-numero"
      error={errado ? t("importer.soNumero", "Digite só o número.") : null}
      onChange={(v) => { const r = ler(v); setDigitado(v); enviado.current = r.ok ? numeroParaGuardar(r.valor ?? "") : ""; onChange(enviado.current); }}
      onSair={() => { if (!errado) setDigitado(null); }}
    />
  );
}

/** O valor igual para todas as linhas, para o que a planilha não traz. @param {PropsDoPasso & { campo: any, valor: string }} props */
function IgualParaTodas({ mesa, campo, valor }) {
  const por = (/** @type {string} */ v) => mesa.mudar((r) => igualParaTodas(r, campo.id, v));
  const opcoes = campo.tipo === "booleano" ? [{ value: "Sim", label: t("common.sim", "Sim") }, { value: "Não", label: t("common.nao", "Não") }] : (campo.opcoes ?? []).map((/** @type {string} */ o) => ({ value: o, label: frase(o) }));
  // O valor de um modelo pode ser um nome que a lista escreve de outro jeito.
  if (opcoes.length && valor && !opcoes.some((/** @type {any} */ o) => o.value === valor)) opcoes.push({ value: valor, label: valor });
  return (
    <div className="mk-aut__regra" data-testid="importacao-igual">
      <Campos>
        {opcoes.length
          ? <Escolha label={campo.nome} value={valor} onChange={por} required={campo.obrigatorio} span={12} options={[...(valor ? [] : [{ value: "", label: t("common.selecione", "Selecione") }]), ...opcoes]} />
          : DE_NUMERO.includes(campo.tipo) ? <NumeroIgual campo={campo} valor={valor} onChange={por} />
            : <CampoTexto label={campo.nome} value={valor} onChange={por} required={campo.obrigatorio} type={tipoDoCampoNaTela(campo.tipo)} max={campo.ate_hoje ? hojeNoFuso(undefined) : undefined} keepCase maxLength={255} span={12} testId="importacao-igual-valor" />}
      </Campos>
      <button type="button" className="tb-btn tb-btn-icon mk-aut__tirar" aria-label={t("importer.tirarValor", "Tirar o valor de {{campo}}", { campo: campo.nome })} onClick={() => mesa.mudar((r) => igualParaTodas(r, campo.id, null))}><Tirar className="h-4 w-4" aria-hidden /></button>
    </div>
  );
}

/** Qual coluna é qual campo. @param {PropsDoPasso & { empresaId: string }} props */
function Colunas({ mesa, empresaId }) {
  const celular = useCelular();
  const { rascunho, sugestao, importacao } = mesa;
  const { campos } = sugestao.destino;
  const modelos = useQuery({ queryKey: [CHAVE_DO_IMPORTADOR, "modelos", empresaId, importacao.destino], queryFn: () => listarModelos(empresaId, importacao.destino), staleTime: 60_000 });
  const servem = modelosQueServem(modelos.data ?? [], sugestao);
  const usados = new Set([...Object.values(rascunho?.colunas ?? {}).map((c) => c.campo), ...Object.keys(rascunho?.padroes ?? {})]);
  const livres = campos.filter((/** @type {any} */ c) => !usados.has(c.id));
  const valorIgual = rascunho?.atualizar ? t("importer.valorIgualNasNovas", "Valor igual para as linhas novas") : t("importer.valorIgual", "Valor igual para todas as linhas");
  const usar = t("importer.usarUmModelo", "Usar um modelo");
  const escolherModelo = servem.length ? (
    <MenuSuspenso className={celular ? "b1l-secao__acao" : "tb-btn tb-btn-gray"} rotulo={usar} titulo={usar} testId="importacao-modelos" icone={celular ? usar : <>{usar} <Seta className="h-4 w-4" aria-hidden /></>} menu={{ itens: servem.map((m) => ({ id: m.id, titulo: m.nome })), aoEscolher: (id) => mesa.usarModelo(servem.find((m) => m.id === id)) }} />
  ) : null;
  const linhas = sugestao.colunas.map((/** @type {any} */ c) => <LinhaDaColuna key={c.coluna} mesa={mesa} c={c} />);
  const iguais = Object.entries(rascunho?.padroes ?? {}).map(([id, valor]) => ({ campo: campos.find((/** @type {any} */ c) => c.id === id), valor })).filter((x) => x.campo);
  const depois = (
    <>
      {iguais.length ? <p className="mk-aut__legenda">{rascunho?.atualizar ? t("importer.igualNasNovas", "Igual nas linhas novas; quem já está no cadastro não muda por aqui") : t("importer.igualEmTodas", "Igual em todas as linhas")}</p> : null}
      {iguais.map(({ campo, valor }) => <IgualParaTodas key={campo.id} mesa={mesa} campo={campo} valor={valor} />)}
      {livres.length ? (
        <div className="mk-aut__depois">
          <MenuSuspenso className="mk-aut__mais" rotulo={valorIgual} titulo={valorIgual} alinhar="start" testId="importacao-valor-igual" icone={<><Mais className="h-4 w-4" aria-hidden /> {valorIgual}</>} menu={{ itens: livres.map((/** @type {any} */ c) => ({ id: c.id, titulo: c.nome })), aoEscolher: (id) => mesa.mudar((r) => igualParaTodas(r, id, "")) }} />
        </div>
      ) : null}
    </>
  );
  if (celular) {
    return (
      <Grupo titulo={t("importer.colunas", "Colunas")} acao={escolherModelo} testId="importacao-colunas">
        <div className="b1l-grupo">{linhas}</div>
        <div className="mk-imp__iguais">{depois}</div>
      </Grupo>
    );
  }
  return (
    <section className="mk-studio__cartao" data-testid="importacao-colunas">
      <div className="mk-studio__cab"><h3 className="mk-aut__titulo">{t("importer.colunas", "Colunas")}<small>{t("importer.qualEQual", "qual é qual")}</small></h3>{escolherModelo}</div>
      <ul className="mk-imp__colunas">{linhas}</ul>
      {depois}
    </section>
  );
}

/** O que vai acontecer, em palavras, e as primeiras linhas como elas entram. @param {PropsDoPasso} props */
function Painel({ mesa }) {
  const { importacao, sugestao, rascunho, entra, falta, problemas } = mesa;
  const fora = sugestao.colunas.filter((/** @type {any} */ c) => c.cheias && !rascunho?.colunas[c.coluna]);
  const lista = (/** @type {string[]} */ l) => l.join(", ") || "–";
  const frases = [
    ...faltaEmPalavras(falta), ...problemas, ...importacao.avisos.map(frase),
    ...(rascunho?.atualizar ? [t("importer.vazioNaoMuda", "Coluna que não vier e célula vazia não mudam nada. O nome só muda quando quem já existe foi achado por outra coluna.")] : []), ...(sugestao.destino.depois ? [`${frase(sugestao.destino.depois)}.`] : []),
  ];
  const naPrevia = entra.slice(0, COLUNAS_DA_PREVIA);
  return (
    <aside className="mk-aut__painel">
      <Cartao titulo={t("importer.emPalavras", "Em palavras")} testId="importacao-em-palavras">
        <Resumo linhas={[
          { rotulo: rascunho?.atualizar ? t("importer.mudaOuCadastra", "Muda ou cadastra") : t("importer.cadastra", "Cadastra"), valor: t("importer.ate", "Até {{quantos}}", { quantos: contado(importacao.destino, sugestao.linhas) }) },
          { rotulo: t("importer.traz", "Traz"), valor: lista(entra.map((e) => e.campo.nome)) },
          ...(fora.length ? [{ rotulo: t("importer.ficaFora", "Fora"), valor: lista(fora.map(tituloDaColuna)) }] : []),
        ]} />
        <Olhe frases={frases} testId="importacao-falta" />
      </Cartao>
      {naPrevia.length ? (
        <Cartao titulo={t("importer.previa", "Prévia")} acao={<small className="mk-studio__nota">{t("importer.primeirasLinhas", "Primeiras linhas")}</small>} testId="importacao-previa">
          <div className="mk-rel__previa">
            <table>
              <thead><tr>{naPrevia.map((e) => <th key={e.campo.id} scope="col">{e.campo.nome}</th>)}</tr></thead>
              <tbody>{sugestao.previa.slice(0, LINHAS_DA_PREVIA).map((/** @type {any} */ l) => <tr key={l.numero}>{naPrevia.map((e) => <td key={e.campo.id}>{valorDaCelula(e, l.celulas) || "–"}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Cartao>
      ) : null}
    </aside>
  );
}

/** Primeiro passo: dizer qual coluna é qual campo. @param {PropsDoPasso & { empresaId: string }} props */
export default function PassoColunas({ mesa, empresaId }) {
  // Depois de começar a gravar, as colunas não mudam: ficam para consulta.
  const parada = Boolean(mesa.ocupada) || mesa.lendo || mesa.situacao !== "espera";
  return (
    <div className="mk-aut__mesa">
      <div className="mk-aut__etapas" {...paradoEnquanto(parada)}><QualPlanilha mesa={mesa} /><Colunas mesa={mesa} empresaId={empresaId} /></div>
      <Painel mesa={mesa} />
    </div>
  );
}
