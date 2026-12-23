import React, { useRef, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Linha, { B1Conteudo } from "@/components/cadastro/base1/B1Linha";
import { useCelular } from "@/components/common/MobileSheet";
import { Botao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { comoFrase, fraseDaFalha } from "@/domain/makStudio/frasesDoUso";
import { baixarDocumento, prepararDocumento, usoDoStudio } from "@/services/usoDoStudioService";
import { avisar } from "@/lib/maikeConfirmar";
import { emMegas } from "@/lib/imagens/fotosDaTarefa";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/** Só ajuda o seletor do aparelho a filtrar; quem confere são os bytes (`prepararDocumento`). */
const ACEITA = ".pdf,.xlsx,.csv,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png,image/webp";

/**
 * Os documentos do campo (D-PROD-818): nome e tamanho, incluir, tirar e baixar. Nenhum se abre dentro do sistema; no aplicativo do
 * aparelho, que não guarda arquivo, baixar é pelo site. @param {{ campo: any, onChange: (v: any) => void, uso: import("./CamposEmUso").EmUso }} props
 */
export default function DocumentosEmUso({ campo, onChange, uso }) {
  const celular = useCelular();
  const documentos = /** @type {any[]} */ (campo.valor ?? []);
  const atuais = useRef(documentos);
  atuais.current = documentos;
  const [lendo, setLendo] = useState(false);
  const [baixando, setBaixando] = useState("");
  const entrada = useRef(/** @type {HTMLInputElement|null} */ (null));
  const cabem = campo.limite === null ? Infinity : campo.limite - documentos.length;
  const conta = campo.limite ? t("studio.fotosDe", "{{count}} de {{limite}}", { count: documentos.length, limite: campo.limite }) : "";
  const naoEntrou = (/** @type {string} */ motivo) => avisar(t("studio.documentoNaoEntrou", "O documento não entrou"), motivo);

  const ler = async (/** @type {File[]} */ escolhidos) => {
    const arquivos = escolhidos.slice(0, cabem === Infinity ? undefined : cabem);
    setLendo(true);
    try {
      for (const arquivo of arquivos) {
        const r = await prepararDocumento(arquivo);
        if (r.ok === false) { await naoEntrou(r.motivo); continue; }
        const { valor, arquivo: novo } = usoDoStudio.novaFoto(r.foto, r.nome);
        uso.aoIncluirFoto({ ...novo, conteudo: r.foto });
        atuais.current = [...atuais.current, valor];
        onChange(atuais.current);
      }
      if (escolhidos.length > arquivos.length) await naoEntrou(comoFrase(fraseDaFalha(uso.modulo.documento, { campo: campo.id, codigo: "quantidade", mensagem: "" })));
    } finally { setLendo(false); }
  };
  const incluir = (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const lendoAgora = ler(Array.from(e.target.files ?? []));
    e.target.value = "";
    uso.aoComecar?.(lendoAgora);
  };
  const baixar = async (/** @type {any} */ d) => {
    setBaixando(d.arquivo_id);
    try {
      if (!(await baixarDocumento(uso, d))) await avisar(t("studio.documentoNaoBaixou", "O documento não foi baixado"), t("studio.documentoNaoBaixouNota", "Ele não está neste aparelho. Confira a internet e tente de novo."));
    } finally { setBaixando(""); }
  };
  const noSite = podeImprimirEExportar();
  if (!campo.editavel && !documentos.length && !celular) {
    return (
      <B1Field label={campo.rotulo} required={campo.obrigatorio} hasValue locked dica={campo.ajuda ?? undefined}>
        <input type="text" readOnly aria-label={campo.rotulo} value="" className={B1_FIELD_CTL_CLS} data-testid={`uso-${campo.id}`} />
      </B1Field>
    );
  }
  return (
    <>
      {celular ? <B1Linha rotulo={campo.rotulo} obrigatorio={campo.obrigatorio} valor={conta} cinza erro={Boolean(campo.erro)} nota={campo.erro ?? campo.ajuda ?? null} /> : null}
      <B1Conteudo classeNoComputador="col-span-12 mk-studio__fotos" data-testid={`uso-${campo.id}`}>
        {celular ? null : <span className="mk-studio__fotos-nome">{campo.rotulo}{campo.obrigatorio ? <span className="req">{"\u00A0*"}</span> : null}{conta ? <small>{conta}</small> : null}</span>}
        {documentos.length ? (
          <Linhas>
            {documentos.map((d) => (
              <Linha
                key={d.arquivo_id} nome={d.nome} detalhe={emMegas(d.tamanho)} testId={`uso-${campo.id}-documento`}
                lado={campo.editavel ? <Botao rotulo={t("studio.tirar", "Tirar")} nome={t("studio.tirarEsteDocumento", "Tirar {{nome}}", { nome: d.nome })} onClick={() => onChange(documentos.length > 1 ? documentos.filter((x) => x !== d) : null)} />
                  : noSite ? <Botao rotulo={t("studio.baixarDocumento", "Baixar")} nome={t("studio.baixarEsteDocumento", "Baixar {{nome}}", { nome: d.nome })} disabled={Boolean(baixando)} onClick={() => void baixar(d)} /> : null}
              />
            ))}
          </Linhas>
        ) : null}
        {campo.editavel && cabem > 0 ? <Botao comMais rotulo={lendo ? t("studio.lendoDocumento", "Lendo…") : t("studio.incluirDocumento", "Incluir documento")} onClick={() => entrada.current?.click()} disabled={lendo} testId={`uso-${campo.id}-incluir`} /> : null}
        {campo.editavel ? <Nota>{t("studio.documentosAceitos", "PDF, planilha (XLSX ou CSV) ou imagem, até {{tamanho}} cada.", { tamanho: emMegas(LIMITES.bytesPorDocumento) })}</Nota>
          : documentos.length && !noSite ? <Nota>{t("studio.documentoSoNoSite", "Para baixar, abra este registro pelo site.")}</Nota> : null}
        {!celular && campo.erro ? <p className="mg-b1-field-msg" role="alert">{campo.erro}</p> : null}
        <input ref={entrada} type="file" accept={ACEITA} multiple={cabem > 1} hidden onChange={incluir} aria-label={t("studio.incluirDocumento", "Incluir documento")} data-testid={`uso-${campo.id}-arquivo`} />
      </B1Conteudo>
    </>
  );
}
