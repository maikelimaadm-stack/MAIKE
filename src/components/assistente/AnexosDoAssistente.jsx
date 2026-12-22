/**
 * D-PROD-759 — foto, PDF e planilha na conversa do MAK IA: o clipe ao lado do campo, a bandeja do que vai junto com a
 * mensagem e o arquivo dentro da fala da pessoa.
 */
import React, { useRef, useState } from 'react';
import { CircleAlert, FileSpreadsheet, FileText, Image as ImageIcon, Loader2, Paperclip, X } from 'lucide-react';

import B1Escolha from '@/components/cadastro/base1/B1Escolha';
import { useCelular } from '@/components/common/MobileSheet';
import { ACEITOS, nomeDosArquivos, oQueSao } from '@/domain/assistente/anexos';
import { ACOES_DO_MODELO } from '@/lib/base1/modeloMobile';
import { filtroDoSeletorDeArquivo } from '@/lib/nativo/seletorDeArquivoIos';
import { t } from '@/lib/i18n';

const ICONE = { imagem: ImageIcon, pdf: FileText, planilha: FileSpreadsheet };

/** @param {{ forma: import('@/domain/assistente/anexos').FormaDoArquivo }} p */
function Quadrado({ forma }) {
  const Icone = ICONE[forma];
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ds-superficie-2)] text-[color:var(--ds-texto-2)]" aria-hidden>
      <Icone size={18} />
    </span>
  );
}

/**
 * O clipe. No celular pergunta de onde vem (câmera ou arquivo); no computador abre direto o seletor.
 * @param {{ aoEscolher: (arquivos: FileList|null) => void, desativado?: boolean }} p
 */
export function BotaoDeAnexar({ aoEscolher, desativado = false }) {
  const celular = useCelular();
  const [aberto, setAberto] = useState(false);
  const botaoRef = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const cameraRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const arquivoRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const escolhido = (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    aoEscolher(e.target.files);
    // O mesmo arquivo pode ser escolhido de novo.
    e.target.value = '';
  };
  const rotulo = t('settings.anexarFotoPdfOuPlanilha', 'Anexar foto, PDF ou planilha');
  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        data-testid="assistente-anexar"
        aria-label={rotulo}
        title={rotulo}
        disabled={desativado}
        {...(celular ? { 'aria-haspopup': 'menu', 'aria-expanded': aberto } : {})}
        onClick={() => (celular ? setAberto(true) : arquivoRef.current?.click())}
        className="ds-botao ds-botao--icone ds-botao--secundario flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-[color:var(--ds-texto)] disabled:opacity-50">
        <Paperclip size={18} aria-hidden />
      </button>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden aria-label={t('common.tirarFotoComACamera', 'Tirar foto com a câmera')} onChange={escolhido} data-testid="assistente-anexo-camera" />
      <input ref={arquivoRef} type="file" accept={filtroDoSeletorDeArquivo(ACEITOS)} multiple hidden aria-label={rotulo} onChange={escolhido} data-testid="assistente-anexo-arquivo" />
      <B1Escolha
        aberto={aberto}
        onFechar={() => setAberto(false)}
        ancora={() => botaoRef.current}
        titulo={rotulo}
        valor={null}
        opcoes={[
          { id: 'camera', rotulo: ACOES_DO_MODELO.tirarFoto },
          { id: 'arquivo', rotulo: t('settings.anexoEscolherArquivo', 'Escolher foto ou arquivo') },
        ]}
        onEscolher={(id) => (id === 'camera' ? cameraRef : arquivoRef).current?.click()}
        semPesquisa
        testId="assistente-anexar-origem"
      />
    </>
  );
}

const situacaoNaTela = (/** @type {import('@/hooks/useAnexosDoAssistente').Anexo} */ a) => {
  if (a.situacao === 'erro') return a.mensagem ?? '';
  if (a.situacao === 'enviando') return t('settings.anexoEnviando', 'Enviando…');
  return a.situacao === 'guardado' ? t('settings.anexoGuardado', 'Guardado neste aparelho') : t('settings.anexoPronto', 'Pronto para mandar');
};

/**
 * O que vai junto com a próxima mensagem.
 * @param {{ itens: import('@/hooks/useAnexosDoAssistente').Anexo[], aviso: string, esperando: boolean, aoRemover: (chave: string) => void }} p
 */
export function BandejaDeAnexos({ itens, aviso, esperando, aoRemover }) {
  if (!itens.length && !aviso) return null;
  return (
    <div className="border-t border-[color:var(--ds-linha)] px-3 py-3" data-testid="assistente-anexos">
      <ul className={`space-y-2${itens.length > 2 ? ' max-h-40 overflow-y-auto' : ''}`} aria-label={t('common.anexos', 'Anexos')}>
        {itens.map((a) => (
          <li key={a.chave} data-situacao={a.situacao} data-testid="assistente-anexo" className="flex items-center gap-2.5 rounded-xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] p-1.5">
            <Quadrado forma={a.forma} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-[color:var(--ds-texto)]">{a.nome}</span>
              <span role="status" className="flex items-center gap-1 text-xs text-[color:var(--ds-texto-2)]" style={a.situacao === 'erro' ? { color: 'var(--ds-erro)' } : undefined}>
                {a.situacao === 'enviando' ? <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden /> : a.situacao === 'erro' ? <CircleAlert size={12} className="shrink-0" aria-hidden /> : null}
                {situacaoNaTela(a)}
              </span>
            </span>
            <button type="button" aria-label={t('settings.anexoTirar', 'Tirar {{nome}}', { nome: a.nome })} data-testid="assistente-anexo-tirar" onClick={() => aoRemover(a.chave)} className="ds-botao ds-botao--icone ds-botao--secundario flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[color:var(--ds-texto-2)]">
              <X size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {aviso || esperando ? (
        <p role="status" className="pt-2 text-xs text-[color:var(--ds-texto-2)]" data-testid="assistente-anexos-aviso">
          {aviso || t('settings.anexoSemInternet', 'Sem internet: o arquivo fica guardado aqui. Quando ela voltar, mande a mensagem.')}
        </p>
      ) : null}
    </div>
  );
}

/** O arquivo dentro da fala da pessoa. @param {{ arquivos: Array<{ nome: string, forma: import('@/domain/assistente/anexos').FormaDoArquivo }> }} p */
export function ArquivosDaFala({ arquivos }) {
  return (
    <span className="flex min-w-[180px] items-center gap-2.5 rounded-xl bg-[color:var(--ds-superficie)] p-1.5 pr-3 text-[color:var(--ds-texto)]" data-testid="assistente-fala-arquivos">
      <Quadrado forma={arquivos[0].forma} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{nomeDosArquivos(arquivos)}</span>
        <span className="block text-xs text-[color:var(--ds-texto-2)]">{oQueSao(arquivos)}</span>
      </span>
    </span>
  );
}
