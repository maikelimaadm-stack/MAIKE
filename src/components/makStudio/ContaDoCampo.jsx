import React, { useState } from "react";
import { CampoSelect } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import CampoDoModulo from "./CampoDoModulo";
import CondicaoDoCampo, { Cabecalho, CondicaoPropria, Dentro, LINHA_TODA } from "./CondicaoDoCampo";
import { Botao, Nota } from "./PecasDoStudio";
import { INTEIROS_NA_TELA, tecladoDoNumero } from "@/domain/makStudio/lerNumero";
import { MONTADA, condicaoNaTela, condicaoPronta, montada, operadoresDoCampo, regraVazia } from "@/domain/makStudio/condicao";
import { CASAS_DA_CONTA, HOJE, LIMITE_DE_PARCELAS, PARTES, UM_NUMERO, arvoreDaConta, arvoreDaData, camposDaConta, comVazioValendoZero, contaEmPalavras, contaNaTela, contaPronta, converterNaConta, medidaDaConta, parcelaVazia, parteNova } from "@/domain/makStudio/conta";
import { valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { hojeNoFuso } from "@/lib/diaCivil";
import { t } from "@/lib/i18n";
import { ACOES_DO_MODULO } from "../../../compartilhado/makStudio/constantes.js";
import { motorDe } from "../../../compartilhado/makStudio/motor.js";
import { formularioDoRegistro } from "../../../compartilhado/makStudio/tela.js";
import { casasDoCampo, tipoDe } from "../../../compartilhado/makStudio/tipos.js";
import { unidadeEscrita } from "../../../compartilhado/plataforma/grandezas.js";

export { contaNaTela, contaPronta };
const LIMITES_DO_NUMERO = { casas: CASAS_DA_CONTA, inteiros: INTEIROS_NA_TELA };
/** Uma conta dentro da outra, até onde ainda se lê numa tela. */
const FUNDO = 3;
/** @typedef {import("@/domain/makStudio/conta").Parcela} ParcelaNaTela @typedef {import("@/domain/makStudio/conta").DataDaConta} DataDaConta */
/** @typedef {ReadonlyArray<Record<string, any>>} Campos */
const baseDe = (/** @type {Record<string, any>} */ c) => tipoDe(c.tipo)?.base;

/** @param {{ rotulo: string, valor: string, aoMudar: (v: string) => void, casas?: number }} props */
const Numero = ({ rotulo, valor, aoMudar, casas = CASAS_DA_CONTA }) => <CampoNumero label={rotulo} value={valor} onChange={aoMudar} locale={/** @type {any} */ (undefined)} limites={{ ...LIMITES_DO_NUMERO, casas }} teclado={tecladoDoNumero({ tipo: "decimal" })} required span={12} />;

/**
 * Uma data da conta: um campo ou hoje, e quantos dias depois ou antes.
 * @param {{ rotulo: string, data: DataDaConta, campos: Campos, aoMudar: (d: DataDaConta) => void, semHoje?: boolean }} props `semHoje`: hoje muda a cada vez que se salva, e só fica onde já estava
 */
function Data({ rotulo, data, campos, aoMudar, semHoje = false }) {
  const numeros = campos.filter((c) => baseDe(c) === "numero");
  const { dias } = data;
  const hoje = semHoje && data.campo !== HOJE ? [] : [{ value: HOJE, label: t("studio.oDiaDeHoje", "O dia de hoje") }];
  return (
    <>
      <CampoSelect label={rotulo} value={data.campo} onChange={(/** @type {string} */ v) => aoMudar({ ...data, campo: v })} options={[...campos.filter((c) => baseDe(c) === "data").map((c) => ({ value: c.id, label: c.rotulo })), ...hoje]} placeholder={t("studio.escolha", "Escolha")} required span={12} />
      <CampoSelect label={t("studio.somarDias", "Somar dias")} value={dias ? dias.campo : "nao"} onChange={(/** @type {string} */ v) => aoMudar({ ...data, dias: v === "nao" ? null : { ...parcelaVazia(), campo: v } })} span={12} options={[{ value: "nao", label: t("common.nao", "Não") }, { value: UM_NUMERO, label: t("studio.umNumero", "Um número fixo") }, ...numeros.map((c) => ({ value: c.id, label: c.rotulo }))]} />
      {dias?.campo === UM_NUMERO ? <Numero rotulo={t("studio.quantosDias", "Quantos dias")} valor={dias.numero} casas={0} aoMudar={(numero) => aoMudar({ ...data, dias: { ...dias, numero } })} /> : null}
      {dias ? <CampoSelect label={t("studio.antesOuDepois", "Antes ou depois")} value={data.antes ? "antes" : "depois"} onChange={(/** @type {string} */ v) => aoMudar({ ...data, antes: v === "antes" })} options={[{ value: "depois", label: t("studio.diasDepois", "Dias depois") }, { value: "antes", label: t("studio.diasAntes", "Dias antes") }]} span={12} /> : null}
    </>
  );
}

/**
 * A conta de um campo que é uma data: de que dia ela sai, quantos dias depois ou antes, e como fica.
 * @param {{ data: DataDaConta, campos: Campos, aoMudar: (d: DataDaConta) => void }} props `campos`: os que ela pode citar
 */
export function DataDoCampo({ data, campos, aoMudar }) {
  const pronta = arvoreDaData(data, campos);
  const hoje = hojeNoFuso(undefined);
  // Com um número fixo de dias, o exemplo já diz que dia dá.
  const exemplo = "arvore" in pronta && data.dias?.campo === UM_NUMERO ? motorDe([...campos], { hoje }).calcular(pronta.arvore, { [data.campo]: hoje }, 0) : null;
  const dia = (/** @type {string} */ v) => valorNoRegistro({ tipo: "data", rotulo: "" }, v);
  return (
    <>
      <Data rotulo={t("studio.deQueDataSai", "A partir de")} data={data} campos={campos} aoMudar={aoMudar} semHoje />
      <div className="mk-studio__conta" style={LINHA_TODA} role="status" data-testid="studio-data-frase">
        <Nota>{"arvore" in pronta ? `= ${contaEmPalavras(pronta.arvore, campos)}` : t("studio.escolhaADataEOsDias", "Escolha a data e os dias para ver como fica.")}</Nota>
        {exemplo?.ok && exemplo.valor ? <Nota>{t("studio.exemploDaData", "Com o dia {{dia}}, fica {{resultado}}.", { dia: dia(hoje), resultado: dia(exemplo.valor) })}</Nota> : null}
      </div>
    </>
  );
}

/** O "se" da conta. A condição que a tela não monta fica como está, em palavras. @param {{ parcela: ParcelaNaTela, campos: Campos, por: (dados: Partial<ParcelaNaTela>) => void }} props */
function SeDaConta({ parcela, campos, por }) {
  const citaveis = campos.filter((c) => operadoresDoCampo(c, campos).length > 0);
  const naTela = parcela.quando ?? (parcela.condicao ? condicaoNaTela(parcela.condicao, citaveis) : montada({ junta: "e", partes: [regraVazia()] }));
  if (!naTela) return <CondicaoPropria condicao={parcela.condicao} campos={campos} aoRefazer={() => por({ condicao: null, quando: undefined })} />;
  return <CondicaoDoCampo escolha={naTela} campos={citaveis} aoMudar={(quando) => por({ quando: quando.campo === MONTADA ? quando : montada({ junta: "e", partes: [quando] }), condicao: condicaoPronta(quando, citaveis) })} />;
}

/**
 * Um valor da conta: um campo, um número ou outra conta.
 * @param {{ parcela: ParcelaNaTela, rotulo: string, campos: Campos, nivel: number, aoMudar: (p: ParcelaNaTela) => void, aceitos?: Campos }} props `aceitos`: os campos que servem aqui, quando não são todos os números
 */
function Valor({ parcela: p, rotulo, campos, nivel, aoMudar, aceitos = undefined }) {
  const numeros = aceitos ?? campos.filter((c) => baseDe(c) === "numero");
  const temData = campos.some((c) => baseDe(c) === "data");
  const partes = [
    { value: PARTES.grupo, label: t("studio.entreParenteses", "Uma conta entre parênteses") }, { value: PARTES.se, label: t("studio.seEntao", "Se… então… senão…") },
    ...(temData ? [{ value: PARTES.dias, label: t("studio.diasEntreDatas", "Dias entre duas datas") }] : []),
    { value: PARTES.porCento, label: t("studio.umaPorcentagem", "Uma porcentagem de um valor") }, { value: PARTES.quantoPorCento, label: t("studio.quantoPorCentoE", "Quanto por cento um valor é do outro") },
    { value: PARTES.menor, label: t("studio.oMenorValor", "O menor valor") }, { value: PARTES.maior, label: t("studio.oMaiorValor", "O maior valor") },
    { value: PARTES.arredondar, label: t("studio.arredondarConta", "Uma conta arredondada") },
  ];
  const opcoes = [...numeros.map((c) => ({ value: c.id, label: c.rotulo })), { value: UM_NUMERO, label: t("studio.umNumero", "Um número fixo") }, ...(aceitos || (nivel >= FUNDO && !p.campo.startsWith("#")) ? [] : partes)];
  const por = (/** @type {Partial<ParcelaNaTela>} */ dados) => aoMudar({ ...p, ...dados });
  const naLista = (/** @type {number} */ i, /** @type {ParcelaNaTela} */ nova) => por({ lista: p.lista?.map((x, n) => (n === i ? nova : x)) });
  const dentro = (/** @type {"partes"|"entao"|"senao"} */ k) => <Parcelas parcelas={p[k] ?? []} campos={campos} nivel={nivel + 1} aoMudar={(novas) => por({ [k]: novas })} />;
  const daLista = () => {
    const lista = p.lista ?? [];
    if (p.campo === PARTES.porCento) {
      return (
        <>
          <Valor parcela={lista[0]} rotulo={t("studio.quantoPorCentoCampo", "Quantos por cento")} campos={campos} aceitos={campos.filter((c) => c.tipo === "percentual")} nivel={nivel + 1} aoMudar={(x) => naLista(0, x)} />
          <Valor parcela={lista[1]} rotulo={t("studio.deQueValor", "De que valor")} campos={campos} nivel={nivel + 1} aoMudar={(x) => naLista(1, x)} />
        </>
      );
    }
    const nomes = p.campo === PARTES.quantoPorCento ? [t("studio.aParte", "A parte"), t("studio.oTodo", "O todo")] : lista.map((_, i) => t("studio.valorDaConta", "Valor {{n}}", { n: i + 1 }));
    return (
      <>
        {lista.map((x, i) => <Valor key={i} parcela={x} rotulo={nomes[i]} campos={campos} nivel={nivel + 1} aoMudar={(novo) => naLista(i, novo)} />)}
        {p.campo === PARTES.quantoPorCento ? null : <MaisETirar quantos={lista.length} minimo={2} aoMais={() => por({ lista: [...lista, parcelaVazia()] })} aoTirar={() => por({ lista: lista.slice(0, -1) })} />}
      </>
    );
  };
  return (
    <>
      <CampoSelect label={rotulo} value={p.campo} onChange={(/** @type {string} */ v) => aoMudar(parteNova(v, p.sinal))} options={opcoes} placeholder={t("studio.escolha", "Escolha")} required span={12} />
      {p.campo === UM_NUMERO ? <Numero rotulo={t("studio.numero", "Número")} valor={p.numero} aoMudar={(numero) => por({ numero })} /> : null}
      {p.campo.startsWith("#") && p.campo !== UM_NUMERO ? (
        <Dentro testId={`studio-conta-${p.campo.slice(1)}`}>
          {p.partes ? dentro("partes") : null}
          {p.campo === PARTES.arredondar ? <CampoSelect label={t("studio.casasDepoisDaVirgula", "Casas depois da vírgula")} value={String(p.casas)} onChange={(/** @type {string} */ v) => por({ casas: v })} options={["0", "1", "2", "3", "4", ...(Number(p.casas) > 4 ? [String(p.casas)] : [])].map((v) => ({ value: v, label: v }))} span={12} /> : null}
          {p.campo === PARTES.se ? (
            <>
              <Cabecalho titulo={t("studio.se", "Se")} />
              <SeDaConta parcela={p} campos={campos} por={por} />
              <Cabecalho titulo={t("studio.entao", "Então")} />
              {dentro("entao")}
              <Cabecalho titulo={t("studio.senao", "Senão")} />
              {dentro("senao")}
            </>
          ) : null}
          {p.de && p.ate ? (
            <>
              <Data rotulo={t("studio.deQueDia", "De que dia")} data={p.de} campos={campos} aoMudar={(de) => por({ de })} />
              <Data rotulo={t("studio.ateQueDia", "Até que dia")} data={p.ate} campos={campos} aoMudar={(ate) => por({ ate })} />
            </>
          ) : null}
          {p.lista ? daLista() : null}
        </Dentro>
      ) : null}
      {p.para ? (
        <div className="mk-studio__conta" style={LINHA_TODA}>
          <Nota>{t("studio.convertidoPara", "Convertido para {{unidade}}.", { unidade: unidadeEscrita(p.para) })}</Nota>
          <div className="mk-studio__conta-acoes"><Botao rotulo={t("studio.naoConverter", "Não converter")} onClick={() => por({ para: undefined })} /></div>
        </div>
      ) : null}
    </>
  );
}

/** @param {{ quantos: number, minimo: number, aoMais: () => void, aoTirar: () => void, testId?: string }} props */
const MaisETirar = ({ quantos, minimo, aoMais, aoTirar, testId = undefined }) => (
  <div className="mk-studio__conta-acoes" style={LINHA_TODA}>
    {quantos > minimo ? <Botao rotulo={t("studio.tirarOUltimo", "Tirar o último")} onClick={aoTirar} /> : null}
    {quantos < LIMITE_DE_PARCELAS ? <Botao comMais rotulo={t("studio.maisUmValor", "Mais um valor")} onClick={aoMais} testId={testId} /> : null}
  </div>
);

/** Uma parcela embaixo da outra, com o sinal entre elas. @param {{ parcelas: ParcelaNaTela[], campos: Campos, nivel: number, aoMudar: (p: ParcelaNaTela[]) => void }} props */
function Parcelas({ parcelas, campos, nivel, aoMudar }) {
  const sinais = [
    { value: "multiplicar", label: t("studio.vezes", "× vezes") }, { value: "dividir", label: t("studio.divididoPor", "÷ dividido por") },
    { value: "somar", label: t("studio.mais", "+ mais") }, { value: "subtrair", label: t("studio.menos", "− menos") },
  ];
  const por = (/** @type {number} */ i, /** @type {ParcelaNaTela} */ nova) => aoMudar(parcelas.map((p, n) => (n === i ? nova : p)));
  return (
    <>
      {parcelas.map((p, i) => (
        <React.Fragment key={i}>
          {i ? <CampoSelect label={t("studio.sinal", "Conta")} value={p.sinal} onChange={(/** @type {string} */ v) => por(i, { ...p, sinal: v })} options={sinais} span={12} /> : null}
          <Valor parcela={p} rotulo={i ? t("studio.valorDaConta", "Valor {{n}}", { n: i + 1 }) : t("studio.primeiroValor", "Primeiro valor")} campos={campos} nivel={nivel} aoMudar={(nova) => por(i, nova)} />
        </React.Fragment>
      ))}
      <MaisETirar quantos={parcelas.length} minimo={1} aoMais={() => aoMudar([...parcelas, parcelaVazia("multiplicar")])} aoTirar={() => aoMudar(parcelas.slice(0, -1))} testId={nivel ? undefined : "studio-conta-mais"} />
    </>
  );
}

/** A conta feita na hora com valores inventados pela pessoa. Nada daqui é gravado. @param {{ arvore: any, medida: { grandeza: any, unidade: string|null }, campos: Campos, casas: number }} props */
function ExemploDaConta({ arvore, medida, campos, casas }) {
  const [digitado, setDigitado] = useState(/** @type {Record<string, any>} */ ({}));
  const hoje = hojeNoFuso(undefined);
  const ids = motorDe([...campos]).conferirFormula(arvore).dependencias;
  // O campo calculado também se digita aqui, e nada é obrigatório nem fica escondido.
  const citados = campos.filter((c) => ids.includes(c.id)).map((c) => ({
    id: c.id, tipo: baseDe(c) === "numero" ? "decimal" : c.tipo, rotulo: t("studio.exemplo", "{{rotulo}} (exemplo)", { rotulo: c.rotulo }), ...(c.opcoes ? { opcoes: c.opcoes } : {}), ...(c.alvo ? { alvo: c.alvo } : {}),
    ...(baseDe(c) === "numero" ? { casas: casasDoCampo(/** @type {any} */ (c)), grandeza: c.grandeza ?? tipoDe(c.tipo)?.grandeza, unidade: c.unidade ?? tipoDe(c.tipo)?.unidade } : {}),
  }));
  const tela = formularioDoRegistro({ campos: citados }, { entrada: digitado, contexto: { hoje, agora: new Date().toISOString(), grupos: null }, acoes: ACOES_DO_MODULO });
  const r = motorDe([...campos], { hoje }).calcular(arvore, tela.valores, casas);
  const resultado = r.ok && r.valor !== null ? `= ${valorNoRegistro({ tipo: "formula", rotulo: "", casas, ...(medida.grandeza ? { grandeza: medida.grandeza } : {}), ...(medida.unidade ? { unidade: medida.unidade } : {}) }, r.valor, { comUnidade: true })}`
    : r.motivo === "DIVISAO_POR_ZERO" ? t("studio.exemploPorZero", "Fica vazio: não dá para dividir por zero.")
      : r.motivo === "VALOR_AUSENTE" ? t("studio.exemploFalta", "Fica vazio enquanto faltar um valor.") : t("studio.exemploNaoDeu", "Não deu para calcular com esses valores.");
  return (
    <>
      <Cabecalho titulo={citados.length ? t("studio.testarAConta", "Teste a conta com valores seus") : t("studio.resultado", "Resultado")} />
      {tela.secoes.flatMap((/** @type {any} */ s) => s.grupos.flat()).map((/** @type {any} */ c) => <CampoDoModulo key={c.id} campo={{ ...c, id: `exemplo-${c.id}` }} onChange={(v) => setDigitado((d) => ({ ...d, [c.id]: v }))} />)}
      <div style={LINHA_TODA} role="status" data-testid="studio-conta-resultado"><Nota>{resultado}</Nota></div>
    </>
  );
}

/**
 * A conta de um campo: como ela se lê, o que está errado nela e um exemplo calculado na hora.
 * @param {{ parcelas: ParcelaNaTela[], campos: Campos, aoMudar: (p: ParcelaNaTela[]) => void, casas?: number }} props `campos`: os que ela pode citar (`camposParaConta`); `casas`: as do campo
 */
export default function ContaDoCampo({ parcelas, campos, aoMudar, casas = 2 }) {
  const pronta = contaPronta(parcelas);
  const arvore = pronta && arvoreDaConta(pronta);
  const medida = arvore && medidaDaConta(arvore, campos);
  const citados = camposDaConta(parcelas);
  const troca = medida && "problema" in medida ? medida.troca : null;
  return (
    <>
      <Parcelas parcelas={parcelas} campos={campos} nivel={0} aoMudar={aoMudar} />
      {citados.length ? <B1CampoChave label={t("studio.vazioContaZero", "Campo sem preencher vale zero")} span={12} checked={citados.every((p) => p.vazio)} onChange={(v) => aoMudar(comVazioValendoZero(parcelas, v))} /> : null}
      <div className="mk-studio__conta" style={LINHA_TODA} data-testid="studio-conta-frase">
        <Nota>{arvore ? `= ${contaEmPalavras(arvore, campos)}` : t("studio.escolhaOsValores", "Escolha os valores para ver a conta.")}</Nota>
      </div>
      {medida && "problema" in medida ? (
        <div className="mk-studio__conta" style={LINHA_TODA} role="alert" data-testid="studio-conta-problema">
          <p className="mg-b1-field-msg">{medida.problema}</p>
          {troca ? <div className="mk-studio__conta-acoes"><Botao rotulo={t("studio.converterPara", "Converter para {{unidade}}", { unidade: unidadeEscrita(troca.para) })} onClick={() => aoMudar(converterNaConta(parcelas, troca.caminho, troca.para))} testId="studio-conta-converter" /></div> : null}
        </div>
      ) : medida ? <ExemploDaConta arvore={arvore} medida={/** @type {any} */ (medida)} campos={campos} casas={casas} /> : null}
    </>
  );
}
