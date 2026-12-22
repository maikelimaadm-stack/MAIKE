import React from "react";
import B1Linha, { B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import { ACOES_DO_MODELO, VAZIO_DO_MODELO } from "@/lib/base1/modeloMobile";
import { menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";
import { listaDoSistemaDisponivel } from "@/lib/nativo/abasNativasIos";
import { t } from "@/lib/i18n";

/**
 * MODELO BASE1 DO CELULAR — a linha de FOTO.
 *
 * O nome à esquerda ("Fotos") e a ação "Adicionar" à direita, em azul, sem setinha. Tocar pergunta de onde vem a
 * foto — "Tirar foto" (abre a câmera) ou "Escolher da galeria" — no menu do modelo, e entrega os arquivos em
 * `aoEscolher` (o mesmo evento do `<input type="file">`; quem confere, reduz e guarda a foto continua sendo a tela).
 *
 * App do iPhone (R16): quem pergunta é o seletor de arquivo do sistema, que já traz fototeca, câmera e arquivos.
 * Ele abre direto, no mesmo toque: o seletor de arquivo só abre dentro de um toque, e o menu do sistema responde
 * depois dele.
 *
 * As miniaturas não são desta peça: a tela põe as dela logo abaixo (`B1Conteudo`).
 *
 * @param {{ rotulo?: string, detalhe?: React.ReactNode, aoEscolher: (e: React.ChangeEvent<HTMLInputElement>) => void,
 *   varias?: boolean, desabilitado?: boolean, testId?: string }} props
 */
export default function B1LinhaFoto({ rotulo = t("common.fotos", "Fotos"), detalhe = null, aoEscolher, varias = true, desabilitado = false, testId = undefined }) {
  const botaoRef = React.useRef(/** @type {HTMLButtonElement | null} */ (null));
  const cameraRef = React.useRef(/** @type {HTMLInputElement | null} */ (null));
  const galeriaRef = React.useRef(/** @type {HTMLInputElement | null} */ (null));
  const [aberto, setAberto] = React.useState(false);

  const abrir = () => {
    if (menuDoSistemaLigado() || listaDoSistemaDisponivel()) galeriaRef.current?.click();
    else setAberto(true);
  };

  return (
    <>
      <B1Linha rotulo={rotulo} detalhe={detalhe} testId={testId}>
        <B1ValorEscolha
          ref={botaoRef}
          acao={VAZIO_DO_MODELO.adicionar}
          onClick={abrir}
          disabled={desabilitado}
          aria-haspopup="menu"
          aria-expanded={aberto}
          aria-label={`${VAZIO_DO_MODELO.adicionar} ${rotulo.toLowerCase()}`}
          data-testid={testId ? `${testId}-adicionar` : undefined}
        />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden disabled={desabilitado} aria-label={t("common.tirarFotoComACamera", "Tirar foto com a câmera")} onChange={aoEscolher} data-b1-foto="camera" />
        <input ref={galeriaRef} type="file" accept="image/*" multiple={varias} hidden disabled={desabilitado} aria-label={t("common.escolherFotosDaGaleria", "Escolher fotos da galeria")} onChange={aoEscolher} data-b1-foto="galeria" />
      </B1Linha>
      {/* De onde vem a foto: o menu do modelo (a peça única de escolha). Escolher abre o seletor no mesmo toque. */}
      <B1Escolha
        aberto={aberto}
        onFechar={() => setAberto(false)}
        ancora={() => botaoRef.current?.closest("[data-b1-linha]") ?? botaoRef.current}
        titulo={rotulo}
        valor={null}
        opcoes={[
          { id: "camera", rotulo: ACOES_DO_MODELO.tirarFoto },
          { id: "galeria", rotulo: ACOES_DO_MODELO.daGaleria },
        ]}
        onEscolher={(id) => (id === "camera" ? cameraRef : galeriaRef).current?.click()}
        semPesquisa
        testId={testId ? `${testId}-origem` : undefined}
      />
    </>
  );
}
