import React, { useMemo, useState } from "react";
import { Input as InputBase } from "@/components/ui/input";
import { Textarea as TextareaBase } from "@/components/ui/textarea";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LancLoteForm, LancLoteRodape, LancLoteSegmento, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { CORES_DISPONIVEIS } from "@/domain/areas/regrasCadastroArea";
import { corpoIdentificador } from "@/domain/lotes/manejoRebanho";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { nomeDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { t, tn } from "@/lib/i18n";

const FL = LancField;
/** O Input do shadcn não declara as props nativas no JSDoc. */
const Input = /** @type {any} */ (InputBase);
const Textarea = /** @type {any} */ (TextareaBase);

const POR = "por";
const REMOVER = "remover";

/** Identificador atual do grupo para mostrar ("—" sem). @param {any} g */
const identAtual = (g) => String(g?.identificador_sigla || g?.identificador_nome || "").trim();

/**
 * Manejo "Identificador" (etapa 4) de um grupo do modelo novo (pasto + categoria):
 * põe, troca ou tira o identificador de parte (ou de todo) o grupo. Só descreve a
 * intenção — quantidade, identificador, data — e entrega o corpo do comando a
 * `onSubmit`. Não há campo de origem: de onde os animais vieram é rastreio
 * automático do servidor.
 *
 * @param {{ grupos: any[], empresaSelecionadaId: string, onSubmit: (corpo: Record<string, any>) => Promise<unknown> | void, onCancel: () => void }} props
 */
export default function IdentificadorGrupoForm({ grupos, empresaSelecionadaId, onSubmit, onCancel }) {
  const lista = useMemo(() => (Array.isArray(grupos) ? grupos.filter((g) => g && Number(g.quantidade_cabecas) > 0) : []), [grupos]);
  const [grupoId, setGrupoId] = useState(() => (lista.length === 1 ? String(lista[0].id) : ""));
  const grupo = lista.find((g) => String(g.id) === grupoId) || null;
  const [modo, setModo] = useState(POR);
  const [quantidade, setQuantidade] = useState(() => (lista.length === 1 ? String(lista[0].quantidade_cabecas) : ""));
  const [sigla, setSigla] = useState("");
  const [nome, setNome] = useState("");
  const [cor, setCor] = useState("");
  // D-PROD-567: abre em hoje da fazenda e o limite é hoje da fazenda (antes, o dia do aparelho).
  const { data, setData, hoje } = useDataDoManejo(empresaSelecionadaId);
  const [observacoes, setObservacoes] = useState("");
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [enviando, setEnviando] = useState(false);
  const temIdentificador = Boolean(grupo && identAtual(grupo));

  const escolherGrupo = (/** @type {string} */ id) => {
    setErro(null);
    setGrupoId(id);
    const g = lista.find((x) => String(x.id) === id);
    setQuantidade(g ? String(g.quantidade_cabecas) : "");
    if (g && !identAtual(g)) setModo(POR);
  };

  const validar = () => {
    if (!grupo) return t("livestock.escolhaOGrupo2", "Escolha o grupo.");
    const q = Number(quantidade);
    if (!Number.isInteger(q) || q < 1) return t("livestock.informeQuantosAnimaisNumeroInteiro1Ou", "Informe quantos animais (número inteiro, 1 ou mais).");
    if (q > Number(grupo.quantidade_cabecas)) return t("livestock.oGrupoTemCabecas", "O grupo tem {{quantidade_cabecas}} cabeças.", { quantidade_cabecas: grupo.quantidade_cabecas });
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) return `${erroData}.`;
    if (modo === POR && !sigla.trim() && !nome.trim()) return t("livestock.informeASiglaOuONomeDo", "Informe a sigla ou o nome do identificador.");
    return null;
  };

  const handleSubmit = async (/** @type {any} */ e) => {
    e?.preventDefault?.();
    if (enviando) return;
    const problema = validar();
    if (problema) {
      setErro(problema);
      return;
    }
    const corpo = corpoIdentificador({
      empresaId: empresaSelecionadaId,
      posicaoId: String(grupo.id),
      quantidade,
      data,
      identificador: modo === REMOVER ? null : { sigla, nome, cor },
      observacoes,
    });
    setEnviando(true);
    try {
      await onSubmit(corpo);
    } finally {
      setEnviando(false);
    }
  };

  const mudar = (/** @type {(v: string) => void} */ set) => (/** @type {any} */ e) => {
    setErro(null);
    set(e.target.value);
  };

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos com título. */}
      <Cartao titulo={t("livestock.grupo2", "Grupo")} testId="identificador-cartao-grupo">
      {lista.length > 1 ? (
        <FL label={t("livestock.grupo2", "Grupo")} required>
          <B1Select value={grupoId} onChange={mudar(escolherGrupo)} className={LL_CTL} aria-label={t("livestock.grupo2", "Grupo")}>
            <option value="">{t("livestock.escolhaOGrupo", "Escolha o grupo")}</option>
            {lista.map((g) => (
              <option key={g.id} value={String(g.id)}>{`${nomeDoGrupo(g)} · ${t("livestock.cabecasCurto", "{{n}} cab", { n: g.quantidade_cabecas })}`}</option>
            ))}
          </B1Select>
        </FL>
      ) : null}
      {grupo ? (
        <Nota data-testid="identificador-alvo">
          {t("livestock.grupo", "Grupo:")} <strong>{nomeDoGrupo(grupo)}</strong> {tn("livestock.cabIdentificadorAtual", "· {{quantidade_cabecas}} cab · Identificador atual:", { quantidade_cabecas: grupo.quantidade_cabecas })} <strong>{identAtual(grupo) || t("livestock.nenhum", "nenhum")}</strong>
        </Nota>
      ) : null}

      {temIdentificador ? (
        <LancLoteSegmento
          rotulo={t("livestock.oQueFazer", "O que fazer")}
          opcoes={[
            { value: POR, label: t("livestock.trocarIdentificador", "Trocar identificador") },
            { value: REMOVER, label: t("livestock.removerIdentificador", "Remover identificador") },
          ]}
          valor={modo}
          onChange={(v) => {
            setErro(null);
            setModo(v);
          }}
        />
      ) : null}
      </Cartao>

      <Cartao titulo={t("livestock.identificador", "Identificador")} testId="identificador-cartao-dados">
      <FL label={t("livestock.quantidadeDeAnimais", "Quantidade de animais")} required>
        <Input type="number" inputMode="numeric" min={1} step={1} max={grupo?.quantidade_cabecas} value={quantidade} onChange={mudar(setQuantidade)} className={LL_CTL} aria-label={t("livestock.quantidadeDeAnimais", "Quantidade de animais")} />
      </FL>

      {modo === POR ? (
        <>
          <FL label={t("livestock.sigla", "Sigla")}>
            <Input value={sigla} onChange={mudar(setSigla)} className={LL_CTL} aria-label={t("livestock.sigla", "Sigla")} maxLength={32} />
          </FL>
          <FL label={t("common.nome", "Nome")}>
            <Input value={nome} onChange={mudar(setNome)} className={LL_CTL} aria-label={t("common.nome", "Nome")} maxLength={255} />
          </FL>
          <FL label={t("livestock.cor", "Cor")}>
            <B1Select value={cor} onChange={mudar(setCor)} className={LL_CTL} aria-label={t("livestock.cor", "Cor")}>
              <option value="">{t("livestock.semCor", "Sem cor")}</option>
              {CORES_DISPONIVEIS.map((c) => (
                <option key={c.cor} value={c.cor}>{c.nome}</option>
              ))}
            </B1Select>
          </FL>
        </>
      ) : null}

      <FL label={t("livestock.data", "Data")} required>
        <B1DatePicker value={data} max={hoje} onChange={(v) => { setErro(null); setData(v); }} className={LL_CTL} aria-label={t("livestock.data", "Data")} />
      </FL>
      </Cartao>

      <Cartao>
      <FL label={t("common.observacoes", "Observações")}>
        <Textarea value={observacoes} onChange={mudar(setObservacoes)} className={LL_CTL} rows={2} aria-label={t("common.observacoes", "Observações")} />
      </FL>

      {erro ? <p role="alert" className="mk-ll__texto text-[color:var(--ds-erro)]">{erro}</p> : null}
      </Cartao>

      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={enviando} textoAcao={t("livestock.registrar", "Registrar")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={enviando} />
    </LancLoteForm>
  );
}
