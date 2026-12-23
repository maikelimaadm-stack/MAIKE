import React from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { NumeroDaRegra } from "./CamposDaRegra";
import { Escolha } from "./PecasDaAutomacao";
import TextoComCampos from "./TextoComCampos";
import { ORIGEM, camposNaTela, camposQueFaltam, comValor, moduloDaOperacao, origemDoValor, origensDoCampo, semOsQueSairam, sobramNoCorpo, valorDaOrigem } from "@/domain/makAutomacoes/lancamento";
import { opcoesDoCampo } from "@/services/makAutomacoesService";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { LIMITES_AUTOMACAO } from "../../../compartilhado/plataforma/automacoes/index.js";

const Mais = ICONE_DA_ACAO.novo.web;
/** @typedef {import("./useMesaDaAutomacao").MesaDaAutomacao} MesaDaAutomacao @typedef {import("@/domain/makAutomacoes/lancamento").CampoDoLancamento} CampoDoLancamento */

/** O valor ao lado da origem, quando ela pede um. @param {{ id: string, campo: CampoDoLancamento, valor: any, origem: string, mesa: MesaDaAutomacao, operacao: string, onChange: (v: any) => void }} props */
function ValorDoCampo({ id, campo, valor, origem, mesa, operacao, onChange }) {
  const rotulo = t("automation.valor", "Valor");
  if (origem === ORIGEM.dia) return <NumeroDaRegra label={t("automation.maisDias", "Mais quantos dias")} valor={String(valor.dias ?? 0)} span={5} onChange={(v) => onChange({ hoje: true, ...(Number(v) > 0 ? { dias: Math.min(Number(v), 3660) } : {}) })} />;
  if (origem !== ORIGEM.fixo) return null;
  if (campo.especie === "numero") return <NumeroDaRegra label={rotulo} valor={String(valor ?? "")} casas={campo.casas ?? 0} comSinal span={5} onChange={onChange} testId={`automacao-valor-${id}`} />;
  if (campo.especie === "data") return <B1Field label={rotulo} span={5} hasValue={Boolean(valor)}><B1DatePicker value={valor} onChange={(/** @type {string} */ v) => { if (v) onChange(v); }} className={B1_FIELD_CTL_CLS} /></B1Field>;
  return (
    <div className="mk-aut__cadastro">
      <SeletorPaginadoGestao
        rotulo={rotulo} testId={`automacao-valor-${id}`} chave={["mak-automacoes", "opcoes", operacao, id, mesa.empresaId]}
        buscar={async ({ q }) => ({ itens: await opcoesDoCampo({ modulo: /** @type {string} */ (moduloDaOperacao(operacao)), empresaId: mesa.empresaId, campo: id, busca: q }), has_more: false, next_cursor: null })}
        value={valor?.id ? valor : null} onChange={(/** @type {any} */ o) => onChange(o ? { id: o.id, rotulo: o.rotulo } : { id: "", rotulo: "" })} rotuloDaOpcao={(/** @type {any} */ o) => String(o?.rotulo ?? "")}
        obrigatorio={campo.obrigatorio} maiusculas={false} comNumero={false}
      />
    </div>
  );
}

/** O registro que fica pronto num módulo criado, campo a campo. @param {{ acao: any, mesa: MesaDaAutomacao, por: (parte: any) => void }} props */
export default function LancamentoNoModulo({ acao, mesa, por }) {
  const { campos: colunas, existe, doc } = mesa;
  const campos = /** @type {Record<string, CampoDoLancamento>} */ (existe.operacoes[acao.operacao].campos);
  const fonte = doc.olhar?.fonte ?? null;
  const mudar = (/** @type {string} */ id, /** @type {any} */ valor) => por({ corpo: comValor(campos, acao.corpo, id, valor) });
  const faltam = camposQueFaltam(campos, acao.corpo);
  const sobram = sobramNoCorpo(campos, acao.corpo);
  /** Entra já com a primeira origem que serve. @param {string} id */
  const incluir = (id) => mudar(id, valorDaOrigem(campos[id], origensDoCampo(campos[id], colunas, fonte).slice(1).sort((a, b) => Number(b.value.startsWith("c:")) - Number(a.value.startsWith("c:")))[0].value));
  return (
    <>
      <TextoComCampos label={t("automation.tituloDoLancamento", "Título")} value={acao.titulo ?? ""} campos={colunas} onChange={(titulo) => por({ titulo })} required maxLength={LIMITES_AUTOMACAO.titulo} testId="automacao-titulo" />
      {camposNaTela(campos, acao.corpo).map(([id, c]) => {
        const valor = acao.corpo[id];
        const origem = origemDoValor(c, valor);
        const comValorAoLado = origem === ORIGEM.dia || origem === ORIGEM.fixo;
        const origens = origensDoCampo(c, colunas, fonte);
        return (
          <React.Fragment key={id}>
            <Escolha label={c.nome} required={c.obrigatorio} value={origem} span={comValorAoLado ? 7 : 12} onChange={(o) => mudar(id, valorDaOrigem(c, o))} options={origens.some((o) => o.value === origem) ? origens : [...origens, { value: origem, label: t("automation.naoExisteMais", "Não existe mais") }]} />
            {origem === ORIGEM.texto ? <TextoComCampos label={t("automation.textoDe", "Texto de {{campo}}", { campo: c.nome })} value={valor.texto ?? valor} campos={colunas} onChange={(texto) => mudar(id, { texto })} required={c.obrigatorio} maxLength={LIMITES_AUTOMACAO.texto} testId={`automacao-texto-${id}`} /> : null}
            {comValorAoLado ? <ValorDoCampo id={id} campo={c} valor={valor} origem={origem} mesa={mesa} operacao={acao.operacao} onChange={(v) => mudar(id, v)} /> : null}
          </React.Fragment>
        );
      })}
      {sobram ? (
        <div className="mk-aut__regra is-propria col-span-12" data-testid="automacao-campos-sairam">
          <p>{t("automation.camposSairam", { one: "{{count}} campo preenchido aqui saiu do módulo, ou não está liberado para você.", other: "{{count}} campos preenchidos aqui saíram do módulo, ou não estão liberados para você." }, { count: sobram })}</p>
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => por({ corpo: semOsQueSairam(campos, acao.corpo) })}>{t("automation.tirar", "Tirar")}</button>
        </div>
      ) : null}
      {faltam.length ? (
        <div className="col-span-12">
          <MenuSuspenso
            className="mk-aut__mais" rotulo={t("automation.preencherOutro", "Preencher outro campo")} testId="automacao-outro-campo" alinhar="start"
            icone={<><Mais className="h-4 w-4" aria-hidden /> {t("automation.preencherOutro", "Preencher outro campo")}</>}
            menu={{ itens: faltam.map(([id, c]) => ({ id, titulo: c.nome })), aoEscolher: incluir }}
          />
        </div>
      ) : null}
    </>
  );
}
