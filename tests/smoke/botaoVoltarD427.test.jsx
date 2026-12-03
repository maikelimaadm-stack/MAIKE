/**
 * D-PROD-427 — o voltar do Android anda um passo para trás.
 *
 *  BV1 nada aberto e nenhum passo da tela: o app vai para o fundo;
 *  BV2 o passo da tela mais recente primeiro; quem devolve `false` passa a vez;
 *  BV3 camada sem voltar próprio (janela do sistema): recebe Esc — e o passo da tela não roda;
 *  BV4 camada com voltar próprio (`useVoltar` com `camada`): a ação dela, sem Esc;
 *  BV5 a camada de cima é a última aberta; as escondidas (aria-hidden, fechando) não contam;
 *  BV6 camada que não reage ao Esc: o botão Voltar/Fechar dela é tocado;
 *  BV7 a folha do celular (MobileSheet) fecha pelo voltar, a de cima primeiro;
 *  BV8 no app, o botão do Android é ligado uma vez e, no fim, minimiza.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { voltarUmPasso, useVoltar, camadaDoTopo, ligarBotaoVoltar, ESPERA_REACAO_MS } from '@/lib/app/botaoVoltar';
import MobileSheet from '@/components/common/MobileSheet';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

/** @param {{ acao: () => any, ativo?: boolean }} p */
function PassoDaTela({ acao, ativo = true }) {
  useVoltar(acao, { ativo });
  return null;
}

/** @param {{ acao: () => void }} p */
function JanelaComVoltar({ acao }) {
  const ref = React.useRef(null);
  useVoltar(acao, { camada: ref });
  return (
    <div ref={ref} role="dialog" aria-label="janela">
      <span>conteúdo</span>
    </div>
  );
}

describe('D-PROD-427 — botão voltar do Android', () => {
  it('BV1 nada aberto: o app vai para o fundo', () => {
    const sair = vi.fn();
    expect(voltarUmPasso({ sair })).toBe('sair');
    expect(sair).toHaveBeenCalledTimes(1);
  });

  it('BV2 o passo da tela mais recente primeiro; false passa a vez', () => {
    const sair = vi.fn();
    const layout = vi.fn(() => true);
    const modo = vi.fn(() => false);
    render(
      <>
        <PassoDaTela acao={layout} />
        <PassoDaTela acao={modo} />
      </>
    );
    expect(voltarUmPasso({ sair })).toBe('tela');
    expect(modo).toHaveBeenCalledTimes(1);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(sair).not.toHaveBeenCalled();
  });

  it('BV3 janela do sistema por cima: recebe Esc e o passo da tela não roda', () => {
    const passo = vi.fn(() => true);
    render(<PassoDaTela acao={passo} />);
    const janela = document.createElement('div');
    janela.setAttribute('role', 'dialog');
    janela.setAttribute('data-state', 'open');
    document.body.appendChild(janela);
    const teclas = [];
    document.addEventListener('keydown', (e) => teclas.push(e.key), { once: true });
    expect(voltarUmPasso({ sair: vi.fn() })).toBe('camada');
    expect(teclas).toEqual(['Escape']);
    expect(passo).not.toHaveBeenCalled();
  });

  it('BV4 camada com voltar próprio: a ação dela, sem Esc', () => {
    const acao = vi.fn();
    render(<JanelaComVoltar acao={acao} />);
    const teclas = [];
    const ouvir = (e) => teclas.push(e.key);
    document.addEventListener('keydown', ouvir);
    voltarUmPasso({ sair: vi.fn() });
    document.removeEventListener('keydown', ouvir);
    expect(acao).toHaveBeenCalledTimes(1);
    expect(teclas).toEqual([]);
  });

  it('BV5 a camada de cima é a última aberta; escondidas e fechando não contam', () => {
    const baixo = document.createElement('div');
    baixo.setAttribute('role', 'dialog');
    const cima = document.createElement('div');
    cima.setAttribute('role', 'dialog');
    document.body.append(baixo, cima);
    expect(camadaDoTopo()).toBe(cima);
    cima.setAttribute('data-state', 'closed');
    expect(camadaDoTopo()).toBe(baixo);
    baixo.setAttribute('aria-hidden', 'true');
    expect(camadaDoTopo()).toBeNull();
    // lista fixa no meio da tela não é camada
    const lista = document.createElement('div');
    lista.setAttribute('role', 'listbox');
    document.body.appendChild(lista);
    expect(camadaDoTopo()).toBeNull();
  });

  it('BV6 camada que não reage ao Esc: o botão Fechar dela é tocado', async () => {
    vi.useFakeTimers();
    const janela = document.createElement('div');
    janela.setAttribute('role', 'dialog');
    const fechar = document.createElement('button');
    fechar.setAttribute('aria-label', 'Fechar');
    const tocou = vi.fn(() => janela.remove());
    fechar.addEventListener('click', tocou);
    janela.appendChild(fechar);
    document.body.appendChild(janela);
    voltarUmPasso({ sair: vi.fn() });
    expect(tocou).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(ESPERA_REACAO_MS + 10);
    expect(tocou).toHaveBeenCalledTimes(1);

    // reagiu ao Esc (mudou): o botão não é tocado
    const outra = document.createElement('div');
    outra.setAttribute('role', 'dialog');
    const fecharOutra = document.createElement('button');
    fecharOutra.textContent = 'Fechar';
    const tocouOutra = vi.fn();
    fecharOutra.addEventListener('click', tocouOutra);
    outra.appendChild(fecharOutra);
    outra.addEventListener('keydown', () => outra.setAttribute('data-tela', '2'));
    document.body.appendChild(outra);
    voltarUmPasso({ sair: vi.fn() });
    await vi.advanceTimersByTimeAsync(ESPERA_REACAO_MS + 10);
    expect(tocouOutra).not.toHaveBeenCalled();
  });

  it('BV7 a folha do celular fecha pelo voltar, a de cima primeiro', () => {
    const fecharBaixo = vi.fn();
    const fecharCima = vi.fn();
    render(
      <>
        <MobileSheet open onClose={fecharBaixo} label="Baixo" title="Baixo">
          <p>baixo</p>
        </MobileSheet>
        <MobileSheet open onClose={fecharCima} label="Cima" title="Cima">
          <p>cima</p>
        </MobileSheet>
      </>
    );
    act(() => {
      voltarUmPasso({ sair: vi.fn() });
    });
    expect(fecharCima).toHaveBeenCalledTimes(1);
    expect(fecharBaixo).not.toHaveBeenCalled();
  });

  it('BV8 no app: liga o botão uma vez e, no fim da pilha, minimiza', async () => {
    /** @type {any} */
    let ouvinte = null;
    const App = {
      addListener: vi.fn((nome, fn) => {
        if (nome === 'backButton') ouvinte = fn;
        return Promise.resolve({ remove: vi.fn() });
      }),
      minimizeApp: vi.fn(() => Promise.resolve()),
    };
    ligarBotaoVoltar({ App });
    ligarBotaoVoltar({ App });
    expect(App.addListener).toHaveBeenCalledTimes(1);
    ouvinte({ canGoBack: false });
    expect(App.minimizeApp).toHaveBeenCalledTimes(1);
  });
});
