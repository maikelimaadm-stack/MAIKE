import React, { useState } from "react";
import { toast } from "sonner";
import { Input as InputBase } from "@/components/ui/input";
import B1Select from "@/components/cadastro/base1/B1Select";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import LancField from "@/components/cadastro/base1/LancField";
import { CORES_DISPONIVEIS } from "@/domain/areas/regrasCadastroArea";
import { mensagemErroInformacaoPosicao, salvarInformacaoPosicao, valoresDaPosicao } from "@/services/informacaoPosicaoService";
import { ehGrupoPastoCategoria } from "@/domain/lotes/manejoRebanho";
import { categoriaDoGrupo, categoriaDoGrupoNaTela, nomeDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { t } from "@/lib/i18n";
import { mostrarGravado, mostrarListaGravada } from "@/lib/i18n/gravados";

const FL = LancField;
/** O Input do shadcn não declara as props nativas no JSDoc. */
const Input = /** @type {any} */ (InputBase);

const texto = (v) => (v === null || v === undefined || v === "" ? "—" : String(v));
const dataBr = (iso) => {
  if (!iso || typeof iso !== "string") return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}/${a}` : "—";
};

/**
 * Editar Informação de UMA posição do rebanho (controle por posições) — D-PROD-139.
 *
 * Duas partes visualmente separadas:
 *  - "Informações do grupo (editáveis)": nome e identificação da posição, que é o
 *    que o mapa mostra sobre este grupo nesta área.
 *  - "Origem e cadastro da entrada (somente leitura)": de onde o grupo veio e o
 *    estado que só muda por manejo (Mover, Pesar, Mudar Categoria) ou no Cadastro
 *    de Lotes.
 * Não escreve no Cadastro de Lotes, não cria movimentação e não mexe em saldo.
 *
 * @param {{ posicao: any, empresaSelecionadaId: string, onSalvo: (posicao: any) => void, onCancel: () => void, enviar?: (id: string, corpo: object) => Promise<any> }} props
 */
export default function EditarInformacaoPosicaoForm({ posicao, empresaSelecionadaId, onSalvo, onCancel, enviar }) {
  const [valores, setValores] = useState(() => valoresDaPosicao(posicao));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const mudar = (campo) => (e) => {
    setErro(null);
    setValores((v) => ({ ...v, [campo]: e.target.value }));
  };
  // Grupo do modelo novo (pasto + categoria): o identificador muda só pelo manejo
  // "Identificador" e não há "entrada" (nº do lote) — esses campos não aparecem.
  const modeloNovo = ehGrupoPastoCategoria(posicao);
  const corAtualForaDaLista = valores.identificador_cor && !CORES_DISPONIVEIS.some((c) => c.cor === valores.identificador_cor);

  const handleSalvar = async () => {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await salvarInformacaoPosicao({ posicao, valores, empresaId: empresaSelecionadaId, ...(enviar ? { enviar } : {}) });
      if (!r.alterados?.length) toast.info(t("livestock.nadaMudouNadaFoiGravado", "Nada mudou. Nada foi gravado."));
      else toast.success(t("livestock.informacoesDoGrupoSalvas", "Informações do grupo salvas."));
      onSalvo(r.posicao ?? posicao);
    } catch (e) {
      const mensagem = e?.mensagemTela || mensagemErroInformacaoPosicao(e);
      setErro(mensagem);
      toast.error(mensagem);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <LancLoteForm onSubmit={(e) => { e.preventDefault(); handleSalvar(); }}>
      {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos com título. */}
      <Cartao titulo={t("livestock.informacoesDoGrupo", "Informações do grupo")}>
      <Nota data-testid="info-posicao-alvo">
        {t("livestock.grupo", "Grupo:")} <strong>{nomeDoGrupo(posicao)}</strong> {t("livestock.area", "· Área:")} <strong>{texto(posicao.area_atual_nome)}</strong> · {posicao.quantidade_cabecas ?? 0} cab
      </Nota>

      <fieldset className="mk-ll__grade" aria-label={t("livestock.informacoesDoGrupoEditaveis", "Informações do grupo (editáveis)")}>
        <FL label={t("livestock.nomeDoGrupo", "Nome do grupo")} required>
          <Input value={valores.nome} onChange={mudar("nome")} className={LL_CTL} aria-label={t("livestock.nomeDoGrupo", "Nome do grupo")} />
        </FL>
        {!modeloNovo && <>
        <FL label={t("livestock.identificadorNome", "Identificador (nome)")}>
          <Input value={valores.identificador_nome} onChange={mudar("identificador_nome")} className={LL_CTL} aria-label={t("livestock.identificadorNome", "Identificador (nome)")} />
        </FL>
        <FL label={t("livestock.identificadorSigla", "Identificador (sigla)")}>
          <Input value={valores.identificador_sigla} onChange={mudar("identificador_sigla")} className={LL_CTL} aria-label={t("livestock.identificadorSigla", "Identificador (sigla)")} />
        </FL>
        <FL label={t("livestock.identificadorCor", "Identificador (cor)")}>
          <B1Select value={valores.identificador_cor} onChange={mudar("identificador_cor")} className={LL_CTL} aria-label={t("livestock.identificadorCor", "Identificador (cor)")}>
            <option value="">{t("livestock.semCor", "Sem cor")}</option>
            {corAtualForaDaLista && <option value={valores.identificador_cor}>{valores.identificador_cor}</option>}
            {CORES_DISPONIVEIS.map((c) => <option key={c.cor} value={c.cor}>{c.nome}</option>)}
          </B1Select>
        </FL>
        </>}
      </fieldset>
      </Cartao>

      <Cartao titulo={modeloNovo ? t("livestock.dadosDoGrupoSomenteLeitura", "Dados do grupo (somente leitura)") : t("livestock.origemECadastroDaEntradaSomenteLeitura", "Origem e cadastro da entrada (somente leitura)")}>
      <fieldset className="mk-ll__grade" aria-label={modeloNovo ? t("livestock.dadosDoGrupoSomenteLeitura", "Dados do grupo (somente leitura)") : t("livestock.origemECadastroDaEntradaSomenteLeitura", "Origem e cadastro da entrada (somente leitura)")} data-testid="info-posicao-somente-leitura">
        <dl className="mk-lt__dados">
          {!modeloNovo && <><dt>{t("livestock.nDoLote", "Nº do lote")}</dt><dd>{texto(posicao.numero_lote)}</dd></>}
          <dt>{t("common.categoria", "Categoria")}</dt><dd>{texto(categoriaDoGrupoNaTela(posicao))}</dd>
          <dt>{t("livestock.sexo", "Sexo")}</dt><dd>{texto(mostrarGravado(posicao.sexo))}</dd>
          {posicao.categoria_manejo_nome && categoriaDoGrupo(posicao) !== String(posicao.categoria_manejo_nome).trim() && <><dt>{t("livestock.categoriaDeManejo", "Categoria de manejo")}</dt><dd>{texto(posicao.categoria_manejo_nome)}</dd></>}
          <dt>{t("livestock.cabecas", "Cabeças")}</dt><dd>{texto(posicao.quantidade_cabecas)}</dd>
          <dt>{t("livestock.pesoMedioKg", "Peso médio (kg)")}</dt><dd>{texto(posicao.peso_medio_kg)}</dd>
          <dt>{t("livestock.sistemaProdutivo", "Sistema produtivo")}</dt><dd>{texto(mostrarListaGravada(posicao.sistema_produtivo))}</dd>
          <dt>{t("livestock.dataDeEntrada", "Data de entrada")}</dt><dd>{dataBr(posicao.data_entrada)}</dd>
        </dl>
      </fieldset>
      <Nota alerta>
        {modeloNovo
          ? t("livestock.mudaSoONomeDesteGrupoNesta", "Muda só o nome deste grupo nesta área. O identificador muda pelo manejo Identificador. Quantidade, área, peso e categoria mudam por Mover, Pesar ou Mudar Categoria.")
          : t("livestock.mudaSoEsteGrupoNestaAreaNao", "Muda só este grupo nesta área. Não altera o Cadastro de Lotes, o saldo nem o histórico. Quantidade, área, peso e categoria mudam por Mover, Pesar ou Mudar Categoria. Se o nome for trocado depois no Cadastro de Lotes, ele volta a valer para os grupos desta entrada.")}
      </Nota>
      {erro && <p role="alert" className="mk-ll__texto text-[color:var(--ds-erro)]">{erro}</p>}
      </Cartao>

      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={enviando} textoAcao={t("common.salvar", "Salvar")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={enviando} />
    </LancLoteForm>
  );
}
