import React from "react";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import B1LinhaEscolha, { textoDeLinha } from "@/components/cadastro/base1/B1LinhaEscolha";
import B1Linha, { B1LinhaAcao, B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";

/**
 * MODELO DE LINHAS DO MOTOR BASE1 — o padrão das telas de lançamento e de cadastro no celular.
 * Tela-exemplo: "Adicionar máquina" (Atividades). Guia: docs/engineering/MODELO-LINHAS-BASE1.md.
 *
 * Como montar uma tela:
 *
 *   <B1LinhasTela salvar={<LancLoteRodape textoAcao="Adicionar" enviando={enviando} tipoAcao="button" onAcao={confirmar} onCancelar={voltar} />}>
 *     <B1LinhasGrupo titulo="Máquina" nota="Texto de apoio embaixo do cartão.">
 *       <B1LinhaEscolha rotulo="Máquina" obrigatorio valor={v} opcoes={lista} onEscolher={setV} erro={faltou} />
 *       <B1LinhaValor rotulo="Horas" valor="12 h" />
 *     </B1LinhasGrupo>
 *     <B1LinhaAviso>Esta máquina já está em outro serviço.</B1LinhaAviso>
 *   </B1LinhasTela>
 *
 * O título, o subtítulo ("Setor · Pasto") e o ‹ voltar são da casca da janela (ex.: `CascaDetalhe`); o salvar é o ✓
 * verde do topo, registrado por `salvar`. Sem botão de salvar embaixo.
 */

/**
 * A tela: o fundo e as margens.
 * `salvar`: o salvar da janela, já pronto (o ✓ do topo). Quem é dono da janela é que o entrega (no lançamento, o
 * `LancLoteRodape`): o motor não importa tela nenhuma do sistema (gate:motorbase1-independence).
 * @param {{ salvar?: React.ReactNode, className?: string, children: React.ReactNode, [k: string]: any }} props
 */
export function B1LinhasTela({ salvar = null, className = "", children, ...resto }) {
  return (
    <div className={`b1l-tela${className ? ` ${className}` : ""}`} {...resto}>
      {salvar}
      {children}
    </div>
  );
}

/**
 * Um cartão de linhas, com o título da seção em cima e a nota embaixo (os dois opcionais).
 * `acao` põe um botão de texto à direita do título (ex.: "Tirar" o cartão): `{ rotulo, onClick, tom?: "erro", ariaLabel?, desabilitado? }`
 * ou um elemento pronto.
 * @param {{ titulo?: React.ReactNode, nota?: React.ReactNode, acao?: any, colunas?: 1|2, testId?: string, children: React.ReactNode, [k: string]: any }} props
 */
export function B1LinhasGrupo({ titulo = null, nota = null, acao = null, colunas = 1, testId = undefined, children, ...doGrupo }) {
  const botao =
    acao && typeof acao === "object" && !React.isValidElement(acao) ? (
      <button type="button" className={`b1l-secao__acao${acao.tom === "erro" ? " is-erro" : ""}`} onClick={acao.onClick} disabled={acao.desabilitado} aria-label={acao.ariaLabel} data-testid={acao.testId}>
        {acao.rotulo}
      </button>
    ) : (
      acao
    );
  return (
    <>
      {titulo || botao ? (
        <div className={`b1l-secao${botao ? " b1l-secao--acao" : ""}`}>
          <span>{titulo}</span>
          {botao}
        </div>
      ) : null}
      <div className={`b1l-grupo${colunas === 2 ? " b1l-grupo--2" : ""}`} data-testid={testId} {...doGrupo}>
        {children}
      </div>
      {nota ? <div className="b1l-aviso is-nota"><span>{nota}</span></div> : null}
    </>
  );
}

/**
 * Texto de apoio solto (fora ou dentro do cartão): pequeno e cinza; `alerta` em vermelho.
 * @param {{ alerta?: boolean, testId?: string, children: React.ReactNode }} props
 */
export function B1Apoio({ alerta = false, testId = undefined, children }) {
  return <p className={`b1l-apoio${alerta ? " is-alerta" : ""}`} role={alerta ? "alert" : undefined} data-testid={testId}>{children}</p>;
}

/**
 * Linha só de leitura: nome à esquerda, valor à direita (cinza). É a peça única `B1Linha`.
 * @param {{ rotulo: React.ReactNode, valor: React.ReactNode, detalhe?: React.ReactNode, testId?: string }} props
 */
export function B1LinhaValor({ rotulo, valor, detalhe = null, testId }) {
  return <B1Linha rotulo={rotulo} detalhe={detalhe} valor={valor ?? "—"} cinza testId={testId} />;
}

/**
 * Linha de DIGITAR: nome à esquerda, caixa de digitar à direita (texto ou número). É a peça única `B1Linha`.
 * @param {{ rotulo: React.ReactNode, valor: string, onMudar: (v: string) => void, obrigatorio?: boolean, erro?: boolean|string,
 *   placeholder?: string, tipo?: string, modo?: "decimal"|"numeric"|"text"|"tel"|"email", testId?: string, nota?: React.ReactNode,
 *   detalhe?: React.ReactNode, travado?: boolean, antes?: React.ReactNode, [k: string]: any }} props
 */
export function B1LinhaTexto({ rotulo, valor, onMudar, obrigatorio = false, erro = false, placeholder = "", tipo = "text", modo = undefined, testId, nota = null, detalhe = null, travado = false, antes = null, ...daCaixa }) {
  const id = React.useId();
  return (
    <B1Linha rotulo={rotulo} detalhe={detalhe} obrigatorio={obrigatorio} erro={erro} nota={nota} antes={antes} htmlFor={id} className={travado ? "is-leitura" : ""}>
      <input
        id={id}
        type={tipo}
        inputMode={modo}
        autoComplete="off"
        value={valor}
        placeholder={placeholder}
        aria-invalid={erro ? true : undefined}
        disabled={travado}
        onChange={(e) => onMudar(e.target.value)}
        data-testid={testId}
        {...daCaixa}
      />
    </B1Linha>
  );
}

/**
 * Aviso embaixo do cartão: nota pequena em cinza com o símbolo de atenção (laranja; vermelho com `tom="erro"`).
 * @param {{ tom?: "aviso" | "erro", children: React.ReactNode }} props
 */
export function B1LinhaAviso({ tom = "aviso", children }) {
  return (
    <div className={`b1l-aviso${tom === "erro" ? " is-erro" : ""}`} role={tom === "erro" ? "alert" : "status"}>
      <ICONE_DO_STATUS.erro.web size={18} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

export { B1Linha, B1LinhaAcao, B1ValorEscolha, B1LinhaEscolha, textoDeLinha };
