import React, { useCallback, useMemo, useRef, useState } from "react";
import EfeitosDoRegistro from "./EfeitosDoRegistro";
import FormularioDoModulo from "./FormularioDoModulo";
import SeloDoRegistro from "./SeloDoRegistro";
import { useCamposEmUso } from "./CamposEmUso";
import { avisoDaAprovacao, envioParado } from "@/domain/makStudio/usoNaTela";
import { usoDoStudio } from "@/services/usoDoStudioService";
import { ICONE_DA_ACAO, ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";
import { entradaInicial, formularioDoRegistro } from "../../../compartilhado/makStudio/tela.js";

const Aprovar = ICONE_DA_ACAO.aprovar.web;
const Atencao = ICONE_DO_STATUS.erro.web;
const Testar = ICONE_DA_ACAO.testar.web;
/** Na versão em teste, o que se lança não é de verdade: isso fica à vista na lista e no registro, em qualquer tamanho de tela. */
/** @param {{ acao?: React.ReactNode }} props `acao`: o que dá para fazer dali */
export const AvisoDeTeste = ({ acao = null }) => (
  <p className="mk-uso__nota mk-uso__teste" role="note" data-testid="uso-em-teste"><Testar className="h-4 w-4" aria-hidden /> <span>{t("studio.emTesteNota", "Em teste: o que você lançar aqui não entra nos registros de verdade.")}</span>{acao}</p>
);
const SEM_ACOES = /** @type {string[]} */ ([]);

/**
 * Um registro de um módulo criado: a mesma tela para lançar, corrigir e ver. As contas, as condições e as recusas são as do
 * módulo; o que ainda falta só fica vermelho depois de tentar salvar.
 * @param {{ modulo: import("@/services/usoDoStudioService").Disponivel, quem: import("@/services/usoDoStudioService").Quem, registro: any|null, editando: boolean, formId: string,
 *   aoSalvar: (o: { entrada: Record<string, any>, copias: Record<string, any>, arquivos: any[] }) => void }} props
 */
export default function RegistroDoModulo({ modulo, quem, registro, editando, formId, aoSalvar }) {
  const def = modulo.documento;
  const celular = useCelular();
  // O que o servidor recusou volta para o formulário como foi digitado.
  const [digitado, setDigitado] = useState(/** @type {Record<string, any>} */ (registro?._digitado ?? {}));
  const [copias, setCopias] = useState(/** @type {Record<string, any>} */ (registro?._copias ?? {}));
  const [secao, setSecao] = useState("");
  const [tentou, setTentou] = useState(false);
  const novas = useRef(/** @type {Map<string, any>} */ (new Map()));

  const contexto = useMemo(() => ({ hoje: quem.hoje, agora: new Date().toISOString(), usuario: quem.usuario, grupos: modulo.grupos ?? null }), [quem, modulo]);
  const inicial = useMemo(() => (registro ? {} : entradaInicial(def, contexto)), [registro, def, contexto]);
  const entrada = useMemo(() => (editando ? { ...inicial, ...digitado } : {}), [editando, inicial, digitado]);
  const tela = useMemo(
    () => formularioDoRegistro(def, { registro, entrada, contexto: { ...contexto, copias }, acoes: editando ? modulo.acoes : SEM_ACOES, mostrar_erros: tentou }),
    [def, registro, entrada, contexto, copias, editando, modulo, tentou],
  );

  const por = (/** @type {any} */ campo, /** @type {any} */ valor) => {
    if (campo.controle !== "cadastro" || campo.multiplo) { setDigitado((d) => ({ ...d, [campo.id]: valor })); return; }
    const r = usoDoStudio.escolher(modulo, campo.id, valor, tela.valores);
    setDigitado((d) => ({ ...d, ...r.entrada }));
    setCopias((c) => ({ ...c, ...r.copias }));
  };
  const aoIncluirFoto = useCallback((/** @type {any} */ arquivo) => { novas.current.set(arquivo.arquivo_id, arquivo); }, []);
  const conteudos = useMemo(() => ({ get: (/** @type {string} */ id) => novas.current.get(id)?.conteudo }), []);
  const uso = useMemo(() => ({ modulo, quem, registroId: registro?.id ?? null, valores: tela.valores, novas: /** @type {any} */ (conteudos), aoIncluirFoto }), [modulo, quem, registro?.id, tela.valores, conteudos, aoIncluirFoto]);
  const emUso = useCamposEmUso(uso);

  const enviar = () => {
    if (!tela.pronto) {
      setTentou(true);
      // Leva à primeira parte que tem o que corrigir.
      const conferida = formularioDoRegistro(def, { registro, entrada, contexto: { ...contexto, copias }, acoes: modulo.acoes, mostrar_erros: true });
      const comErro = new Set(conferida.erros.map((/** @type {any} */ e) => e.campo));
      const parte = conferida.secoes.find((/** @type {any} */ s) => s.grupos.flat().some((/** @type {any} */ c) => comErro.has(c.id)));
      if (parte) setSecao(parte.id);
      return;
    }
    // Só sobe a foto que ficou no campo.
    const usadas = new Set(JSON.stringify(entrada).match(/"arquivo_id":"[^"]+"/g)?.map((x) => x.slice(14, -1)));
    aoSalvar({ entrada, copias, arquivos: [...novas.current.values()].filter((a) => usadas.has(a.arquivo_id)) });
  };

  const aviso = tela.pede_aprovacao && (editando || registro?.situacao === "aberto" || registro?.situacao === "recusado") ? avisoDaAprovacao(def) : null;
  const doAviso = aviso ? tela.secoes.find((/** @type {any} */ s) => s.grupos.flat().some((/** @type {any} */ c) => c.id === aviso.campo)) ?? tela.secoes[tela.secoes.length - 1] : null;
  const motivo = registro?.motivo && ["recusado", "cancelado"].includes(registro.situacao) ? registro.motivo : null;
  const parado = envioParado(registro) ? registro._motivo || t("studio.envioParado", "O servidor não aceitou a última mudança. Corrija e salve de novo, ou descarte em Sincronização.") : null;
  return (
    <div className="mk-uso__registro" data-testid="uso-registro">
      {/* No tablet e no computador o aviso já está no topo, também com o registro aberto. */}
      {celular && quem.ambiente === "teste" ? <AvisoDeTeste /> : null}
      {registro && !editando ? <div className="mk-uso__situacao"><SeloDoRegistro registro={registro} /></div> : null}
      {parado || motivo ? (
        <p className="mk-uso__nota is-erro" role="status">
          <Atencao className="h-4 w-4" aria-hidden /> <span>{parado ?? t("studio.motivoDado", "Motivo: {{motivo}}", { motivo })}</span>
        </p>
      ) : null}
      {registro && !editando ? <EfeitosDoRegistro modulo={modulo} quem={quem} registro={registro} /> : null}
      <div className="mg-b1-record-form">
        <FormularioDoModulo
          tela={tela}
          secao={secao}
          aoMudarSecao={setSecao}
          por={por}
          emUso={emUso}
          formId={formId}
          aoEnviar={editando ? enviar : undefined}
          testId="uso-formulario"
          depoisDaSecao={(s) => (aviso && s.id === doAviso?.id ? <p className="mk-uso__nota" role="note" data-testid="uso-aprovacao"><Aprovar className="h-4 w-4" aria-hidden /> <span>{aviso.texto}</span></p> : null)}
        />
      </div>
    </div>
  );
}
