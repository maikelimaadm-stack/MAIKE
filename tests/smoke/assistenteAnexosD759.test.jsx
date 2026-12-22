/**
 * D-PROD-759 — o clipe da conversa do MAK IA: só para quem está no piloto; o arquivo sobe ao escolher, é lido ao mandar,
 * acompanha a conversa e, sem internet, fica no aparelho sem subir sozinho para leitura.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';

const ia = { perguntar: vi.fn(), confirmar: vi.fn() };
const doc = { pode: vi.fn(), enviar: vi.fn(), ler: vi.fn(), remover: vi.fn(), guardar: vi.fn(), guardados: vi.fn(), apagar: vi.fn() };
vi.mock('@/services/assistenteService', () => ({
  perguntarAssistenteAoVivo: (d, o) => ia.perguntar(d, o),
  confirmarLancamento: (v) => ia.confirmar(v),
  cancelarLancamento: () => Promise.resolve({}),
  listarAvisos: () => new Promise(() => {}),
  carregarConversa: () => new Promise(() => {}),
  vozNaturalDaResposta: () => Promise.reject(new Error('sem voz')),
}));
vi.mock('@/services/documentosDoAssistenteService', () => ({
  podeAnexar: () => doc.pode(),
  enviarArquivoDaConversa: (...a) => doc.enviar(...a),
  lerArquivosDaConversa: (...a) => doc.ler(...a),
  removerArquivoDaConversa: (...a) => doc.remover(...a),
  guardarNoAparelho: (...a) => doc.guardar(...a),
  guardadosNoAparelho: (...a) => doc.guardados(...a),
  apagarDoAparelho: (...a) => doc.apagar(...a),
  foiFaltaDeRede: (e) => e?.code === 'PROVIDER_UNAVAILABLE',
}));

import AssistenteFlutuante, { lancamentosValidos } from '@/components/assistente/AssistenteFlutuante';
import { ArquivoRecusado, emBase64, formaDoArquivo, nomeDosArquivos, oQueSao, prepararArquivo } from '@/domain/assistente/anexos';

const JPEG = (nome = 'nota-4512.jpg') => new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], nome, { type: 'image/jpeg' });
const PDF = (nome = 'nota.pdf') => new File(['%PDF-1.7'], nome, { type: 'application/pdf' });
const online = (v) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v });
let n = 0;
beforeEach(() => {
  for (const f of [...Object.values(ia), ...Object.values(doc)]) f.mockReset();
  online(true);
  n = 0;
  doc.pode.mockResolvedValue(true);
  doc.enviar.mockImplementation(async (_e, _a, nome) => ({ id: `d${(n += 1)}`, nome, forma: 'imagem', repetido: false }));
  doc.ler.mockResolvedValue({ tipo: 'nota_fiscal' });
  doc.remover.mockResolvedValue({ removido: true });
  doc.guardados.mockResolvedValue([]);
  ia.perguntar.mockResolvedValue({ resposta: 'Li a nota.', acoes: [] });
});
afterEach(() => { cleanup(); online(true); });

const abrir = async () => {
  const r = render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
  await act(async () => {});
  await act(async () => { fireEvent.click(screen.getByTestId('assistente-botao')); });
  return r;
};
const anexar = async (...arquivos) => {
  await screen.findByTestId('assistente-anexar');
  await act(async () => { fireEvent.change(screen.getByTestId('assistente-anexo-arquivo'), { target: { files: arquivos } }); });
};
const situacoes = () => screen.queryAllByTestId('assistente-anexo').map((e) => e.dataset.situacao);
const escrever = (texto) => fireEvent.change(screen.getByTestId('assistente-campo'), { target: { value: texto } });
const mandar = () => act(async () => { fireEvent.click(screen.getByTestId('assistente-enviar')); });

describe('o clipe', () => {
  it('fora do piloto não aparece', async () => {
    doc.pode.mockResolvedValue(false);
    await abrir();
    await act(async () => {});
    expect(screen.queryByTestId('assistente-anexar')).toBeNull();
  });
  it('sobe ao escolher, lê ao mandar e mostra o arquivo na fala', async () => {
    await abrir();
    await anexar(JPEG());
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    expect(doc.ler).not.toHaveBeenCalled();
    escrever('Lança essa nota');
    await mandar();
    await waitFor(() => expect(ia.perguntar).toHaveBeenCalled());
    expect(doc.ler.mock.calls[0].slice(0, 2)).toEqual(['emp-1', ['d1']]);
    expect(ia.perguntar.mock.calls[0][0]).toMatchObject({ pergunta: 'Lança essa nota', documentos: ['d1'] });
    const fala = screen.getByTestId('assistente-fala-usuario');
    expect(fala.textContent).toContain('nota-4512.jpg');
    expect(fala.textContent).toContain('1 foto');
    expect(situacoes()).toEqual([]);
  });
  it('sem escrever nada, o pedido padrão vai e a fala mostra só o arquivo', async () => {
    await abrir();
    await anexar(JPEG('a.jpg'), JPEG('b.jpg'));
    await waitFor(() => expect(situacoes()).toEqual(['pronto', 'pronto']));
    await mandar();
    await waitFor(() => expect(ia.perguntar).toHaveBeenCalled());
    expect(ia.perguntar.mock.calls[0][0].pergunta).toContain('Mandei este documento');
    expect(screen.getByTestId('assistente-fala-usuario').textContent).toBe('a.jpg e mais 12 fotos');
  });
  it('acompanha a próxima pergunta e para depois de gravar', async () => {
    const vale = 'abcdefghijklmnop.assinatura';
    ia.perguntar.mockResolvedValueOnce({ resposta: 'Confira', acoes: [{ tipo: 'lancamento', titulo: 'Entrada', linhas: [], vale }] });
    ia.confirmar.mockResolvedValue({ lancado: true, registro: { numero: 7 } });
    await abrir();
    await anexar(PDF());
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    await mandar();
    await screen.findByTestId('assistente-lancamento');
    escrever('o frete é 30'); await mandar();
    await waitFor(() => expect(ia.perguntar).toHaveBeenCalledTimes(2));
    expect(ia.perguntar.mock.calls[1][0].documentos).toEqual(['d1']);
    expect(doc.ler).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento-confirmar').disabled).toBe(false));
    await act(async () => { fireEvent.click(screen.getByTestId('assistente-lancamento-confirmar')); });
    await screen.findByTestId('assistente-lancamento-ok');
    escrever('obrigado'); await mandar();
    await waitFor(() => expect(ia.perguntar).toHaveBeenCalledTimes(3));
    expect(ia.perguntar.mock.calls[2][0].documentos).toBeUndefined();
  });
  it('a leitura falhou: diz o motivo, não pergunta e devolve arquivo e texto', async () => {
    doc.ler.mockRejectedValue(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE));
    await abrir();
    await anexar(JPEG());
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    escrever('Lança essa nota'); await mandar();
    await waitFor(() => expect(screen.getAllByTestId('assistente-fala-resposta')).toHaveLength(1));
    expect(ia.perguntar).not.toHaveBeenCalled();
    expect(situacoes()).toEqual(['pronto']);
    expect(screen.getByTestId('assistente-campo').value).toBe('Lança essa nota');
  });
  it('tirar: some da tela e do servidor; o que já estava lá antes fica', async () => {
    doc.enviar.mockResolvedValueOnce({ id: 'novo', repetido: false }).mockResolvedValueOnce({ id: 'antigo', repetido: true });
    await abrir();
    await anexar(JPEG('a.jpg'), JPEG('b.jpg'));
    await waitFor(() => expect(situacoes()).toEqual(['pronto', 'pronto']));
    fireEvent.click(screen.getAllByTestId('assistente-anexo-tirar')[0]);
    fireEvent.click(screen.getAllByTestId('assistente-anexo-tirar')[0]);
    expect(situacoes()).toEqual([]);
    expect(doc.remover.mock.calls).toEqual([['emp-1', 'novo']]);
  });
  it('o mesmo arquivo duas vezes fica um só, e tirar o que sobrou tira do servidor', async () => {
    doc.enviar.mockImplementation(async (_e, _a, nome) => ({ id: 'd1', nome, forma: 'imagem', repetido: (n += 1) > 1 }));
    await abrir();
    await anexar(JPEG(), JPEG());
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    expect(screen.getByText('Este arquivo já está anexado.')).toBeInTheDocument();
    expect(doc.remover).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('assistente-anexo-tirar')); });
    expect(doc.remover).toHaveBeenCalledWith('emp-1', 'd1');
  });
  it('tirar o primeiro enquanto o segundo igual ainda sobe não apaga o papel dos dois', async () => {
    let soltar;
    doc.enviar.mockImplementationOnce(async (_e, _a, nome) => ({ id: 'd1', nome, forma: 'imagem', repetido: false }));
    doc.enviar.mockImplementationOnce((_e, _a, nome) => new Promise((r) => { soltar = () => r({ id: 'd1', nome, forma: 'imagem', repetido: true }); }));
    await abrir();
    await anexar(JPEG(), JPEG());
    await waitFor(() => expect(situacoes()).toEqual(['pronto', 'enviando']));
    await act(async () => { fireEvent.click(screen.getAllByTestId('assistente-anexo-tirar')[0]); });
    await act(async () => { soltar(); });
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    expect(doc.remover).not.toHaveBeenCalled();
  });
  it('arquivo que não serve segura o envio com o motivo; passa de oito, avisa', async () => {
    await abrir();
    await anexar(new File(['x'], 'programa.exe', { type: 'application/x-msdownload' }));
    await waitFor(() => expect(situacoes()).toEqual(['erro']));
    expect(screen.getByTestId('assistente-anexo').textContent).toContain('Mande foto, PDF ou planilha');
    expect(screen.getByTestId('assistente-enviar').disabled).toBe(true);
    await anexar(...Array.from({ length: 9 }, (_, i) => PDF(`p${i}.pdf`)));
    expect(situacoes()).toHaveLength(8);
    expect(screen.getByTestId('assistente-anexos-aviso').textContent).toContain('8');
  });
});

describe('sem internet', () => {
  it('guarda no aparelho, não manda, e sobe quando a internet volta; ler espera a pessoa', async () => {
    doc.guardar.mockResolvedValue(41);
    await abrir();
    await screen.findByTestId('assistente-anexar');
    online(false);
    await anexar(JPEG());
    await waitFor(() => expect(situacoes()).toEqual(['guardado']));
    expect(doc.enviar).not.toHaveBeenCalled();
    expect(screen.getByTestId('assistente-enviar').disabled).toBe(true);
    online(true);
    doc.guardados.mockResolvedValue([{ guardado: 41, nome: 'nota-4512.jpg', forma: 'imagem', arquivo: JPEG() }]);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    expect(doc.ler).not.toHaveBeenCalled();
    expect(doc.apagar).not.toHaveBeenCalled();
    await mandar();
    await waitFor(() => expect(doc.apagar).toHaveBeenCalledWith(41));
  });
  it('o que ficou guardado reaparece ao abrir de novo', async () => {
    doc.guardados.mockResolvedValue([{ guardado: 9, nome: 'ontem.jpg', forma: 'imagem', arquivo: JPEG('ontem.jpg') }]);
    await abrir();
    await waitFor(() => expect(situacoes()).toEqual(['pronto']));
    expect(screen.getByTestId('assistente-anexo').textContent).toContain('ontem.jpg');
  });
});

describe('o arquivo antes de sair', () => {
  it('forma, nome e quantidade', () => {
    expect([formaDoArquivo(JPEG()), formaDoArquivo(PDF()), formaDoArquivo({ name: 'x.XLSX' }), formaDoArquivo({ name: 'IMG.HEIC', type: '' }), formaDoArquivo({ name: 'a.zip' })]).toEqual(['imagem', 'pdf', 'planilha', 'imagem', null]);
    expect([nomeDosArquivos([{ nome: 'a' }]), oQueSao([{ forma: 'pdf' }]), oQueSao([{ forma: 'pdf' }, { forma: 'imagem' }])]).toEqual(['a', 'PDF', '2 arquivos']);
  });
  it('HEIC que o aparelho não converte, vazio e grande são recusados com o motivo', async () => {
    await expect(prepararArquivo(new File(['x'], 'IMG.HEIC', { type: 'image/heic' }))).rejects.toBeInstanceOf(ArquivoRecusado);
    await expect(prepararArquivo(new File([], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow(/vazio/);
    await expect(prepararArquivo(new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow(/3 MB/);
    expect(await emBase64(/** @type {any} */ ({ arrayBuffer: async () => new Uint8Array(70000).fill(65).buffer }))).toBe(btoa('A'.repeat(70000)));
  });
  it('nenhum cartão fica escondido', () => expect(lancamentosValidos(Array.from({ length: 12 }, (_, i) => ({ tipo: 'lancamento', vale: `vale-comprido-${i}` })))).toHaveLength(12));
});
