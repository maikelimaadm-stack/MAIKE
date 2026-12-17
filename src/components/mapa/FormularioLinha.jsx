import "@/styles/mapa-cadastro-formularios.css";
import { versaoVista } from "@/lib/offline/versaoVista";
import React, { useEffect, useState } from "react";
import { criarLinha, atualizarLinha } from "@/services/mapaService";
import { useMutation } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/cadastro/base1/SelectDoMotor";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { Check, X } from "lucide-react";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { comprimentoMetros, toPersistedCoords, parseVertices } from "@/lib/geografia";
import LancField from "@/components/cadastro/base1/LancField";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import B1LinhaEscolha from "@/components/cadastro/base1/B1LinhaEscolha";
import { useCelular } from "@/components/common/MobileSheet";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

const TIPOS_LINHA = ["Estrada", "Cerca", "Cerca Elétrica", "Rio", "Córrego", "Outro"];
const CORES_DISPONIVEIS = ["#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899", "#06b6d4", "#84cc16", "#f97316", "#6366f1"];
/** Nome de cada cor, para o leitor de tela e a dica (D-PROD-555). */
const NOME_DA_COR = ["Âmbar", "Vermelho", "Verde", "Azul", "Roxo", "Rosa", "Ciano", "Verde-limão", "Laranja", "Anil"];

export const FORMULARIO_LINHA_ID = "formulario-linha-b1";

/**
 * Detalhes da linha. `layout="registro"` (D-PROD-174): o registro do Cadastro de Linhas — sem cabeçalho e
 * sem botões próprios (quem salva é a barra do motor, pelo form `formId`), campos travados em `readOnly`.
 */
export default function FormularioLinha({
  coordenadas,
  onSave = (gravada) => void gravada,
  onCancel = () => {},
  item = null,
  layout = "painel",
  formId = FORMULARIO_LINHA_ID,
  readOnly = false,
  onSalvandoChange = null,
}) {
  const registro = layout === "registro";
  const celular = useCelular();
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const [coordenadasGPS] = useState(coordenadas);
  const [invalidFields, setInvalidFields] = useState([]);
  const [formData, setFormData] = useState({
    nome: item?.nome || "",
    sigla: item?.sigla || "",
    tipo: item?.tipo || "Estrada",
    cor: item?.coordenadas?.cor || CORES_DISPONIVEIS[0],
    observacoes: item?.observacoes || "",
  });

  const getFieldClassName = (field, baseClass = "") => `${baseClass} ${invalidFields.includes(field) ? 'border-[var(--ds-erro)] bg-[var(--ds-erro-fundo)] focus-visible:ring-red-500' : ''}`.trim();
  const handleChange = (field, value) => { setFormData((prev) => ({ ...prev, [field]: value })); setInvalidFields((prev) => prev.filter((item) => item !== field)); };

  const createLinhaMutation = useMutation({
    mutationFn: async (data) => {
      if (item) {
        // Traçado novo (ou o mesmo): o comprimento sai dele, como na criação;
        // sem isso a coluna "Comprimento" continuava com o valor antigo.
        const vertices = parseVertices(coordenadasGPS || coordenadas || item.coordenadas?.coords);
        return atualizarLinha(item.id, {
          ...data,
          // D-PROD-344: a versão da linha que a pessoa abriu; o servidor só grava se ela ainda está nela.
          ...versaoVista(item),
          ...(vertices.length >= 2 ? { comprimento_metros: comprimentoMetros(vertices) } : {}),
          coordenadas: {
            coords: toPersistedCoords(coordenadasGPS || coordenadas || item.coordenadas?.coords),
            cor: data.cor,
          },
        });
      }

      // D-PROD-558: o número da linha é do servidor (sequência por cliente, na mesma transação da criação),
      // como área e ponto. Antes o aparelho lia as linhas de todas as empresas para calcular um número
      // que o servidor nem usava, e sem internet essa leitura podia travar a criação.
      const coords = parseVertices(coordenadasGPS || coordenadas);
      const metros = coords.length >= 2 ? comprimentoMetros(coords) : 0;

      return criarLinha({
        nome: data.nome,
        sigla: data.sigla,
        tipo: data.tipo,
        observacoes: data.observacoes,
        empresa_id: empresaSelecionadaId,
        ativo: true,
        comprimento_metros: metros,
        coordenadas: {
          coords: toPersistedCoords(coords),
          cor: data.cor,
        },
      });
    },
    onSuccess: (gravada) => { toast.success(item ? 'Linha atualizada!' : 'Linha cadastrada!'); onSave(gravada); },
    // O motivo vem do servidor quando ele diz qual é (outra pessoa alterou a linha, sem permissão…).
    onError: (erro) => { toast.error(getApiErrorMessage(erro, item ? 'Erro ao atualizar linha' : 'Erro ao cadastrar linha')); },
  });

  useEffect(() => {
    onSalvandoChange?.(createLinhaMutation.isPending);
  }, [createLinhaMutation.isPending, onSalvandoChange]);


  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    if (!formData.nome?.trim()) { setInvalidFields(['nome']); toast.error('Preencha o nome da linha.'); return; }
    createLinhaMutation.mutate({ nome: formData.nome.toUpperCase(), sigla: formData.sigla.toUpperCase(), tipo: formData.tipo, cor: formData.cor, observacoes: formData.observacoes?.toUpperCase() });
  };

  return (
    <div className={registro ? "" : "mt-4"}>
      <div className={registro ? "" : "rounded-[var(--ds-r-painel)] bg-[var(--ds-superficie)] text-[var(--ds-texto)] shadow-[var(--ds-s1)]"}>
        {registro ? null : (
        <div className="flex flex-col space-y-1.5 border-b border-[var(--ds-linha)] px-3 py-2">
          <div className="text-base font-semibold text-[var(--ds-texto)]">{item ? 'Editar Linha' : 'Nova Linha'}</div>
        </div>
        )}
        <div className={registro ? "" : "p-1"}>
          <form id={formId} onSubmit={handleSubmit} className="mk-mapa-form mk-mapa-form--linha space-y-3" data-testid="b1-form-linha" data-densidade={registro ? DENSIDADE_BASE1 : undefined}>
          <fieldset disabled={readOnly} className="contents">
      <div className="mk-mapa-form__grid mk-mapa-form__grid--nome grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2"><FL label="Nome da Linha" required error={invalidFields.includes('nome')}><Input value={formData.nome} onChange={(e) => handleChange('nome', e.target.value)} placeholder="Nome da linha" className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" style={{ textTransform: 'uppercase' }} /></FL></div>
        <FL label="Sigla"><Input value={formData.sigla} onChange={(e) => handleChange('sigla', e.target.value)} placeholder="Sigla" className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" maxLength={10} /></FL>
      </div>
      <div className="mk-mapa-form__grid grid grid-cols-1 lg:grid-cols-2 gap-3">
        <FL label="Tipo" required><Select value={formData.tipo} onValueChange={(v) => handleChange('tipo', v)}><SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue /></SelectTrigger><SelectContent>{TIPOS_LINHA.map((tipo) => <SelectItem key={tipo} value={tipo}>{tipo}</SelectItem>)}</SelectContent></Select></FL>
      </div>
      {celular ? (
        // MODELO BASE1 DO CELULAR (D-PROD-593): a cor é a linha de escolha do modelo, nunca botões lado a lado.
        <B1LinhaEscolha
          rotulo="Cor da linha"
          valor={formData.cor}
          opcoes={CORES_DISPONIVEIS.map((cor, i) => ({ id: cor, rotulo: NOME_DA_COR[i] }))}
          onEscolher={(cor) => handleChange('cor', cor)}
          obrigatorio
          semPesquisa
          travado={readOnly}
          testId="linha-cor"
        />
      ) : (
      <div className="space-y-2 rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie-2)] p-3"><span className="text-xs font-semibold text-[var(--ds-texto-2)]">Cor da Linha</span><div className="grid grid-cols-5 gap-2">{CORES_DISPONIVEIS.map((cor, i) => <button key={cor} type="button" onClick={() => handleChange('cor', cor)} aria-label={NOME_DA_COR[i]} title={NOME_DA_COR[i]} aria-pressed={formData.cor === cor} className={`h-8 w-full rounded-[var(--ds-r-pill)] border border-[var(--ds-borda)] ${formData.cor === cor ? 'ring-2 ring-[var(--ds-acento)] ring-offset-2 ring-offset-[var(--ds-superficie-2)]' : ''}`} style={{ backgroundColor: cor }} />)}</div></div>
      )}
      <FL label="Observações"><Textarea value={formData.observacoes} onChange={(e) => handleChange('observacoes', e.target.value)} className="text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" rows={2} /></FL>
      </fieldset>
      {registro ? null : (
      <div className="cadastro-b1 flex flex-col-reverse lg:flex-row justify-end gap-2 pt-2 border-t border-[var(--ds-linha)]">
        <button type="button" className="tb-btn tb-btn-gray" onClick={onCancel}>
          <X className="h-4 w-4" aria-hidden />
          Cancelar
        </button>
        <button type="submit" className="tb-btn tb-btn-green" disabled={createLinhaMutation.isPending}>
          <Check className="h-4 w-4" aria-hidden />
          {item ? 'Salvar alterações' : 'Salvar linha'}
        </button>
      </div>
      )}
          </form>
        </div>
      </div>
    </div>
  );
}