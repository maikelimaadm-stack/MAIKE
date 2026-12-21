/**
 * As telas das MÁQUINAS DO SERVIÇO (o serviço em andamento num pasto: várias máquinas, o diário de cada uma, o
 * operador e a conclusão). O painel do pasto importa daqui; cada tela recebe as mesmas props do modelo aprovado
 * (o nome no artefato está no comentário ao lado).
 */

// As telas.
export { default as TelaInsumos } from "./TelaInsumos"; // artefato: Rve
export { default as TelaReceita } from "./TelaReceita"; // artefato: Pve
export { default as TelaSobra } from "./TelaSobra"; // artefato: Lve
export { default as TelaDestinoDaSobra } from "./TelaDestinoDaSobra"; // artefato: qve
export { default as TelaAbastecimento } from "./TelaAbastecimento"; // artefato: $ve
export { default as TelaConcluirServico } from "./TelaConcluirServico"; // artefato: Uve
export { default as TelaAdicionarMaquina } from "./TelaAdicionarMaquina"; // artefato: Bve
export { default as TelaLancamentosDaMaquina } from "./TelaLancamentosDaMaquina"; // artefato: Gve
export { default as TelaMaquinaDoServico } from "./TelaMaquinaDoServico"; // artefato: Hve
export { default as TelaDiaLancado } from "./TelaDiaLancado"; // artefato: Zve
// D-PROD-644: a correção sem estorno do registro do diário (a manutenção da máquina abre a de `manutencao-bem`).
export { default as TelaCorrigirRegistro } from "./TelaCorrigirRegistro";
export { default as BotaoAdicionarMaquina } from "./BotaoAdicionarMaquina"; // artefato: Kve
export { default as TelaLancarDia } from "./TelaLancarDia"; // artefato: Wve
export { default as TelaDeslocamento } from "./TelaDeslocamento"; // artefato: Qve
export { default as TelaTrocarImplemento } from "./TelaTrocarImplemento"; // artefato: Xve
export { default as MaquinasEmAndamento } from "./MaquinasEmAndamento"; // artefato: Yve

// Os dados e as regras que o painel do pasto também usa.
export { useMaquinasDoServico } from "./useMaquinasDoServico"; // artefato: AZ
export {
  opcoesDoServico, // artefato: mZ
  nomesDaMaquina, // artefato: S8
  areaFeita, // artefato: G0
  saldoDoTanque, // artefato: uZ
  deslocamentoAberto, // artefato: HN
  tipoDoRegistro,
} from "./regrasDoServico";
export { novoOperationIdDoDiario } from "@/services/maquinasServicoService"; // artefato: `diario-${Date.now()}`
