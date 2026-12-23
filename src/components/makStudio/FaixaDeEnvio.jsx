import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Botao } from "./PecasDoStudio";
import { sincronizacaoEmPalavras } from "@/domain/makStudio/aplicativoNaTela";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { CHAVE_DO_USO, enviarDoStudio, usoDoStudio } from "@/services/usoDoStudioService";
import { tipoDeRede } from "@/lib/app/tipoDeRede";
import { t } from "@/lib/i18n";

/** @typedef {import("@/services/usoDoStudioService").Disponivel} Disponivel @typedef {import("@/services/usoDoStudioService").Quem} Quem */

/** Relê o que vem do aparelho quando um envio sobe, volta ou para, e quando a internet cai ou volta. @param {string} parte @param {boolean} online */
export function useReleAFila(parte, online) {
  const cliente = useQueryClient();
  const fila = useFilaDeEnvio();
  useEffect(() => { void cliente.invalidateQueries({ queryKey: [CHAVE_DO_USO, parte] }); }, [cliente, parte, fila, online]);
}

/** Em que pé está o envio, em palavras, com o que a pessoa pode mandar daqui. @param {{ sincronizacao: ReturnType<typeof sincronizacaoEmPalavras>, soWifi?: boolean, online: boolean }} props `soWifi`: há módulo cujas fotos esperam o Wi-Fi */
export default function FaixaDeEnvio({ sincronizacao: s, soWifi = false, online }) {
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  const enviar = async (/** @type {boolean} */ fotos) => {
    setOcupado(true);
    try { await enviarDoStudio(s.ids, { fotos }); } finally { setOcupado(false); void cliente.invalidateQueries({ queryKey: [CHAVE_DO_USO] }); }
  };
  const semSaber = soWifi && online && tipoDeRede() === "desconhecida" ? ` ${t("studio.redeNaoDita", "Este aparelho não diz se está no Wi-Fi: fotos e documentos sobem em qualquer internet.")}` : "";
  return (
    <div className="mk-studio__passo" role="status" data-testid="uso-envio">
      <span>{s.texto}{semSaber}</span>
      {s.enviar || s.fotos ? (
        <div className="mk-studio__conta-acoes">
          {s.enviar ? <Botao rotulo={t("sync.enviarAgora", "Enviar agora")} onClick={() => void enviar(false)} disabled={ocupado} testId="uso-enviar-agora" /> : null}
          {s.fotos ? <Botao rotulo={t("studio.enviarArquivosAgora", "Enviar os arquivos agora")} onClick={() => void enviar(true)} disabled={ocupado} testId="uso-enviar-fotos" /> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Na lista de um módulo: aparece só quando há registro esperando a pessoa, ou foto esperando o Wi-Fi. @param {{ modulo: Disponivel, quem: Quem, online: boolean }} props */
export function EsperandoEnvio({ modulo, quem, online }) {
  useReleAFila("fila", online);
  const r = useQuery({ queryKey: [CHAVE_DO_USO, "fila", modulo.id, quem.empresa_id, quem.ambiente], queryFn: () => usoDoStudio.fila(modulo, quem) }).data;
  return r && (r.pessoa || r.fotos) ? <FaixaDeEnvio sincronizacao={sincronizacaoEmPalavras([r], online)} online={online} /> : null;
}
