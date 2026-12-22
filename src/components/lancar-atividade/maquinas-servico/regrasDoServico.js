/**
 * As regras puras das telas das MÁQUINAS DO SERVIÇO (o serviço em andamento num pasto): números, tempos, o saldo de
 * calda no tanque do implemento, os textos de cada registro do diário e as opções de máquina, implemento e pessoa.
 * Sem React: as telas e o painel do pasto usam daqui.
 */

import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { diaBr, numeroBr, textosDoMedidor } from "@/components/lancar-atividade/regrasDaTela";
import { motivoSemMarca, tipoDoRegistroDaMaquina } from "@/domain/atividades/tipoDoRegistroDaMaquina";
import { comSimbolo, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Número de um texto pt-BR ("2,5") ou de um número; sem número, `null`. @param {unknown} valor @returns {number|null} */
export const numeroDe = (valor) => {
  const n = typeof valor === "number" ? valor : parseDecimalPtBR(String(valor ?? ""));
  return n !== null && Number.isFinite(n) ? n : null;
};

/** "1.200 L" (litros redondos); sem número, "—". @param {number|null} litros */
export const litrosBr = (litros) => (litros === null ? "—" : `${numeroBr(Math.round(litros))} L`);

/** A ordem dos registros: a data de criação (ou do dia) e o id. @param {any} registro */
export const ordemDoRegistro = (registro) => `${String(registro?.created_date || registro?.data || "")}|${String(registro?.id || "")}`;

/**
 * O tipo do registro do diário para as telas ("dia" quando não vem). O `insumos` do servidor vira o subtipo pelos
 * campos (calda, carga, sobra, uso_sobra, transferencia, descarte, perda).
 * @param {any} registro
 */
export const tipoDoRegistro = (registro) => tipoDoRegistroDaMaquina(registro);

/** A área feita no dia (ha); sem área, 0. @param {any} registro */
export const areaFeita = (registro) => {
  const n = numeroDe(registro?.area_feita ?? "");
  return n !== null && n > 0 ? n : 0;
};

/** O uso do medidor no dia (final − inicial, 1 casa), ou `null` sem as duas leituras. @param {any} registro */
export const usoDoDia = (registro) => {
  const inicial = numeroDe(registro?.horimetro_inicial);
  const final = numeroDe(registro?.horimetro_final);
  return inicial !== null && final !== null && final > inicial ? Math.round((final - inicial) * 10) / 10 : null;
};

/** "HH:MM" de agora (relógio do aparelho). */
export const horaAgora = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * Minutos de uma hora a outra ("HH:MM"); passando da meia-noite, conta o dia seguinte. Sem uma das duas, `null`.
 * @param {string|null|undefined} inicio @param {string|null|undefined} fim @returns {number|null}
 */
export const minutosEntre = (inicio, fim) => {
  const minutos = (/** @type {string|null|undefined} */ hora) => {
    const [h, m] = String(hora || "").split(":").map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };
  const a = minutos(inicio);
  const b = minutos(fim);
  if (a === null || b === null) return null;
  return b >= a ? b - a : b + 1440 - a;
};

/** "45 min", "2 h", "2 h 15 min"; sem tempo, "—". @param {number|null} minutos */
export const tempoBr = (minutos) => {
  if (minutos === null) return "—";
  if (minutos < 60) return `${minutos} min`;
  return `${Math.floor(minutos / 60)} h${minutos % 60 ? ` ${minutos % 60} min` : ""}`;
};

/** O deslocamento ainda aberto (sem hora de chegada) entre os registros, ou `null`. @param {any[]} registros */
export const deslocamentoAberto = (registros) =>
  // D-PROD-643: a máquina com medidor fecha pela leitura da chegada (a hora fica opcional).
  registros.find((r) => tipoDoRegistro(r) === "deslocamento" && !r.hora_fim && (r.horimetro_final === null || r.horimetro_final === undefined || r.horimetro_final === "")) || null;

/**
 * D-PROD-643 — a saída do deslocamento em texto: a hora ("06:00") ou, sem ela, a leitura do medidor ("1.000 km").
 * @param {any} registro @param {{ unidade: string }} [medidor]
 */
export const saidaDoDeslocamento = (registro, medidor) => {
  if (registro?.hora_inicio) return String(registro.hora_inicio);
  const leitura = numeroDe(registro?.horimetro_inicial);
  return leitura !== null ? `${numeroNaTela(leitura)}${medidor?.unidade ? ` ${medidor.unidade}` : ""}` : "—";
};

/**
 * D-PROD-643 — o que o deslocamento andou: o uso pelas leituras (na unidade do medidor) ou o tempo pelas horas.
 * @param {any} registro @param {{ unidade: string }} [medidor] @returns {string|null}
 */
export const andouNoDeslocamento = (registro, medidor) => {
  const uso = usoDoDia(registro);
  if (uso !== null) return `${numeroNaTela(uso)}${medidor?.unidade ? ` ${medidor.unidade}` : ""}`;
  return registro?.hora_inicio && registro?.hora_fim ? tempoBr(minutosEntre(registro.hora_inicio, registro.hora_fim)) : null;
};

/** Os textos do medidor da máquina do cadastro (horímetro, odômetro ou contador). @param {any} cadastro */
export const textosDoMedidorDaMaquina = (cadastro) => textosDoMedidor(cadastro?.medidor_tipo);

/**
 * @typedef {{ id: string, rotulo: string, detalhe?: string|null }} Opcao
 * @typedef {{ maquinas: Opcao[], implementos: Opcao[], pessoas: Opcao[] }} OpcoesDoServico
 */

/**
 * As opções das telas: as máquinas (com o tipo do medidor), os implementos (o primeiro é "NENHUM") e as pessoas (só os
 * funcionários do cadastro: o servidor grava o operador como um parceiro com o papel Funcionário e recusa o usuário da
 * sessão, D-PROD-615).
 * @param {{ maquinas?: any[], implementos?: any[], funcionarios?: any[] }} dados @param {any} [_usuario]
 * @returns {OpcoesDoServico}
 */
export const opcoesDoServico = (dados, _usuario) => ({
  maquinas: (dados?.maquinas ?? []).map((m) => ({
    id: String(m.id),
    rotulo: `${m.codigo_frota ? `${m.codigo_frota} · ` : ""}${String(m.nome || "").toUpperCase()}`,
    detalhe: m.medidor_tipo === "ODOMETRO" ? t("machinery.odometro", "Odômetro") : m.medidor_tipo ? t("machinery.horimetro", "Horímetro") : t("machinery.semMedidor", "Sem medidor"),
  })),
  implementos: [
    { id: "", rotulo: t("machinery.nenhum2", "NENHUM"), detalhe: t("machinery.soAMaquina", "Só a máquina") },
    ...(dados?.implementos ?? []).map((m) => ({
      id: String(m.id),
      rotulo: String(m.nome || "").toUpperCase(),
      detalhe: m.codigo_frota ? t("machinery.implemento2", "Implemento · {{codigo_frota}}", { codigo_frota: m.codigo_frota }) : t("machinery.implemento", "Implemento"),
    })),
  ],
  pessoas: (dados?.funcionarios ?? []).map((f) => ({
    id: String(f.id),
    rotulo: String(f.nome || "").toUpperCase(),
    detalhe: f.funcao || f.cargo || t("machinery.funcionario", "Funcionário"),
  })),
});

/** O que a lista do responsável mostra quando a fazenda não tem funcionário (o operador tem de ser um). */
export const TEXTO_SEM_FUNCIONARIO = "Nenhum funcionário nesta fazenda. Cadastre em Parceiros com o papel Funcionário.";

/**
 * Os nomes da máquina do serviço e do implemento dela (pelas opções; sem achar, o nome gravado).
 * @param {any} maquinaDoServico @param {OpcoesDoServico} op @returns {{ maq: string, imp: string }}
 */
export const nomesDaMaquina = (maquinaDoServico, op) => {
  const maq = op.maquinas.find((m) => m.id === String(maquinaDoServico?.bem_id))?.rotulo || String(maquinaDoServico?.bem_nome || t("machinery.maquina", "Máquina")).toUpperCase();
  const imp = maquinaDoServico?.implemento_bem_id
    ? op.implementos.find((m) => m.id === String(maquinaDoServico.implemento_bem_id))?.rotulo || String(maquinaDoServico?.implemento_nome || "").toUpperCase()
    : "";
  return { maq, imp };
};

/**
 * O saldo de calda no tanque do implemento, pelos registros do diário em ordem: a sobra anotada vira o saldo; o uso, o
 * descarte e a perda tiram; a transferência tira de um e põe no outro. `origemServicoId` é o serviço de onde a calda
 * veio (só com saldo).
 * @param {string} implementoId @param {any[]} registros o diário @param {any[]} escala as máquinas dos serviços
 * @returns {{ saldo: number, origemServicoId: string|null }}
 */
export const saldoDoTanque = (implementoId, registros, escala) => {
  if (!implementoId) return { saldo: 0, origemServicoId: null };
  const servicoDaMaquina = new Map((escala || []).map((m) => [String(m.id), String(m.servico_id)]));
  let saldo = 0;
  /** @type {string|null} */
  let origem = null;
  const emOrdem = [...(registros || [])].sort((a, b) => (ordemDoRegistro(a) < ordemDoRegistro(b) ? -1 : 1));
  for (const r of emOrdem) {
    const tipo = tipoDoRegistro(r);
    const desteImplemento = String(r.implemento_bem_id || "") === String(implementoId);
    const litros = numeroDe(r.litros) || 0;
    if (tipo === "sobra" && desteImplemento) {
      saldo = litros;
      origem = servicoDaMaquina.get(String(r.maquina_servico_id)) || null;
    } else if ((tipo === "uso_sobra" || tipo === "descarte" || tipo === "perda") && desteImplemento) {
      saldo -= litros;
    } else if (tipo === "transferencia") {
      if (desteImplemento) saldo -= litros;
      if (String(r.destino_implemento_id || "") === String(implementoId)) {
        saldo += litros;
        origem = r.origem_servico_id || origem;
      }
    }
  }
  saldo = Math.max(0, Math.round(saldo * 100) / 100);
  return { saldo, origemServicoId: saldo > 0 ? origem : null };
};

/**
 * O resumo de um registro de insumos, abastecimento ou manutenção no diário: a frase (`extra`) e o valor da direita.
 * Dos outros tipos (dia, deslocamento, troca), `null`.
 * @param {any} registro @param {OpcoesDoServico} op @returns {{ extra: string, valor: string } | null}
 */
export const resumoDoRegistro = (registro, op) => {
  const tipo = tipoDoRegistro(registro);
  const nomeDoImplemento = (/** @type {unknown} */ id) => op.implementos.find((m) => m.id === String(id || ""))?.rotulo || t("machinery.outroImplemento", "outro implemento");
  const litros = litrosBr(numeroDe(registro.litros));
  const produtos = registro.produtos || [];
  switch (tipo) {
    case "calda":
      return { extra: t("machinery.caldaComProdutos", { one: "Calda {{volume}} · {{count}} produto", other: "Calda {{volume}} · {{count}} produtos" }, { volume: litrosBr(numeroDe(registro.volume_l)), count: produtos.length }), valor: t("machinery.calda", "Calda") };
    case "carga":
      return {
        extra: t("machinery.cargaComProdutos", "Carga: {{produtos}}", { produtos: produtos.map((/** @type {any} */ p) => `${String(p.produto_nome || "").toLowerCase()} ${numeroBr(numeroDe(p.quantidade))} ${String(p.unidade || "").toLowerCase()}`).join(", ") }),
        valor: t("machinery.carga", "Carga"),
      };
    case "sobra":
      return { extra: t("machinery.sobrouLitrosNoTanque", "Sobrou {{litros}} no tanque", { litros }), valor: t("machinery.sobra", "Sobra") };
    case "uso_sobra":
      return { extra: t("machinery.usouDaSobraDoTanque", "Usou {{litros}} da sobra do tanque", { litros }), valor: t("machinery.sobra", "Sobra") };
    case "transferencia":
      return { extra: t("machinery.passouPara", "Passou {{litros}} para {{implemento}}", { litros, implemento: nomeDoImplemento(registro.destino_implemento_id) }), valor: t("machinery.passou", "Passou") };
    case "descarte":
      return { extra: t("machinery.descartouDeCalda", "Descartou {{litros}} de calda", { litros }), valor: t("machinery.descarte", "Descarte") };
    case "perda":
      return { extra: t("machinery.perdaDe", "Perda de {{litros}}: {{motivo}}", { litros, motivo: motivoSemMarca(registro.motivo).toLowerCase() }), valor: t("machinery.perda2", "Perda") };
    case "abastecimento": {
      // O servidor devolve o combustível na linha de `produtos` (o `produto_nome` solto é o do formato antigo).
      const combustivel = registro.produto_nome || produtos[0]?.produto_nome;
      return { extra: combustivel ? t("machinery.abasteceuDe", "Abasteceu {{litros}} de {{combustivel}}", { litros, combustivel: String(combustivel).toLowerCase() }) : t("machinery.abasteceu", "Abasteceu {{litros}}", { litros }), valor: litros };
    }
    case "manutencao":
      return { extra: t("machinery.manutencaoTipoDescricao", "Manutenção {{tipo}}: {{descricao}}", { tipo: String(registro.tipo_manutencao || "").toLowerCase(), descricao: String(registro.descricao || "").toLowerCase() }), valor: t("machinery.manut", "Manut.") };
    default:
      return null;
  }
};

/**
 * As linhas do detalhe de um registro de insumos, abastecimento ou manutenção (rótulo, valor).
 * @param {any} registro @param {OpcoesDoServico} op @param {any[]} produtos o cadastro dos produtos (para o nome)
 * @returns {Array<[string, string]>}
 */
export const linhasDoRegistroDeInsumo = (registro, op, produtos) => {
  const tipo = tipoDoRegistro(registro);
  const nomeDoProduto = (/** @type {unknown} */ id) => (produtos || []).find((p) => String(p.id) === String(id))?.nome || t("machinery.produto", "Produto");
  /** @type {Array<[string, string]>} */
  const base = [
    [t("machinery.data", "Data"), diaBr(registro.data)],
    [t("machinery.operador", "Operador"), String(registro.operador_nome || "—").toUpperCase()],
  ];
  if (tipo === "calda" || tipo === "carga") {
    return [
      ...base,
      ...(tipo === "calda" ? /** @type {Array<[string, string]>} */ ([[t("machinery.volume", "Volume"), litrosBr(numeroDe(registro.volume_l))]]) : []),
      ...(registro.produtos || []).map((/** @type {any} */ p) => /** @type {[string, string]} */ ([
        String(p.produto_nome || nomeDoProduto(p.produto_id)).toUpperCase(),
        `${numeroBr(numeroDe(p.quantidade))} ${String(p.unidade || "").toLowerCase()}`,
      ])),
    ];
  }
  if (tipo === "abastecimento") {
    const leitura = numeroDe(registro.leitura);
    return [
      ...base,
      [t("machinery.litros", "Litros"), litrosBr(numeroDe(registro.litros))],
      [t("machinery.combustivel", "Combustível"), String(registro.produto_nome || registro.produtos?.[0]?.produto_nome || nomeDoProduto(registro.produto_id || registro.produtos?.[0]?.produto_id)).toUpperCase()],
      [t("machinery.leitura", "Leitura"), leitura !== null ? numeroBr(leitura) : "—"],
    ];
  }
  if (tipo === "manutencao") {
    const horas = numeroDe(registro.horas_parada);
    const custo = numeroDe(registro.custo);
    return [
      ...base,
      [t("machinery.tipo", "Tipo"), String(registro.tipo_manutencao || "—")],
      [t("machinery.oQueFoiFeito", "O que foi feito"), String(registro.descricao || "—")],
      [t("machinery.horasParada", "Horas parada"), horas ? `${numeroBr(horas)} h` : "—"],
      [t("machinery.custo", "Custo"), custo ? comSimbolo(numeroBr(custo)) : "—"],
    ];
  }
  const resumo = resumoDoRegistro(registro, op);
  return [...base, [t("machinery.oQueFoi", "O que foi"), resumo?.extra || "—"], ...(registro.motivo ? /** @type {Array<[string, string]>} */ ([[t("machinery.motivo", "Motivo"), motivoSemMarca(registro.motivo)]]) : [])];
};

/** O título da tela do registro, pelo tipo. */
export const TITULO_DO_REGISTRO = Object.freeze({
  get deslocamento() { return t("common.deslocamento", "Deslocamento"); },
  get troca_implemento() { return t("machinery.trocaDeImplemento", "Troca de implemento"); },
  get calda() { return t("machinery.calda", "Calda"); },
  get carga() { return t("machinery.cargaDoImplemento", "Carga do implemento"); },
  get sobra() { return t("machinery.sobraNoTanque", "Sobra no tanque"); },
  get uso_sobra() { return t("machinery.usoDaSobra", "Uso da sobra"); },
  get transferencia() { return t("machinery.caldaPassada", "Calda passada"); },
  get descarte() { return t("machinery.descarteDeCalda", "Descarte de calda"); },
  get perda() { return t("machinery.perdaDeCalda", "Perda de calda"); },
  get abastecimento() { return t("common.abastecimento", "Abastecimento"); },
  get manutencao() { return t("common.manutencao", "Manutenção"); },
  get insumos() { return t("common.insumos", "Insumos"); },
});

/** O aviso de sucesso de cada registro do diário, pelo tipo (o dia: "Dia da máquina gravado."). */
export const MENSAGEM_DO_REGISTRO = Object.freeze({
  get deslocamento() { return t("machinery.deslocamentoAberto", "Deslocamento aberto."); },
  get troca_implemento() { return t("machinery.implementoTrocado", "Implemento trocado."); },
  get calda() { return t("machinery.caldaLancada", "Calda lançada."); },
  get carga() { return t("machinery.cargaLancada", "Carga lançada."); },
  get sobra() { return t("machinery.sobraDoTanqueAnotada", "Sobra do tanque anotada."); },
  get uso_sobra() { return t("machinery.sobraUsadaNesteServico", "Sobra usada neste serviço."); },
  get transferencia() { return t("machinery.caldaPassadaParaOOutroImplemento", "Calda passada para o outro implemento."); },
  get descarte() { return t("machinery.descarteAnotado", "Descarte anotado."); },
  get perda() { return t("machinery.perdaAnotada", "Perda anotada."); },
  get abastecimento() { return t("machinery.abastecimentoLancado", "Abastecimento lançado."); },
  get manutencao() { return t("machinery.manutencaoLancada", "Manutenção lançada."); },
});

/** Os destinos da sobra de calda. */
export const DESTINOS_DA_SOBRA = Object.freeze([
  { id: "transferencia", get rotulo() { return t("machinery.passarParaOutroImplemento", "PASSAR PARA OUTRO IMPLEMENTO"); }, get detalhe() { return t("machinery.oImplementoQuebrouOuVaiParaOutra", "O implemento quebrou ou vai para outra frente"); } },
  { id: "descarte", get rotulo() { return t("machinery.descartar", "DESCARTAR"); }, get detalhe() { return t("machinery.contaNoServicoDeOrigem", "Conta no serviço de origem"); } },
  { id: "perda", get rotulo() { return t("machinery.perda", "PERDA"); }, get detalhe() { return t("machinery.vazouEstragouContaNoServicoDeOrigem", "Vazou, estragou… conta no serviço de origem"); } },
]);

/** Os tipos de manutenção. */
export const TIPOS_DE_MANUTENCAO = Object.freeze([
  { id: "Corretiva", get rotulo() { return t("machinery.corretiva", "CORRETIVA"); }, get detalhe() { return t("machinery.quebrouEFoiConsertada", "Quebrou e foi consertada"); } },
  { id: "Preventiva", get rotulo() { return t("machinery.preventiva", "PREVENTIVA"); }, get detalhe() { return t("machinery.revisaoTrocaDeOleoGraxa", "Revisão, troca de óleo, graxa…"); } },
]);

/** Os produtos que são combustível (a lista do abastecimento; sem nenhum, todos). */
export const COMBUSTIVEL = /DIESEL|GASOLINA|ETANOL|ARLA/i;
