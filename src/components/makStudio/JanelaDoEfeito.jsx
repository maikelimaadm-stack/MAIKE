import React, { useMemo, useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Nota } from "./PecasDoStudio";
import { definirEfeito, escolhasDoEfeito, faltaParaOEfeito, informacoesDoEfeito } from "@/domain/makStudio/efeitos";
import { nomeDoEfeito } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/**
 * De que campos sai cada informação do lançamento que o módulo deixa pronto em outro módulo.
 * @param {{ definicao: Record<string, any>, tipo: string, item?: any, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props
 */
export default function JanelaDoEfeito({ definicao, tipo, item, salvar, aoFechar }) {
  const infos = useMemo(() => informacoesDoEfeito(definicao, tipo), [definicao, tipo]);
  const falta = faltaParaOEfeito(infos);
  const [f, setF] = useState(() => escolhasDoEfeito(infos, item));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const por = (/** @type {string} */ k) => (/** @type {string} */ v) => setF((x) => ({ ...x, [k]: v }));
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const vazio = infos.find((i) => i.obrigatorio && !f[i.id]);
    if (vazio) { setErro(t("studio.escolhaOCampoDe", "Escolha o campo de {{nome}}.", { nome: vazio.nome })); return; }
    setSalvando(true);
    const problema = await salvar(definirEfeito(definicao, tipo, f, item));
    setSalvando(false);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={nomeDoEfeito(tipo)}
      testId="studio-janela-efeito"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-efeito" className="tb-btn tb-btn-green" disabled={salvando || falta.length > 0}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      {falta.length ? <Nota>{t("studio.faltaCampoParaOEfeito", "Falta no módulo um campo para: {{nomes}}. Crie em Campos e volte aqui.", { nomes: falta.join(", ") })}</Nota> : (
        <form id="studio-efeito" onSubmit={enviar} noValidate>
          <p className="mk-studio__nota">{t("studio.efeitoNota", "Escolha de que campo do módulo sai cada informação. Ao confirmar um registro, a saída fica pronta, e nada muda até alguém conferir e confirmar.")}</p>
          <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
            {infos.map((i) => (i.texto
              ? <CampoTexto key={i.id} label={i.nome} value={f[i.id]} onChange={por(i.id)} keepCase maxLength={LIMITES.rotulo} placeholder={i.id === "motivo" ? t("studio.consumoInterno", "Consumo interno") : undefined} span={12} />
              : <CampoSelect key={i.id} label={i.nome} value={f[i.id]} onChange={por(i.id)} span={12} options={[...(i.obrigatorio ? [] : [{ value: "", label: t("studio.oDiaDaConfirmacao", "O dia da confirmação") }]), ...i.campos]} />))}
          </div>
          {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
        </form>
      )}
    </B1Janela>
  );
}
