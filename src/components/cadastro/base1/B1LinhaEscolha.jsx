import React, { useRef, useState } from "react";
import { useCelular } from "@/components/common/MobileSheet";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import B1Linha from "@/components/cadastro/base1/B1Linha";
import { t } from "@/lib/i18n";

export { textoDeLinha };

/**
 * MODELO DE LINHAS DO MOTOR BASE1 — a linha de ESCOLHA (uma opção entre várias).
 *
 * Na linha: o nome do campo à esquerda e o valor à direita (cinza claro quando vazio), com o símbolo de atenção
 * quando `erro` (o erro nunca é só pela cor).
 *
 * No celular, tocar abre o MENU colado na linha: a escolhida leva o ✓ à esquerda e a primeira linha é "Pesquisar".
 * "Pesquisar" troca o menu pela LISTA em folha, que sobe até o meio da tela como as outras listas: pesquisa em
 * cápsula, cartão com as opções (nome e detalhe) e o ✓ na escolhida. O teclado só abre quando tocam na pesquisa.
 *
 * No app do iPhone, o menu e a lista são os do sistema (pontes `menuDoSistema` e `listaDoSistema`, R16); a página só
 * desenha os dela quando o sistema não abre. No computador abre a lista (sem menu).
 *
 * @typedef {{ id: string, rotulo: string, detalhe?: string|null, alerta?: boolean }} OpcaoDaLinha
 * @param {{ rotulo: string, valor: string, opcoes: OpcaoDaLinha[], onEscolher: (id: string) => void, vazio?: string,
 *   obrigatorio?: boolean, erro?: boolean|string, testId?: string, semPesquisa?: boolean, textoVazio?: string,
 *   travado?: boolean, detalhe?: React.ReactNode, nota?: React.ReactNode, antes?: React.ReactNode, titulo?: string, [k: string]: any }} props
 */

export default function B1LinhaEscolha({
  rotulo,
  valor,
  opcoes,
  onEscolher,
  vazio = t("common.escolher", "Escolher"),
  obrigatorio = false,
  erro = false,
  testId,
  semPesquisa = false,
  textoVazio = t("common.nadaParaEscolher", "Nada para escolher"),
  travado = false,
  detalhe = null,
  nota = null,
  antes = null,
  titulo = undefined,
  ...daEscolha
}) {
  const celular = useCelular();
  const botaoRef = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const [aberto, setAberto] = useState(false);
  const atual = opcoes.find((o) => o.id === valor) || null;

  return (
    <>
      {/* A linha é a peça única do modelo (`B1Linha`). Abre menu: as duas setinhas; abre outra lista: a seta para a direita. */}
      <B1Linha
        linhaRef={botaoRef}
        rotulo={rotulo}
        detalhe={detalhe}
        obrigatorio={obrigatorio}
        erro={erro}
        nota={nota}
        antes={antes}
        travado={travado}
        valor={atual ? textoDeLinha(atual.rotulo) : ""}
        vazio={vazio}
        cinza={!celular}
        seta={travado ? null : celular ? "escolher" : "abrir"}
        aoTocar={() => setAberto(true)}
        testId={testId}
        aria-haspopup={celular ? "menu" : "dialog"}
        aria-expanded={aberto || undefined}
        aria-label={typeof rotulo === "string" ? rotulo : undefined}
      />
      {/* A escolha (menu + lista com pesquisa) é a peça única do sistema. */}
      <B1Escolha
        aberto={aberto}
        onFechar={() => setAberto(false)}
        ancora={() => botaoRef.current}
        titulo={titulo ?? (typeof rotulo === "string" ? rotulo : t("common.escolher", "Escolher"))}
        valor={valor}
        opcoes={opcoes}
        onEscolher={onEscolher}
        semPesquisa={semPesquisa}
        textoVazio={textoVazio}
        testId={testId}
        {...daEscolha}
      />
    </>
  );
}
