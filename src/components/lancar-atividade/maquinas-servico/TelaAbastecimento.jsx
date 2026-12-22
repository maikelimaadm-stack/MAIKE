import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import { depositoInicialDoProduto, depositosDoProduto } from "@/lib/depositosDoProduto";
import { rodapeDeGravar } from "./pecas";
import { COMBUSTIVEL, numeroDe, TEXTO_SEM_FUNCIONARIO } from "./regrasDoServico";
import { t } from "@/lib/i18n";

/**
 * "Abastecimento" da máquina do serviço (artefato: $ve): o combustível (os produtos de diesel, gasolina, etanol e
 * arla; sem nenhum, todos), os litros, de onde saiu, a leitura do medidor (opcional) e quem abasteceu. "Lançar" grava.
 *
 * Regra do dono: "Saiu de" mostra só os depósitos que têm registro de estoque do combustível escolhido (mesmo com
 * saldo zero).
 *
 * Props (as mesmas do artefato): `item` (a máquina do serviço), `op` (as opções do serviço: pessoas), `produtos`,
 * `depositos`, `sub`, `hoje`, `enviando`, `erro`, `onVoltar()` e `onGravar({ data, operador_id, operador_nome,
 * produto_id, produto_nome, local_estoque_id, litros, leitura, tipo: "abastecimento", implemento_bem_id })`.
 *
 * @param {{ item: any, op: import("./regrasDoServico").OpcoesDoServico, produtos: any[], depositos: any[], sub: string, hoje: string,
 *   enviando: boolean, erro: string|null, onGravar: (dados: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaAbastecimento({ item, op, produtos, depositos, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const combustiveis = (produtos || []).filter((p) => COMBUSTIVEL.test(String(p.nome || "")));
  const daLista = combustiveis.length ? combustiveis : produtos || [];
  const opcoesDeProduto = daLista.map((p) => ({ id: String(p.id), rotulo: String(p.nome || "").toUpperCase(), detalhe: p.unidade_estoque || "" }));
  const primeiro = combustiveis[0] || null;
  const [form, setForm] = useState({
    data: hoje || "",
    operador_id: String(item.operador_id || ""),
    operador_nome: String(item.operador_nome || ""),
    produto_id: primeiro ? String(primeiro.id) : "",
    // Só vem escolhido quando o combustível tem registro em um depósito só (D-PROD-531/566), como ao trocar o produto.
    local_estoque_id: primeiro ? depositoInicialDoProduto(depositos || [], primeiro) : "",
    litros: "",
    leitura: "",
  });
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const produtoEscolhido = (produtos || []).find((p) => String(p.id) === form.produto_id) || null;
  const opcoesDeDeposito = depositosDoProduto(depositos || [], produtoEscolhido).map((d) => ({ id: String(d.id), rotulo: String(d.nome || "").toUpperCase(), detalhe: null }));
  const depositoValido = opcoesDeDeposito.some((d) => d.id === form.local_estoque_id);

  const escolherProduto = (/** @type {string} */ id) => {
    const produto = (produtos || []).find((p) => String(p.id) === id) || null;
    const lista = depositosDoProduto(depositos || [], produto).map((d) => String(d.id));
    mudar({ produto_id: id, local_estoque_id: lista.includes(form.local_estoque_id) ? form.local_estoque_id : lista.length === 1 ? lista[0] : "" });
  };

  const gravar = () => {
    const litros = numeroDe(form.litros);
    const faltas = [
      form.produto_id ? "" : "produto",
      form.local_estoque_id && depositoValido ? "" : "deposito",
      litros !== null && litros > 0 ? "" : "litros",
      form.operador_id ? "" : "operador",
    ].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar({
      ...form,
      tipo: "abastecimento",
      produto_nome: opcoesDeProduto.find((p) => p.id === form.produto_id)?.rotulo || "",
      implemento_bem_id: item.implemento_bem_id || "",
    });
  };

  return (
    <CascaDetalhe titulo={t("common.abastecimento", "Abastecimento")} sub={sub} onVoltar={onVoltar} chaveTela={`abast-${item.id}`} anim="empurrar" rodape={rodapeDeGravar({ rotulo: t("machinery.lancar", "Lançar"), enviando, onClick: gravar })} data-testid="atividade-tela-abastecimento">
      <div className="mk-atp mk-atp--form">
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo={t("common.abastecimento", "Abastecimento")}>
          <CampoEscolha
            rotulo={t("machinery.combustivel", "Combustível")}
            obrigatorio
            valor={form.produto_id}
            opcoes={opcoesDeProduto}
            onEscolher={escolherProduto}
            vazio={t("machinery.escolherOCombustivel", "Escolher o combustível")}
            erro={erros.includes("produto")}
            testId="abast-produto"
          />
          <CampoNumero rotulo={t("machinery.litros", "Litros")} valor={form.litros} onMudar={(v) => mudar({ litros: v })} erro={erros.includes("litros")} testId="abast-litros" />
          <CampoEscolha
            rotulo={t("machinery.saiuDe", "Saiu de")}
            obrigatorio
            valor={form.local_estoque_id}
            opcoes={opcoesDeDeposito}
            onEscolher={(v) => mudar({ local_estoque_id: v })}
            vazio={t("machinery.escolherOTanqueOuDeposito", "Escolher o tanque ou depósito")}
            erro={erros.includes("deposito")}
            testId="abast-deposito"
          />
          <CampoNumero rotulo={t("machinery.leituraDoMedidorOpcional", "Leitura do medidor (opcional)")} valor={form.leitura} onMudar={(v) => mudar({ leitura: v })} testId="abast-leitura" />
        </Cartao>
        <Cartao titulo={t("machinery.quemAbasteceu", "Quem abasteceu")}>
          <CampoEscolha
            rotulo={t("machinery.operador", "Operador")}
            obrigatorio
            valor={form.operador_id}
            opcoes={op.pessoas}
            onEscolher={(v) => mudar({ operador_id: v, operador_nome: op.pessoas.find((p) => p.id === v)?.rotulo || "" })}
            vazio={t("common.escolher", "Escolher")}
            erro={erros.includes("operador")}
            testId="abast-operador"
            textoVazio={t("machinery.nenhumFuncionarioNestaFazendaCadastreEmParceiros", "Nenhum funcionário nesta fazenda. Cadastre em Parceiros com o papel Funcionário.")}
          />
        </Cartao>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
