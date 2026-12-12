/**
 * D-PROD-567 (auditoria 07, itens 1, 6 e 14; auditoria 01, item 7) — textos que a revisão lê:
 *  - Excluir conta, Privacidade e Termos dizem o que o servidor faz: a conta é anonimizada na hora; só o DONO exclui a
 *    organização, que fica inativa na hora; os dados dela são apagados a pedido do dono pelo suporte, em até 30 dias;
 *  - o rótulo do botão é o real ("Excluir conta"), também nas notas de revisão;
 *  - a Privacidade descreve os dados técnicos do mapa e o aviso de tarefa nova do Android (sem mexer no manifesto);
 *  - o fluxo de autenticação não tem mais texto em inglês.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false, sessionState: 'nao_autenticada' }) }));
import RotaLegal from '@/pages/legais/RotaLegal';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';

const texto = (caminho) => {
  const { container, unmount } = render(
    <MemoryRouter initialEntries={[caminho]}>
      <RotaLegal pathname={caminho} />
    </MemoryRouter>,
  );
  const t = container.textContent.replace(/\s+/g, ' ');
  unmount();
  return t;
};

describe('páginas legais alinhadas ao servidor', () => {
  it('Excluir conta: dono exclui a organização, inativa na hora, apagada em até 30 dias pelo suporte; rótulo real', () => {
    const t = texto('/excluir-conta');
    expect(t).toMatch(/só pode ser feito pelo dono da organização/);
    expect(t).toMatch(/fica inativa na hora e ninguém mais entra/);
    expect(t).toMatch(/o dono da organização pede pelo canal de suporte/);
    expect(t).toMatch(/apagados em até 30 dias/);
    expect(t).toMatch(/"Minha conta" > "Excluir conta"/);
    expect(t).not.toMatch(/Excluir minha conta/);
    expect(t).not.toMatch(/administrador da organização/);
    expect(t).not.toMatch(/todos os dados dela/);
  });

  it('Privacidade: exclusão, retenção de 30 dias, mapa e aviso de tarefa nova', () => {
    const t = texto('/privacidade');
    expect(t).toMatch(/Excluir a organização inteira só pode ser feito pelo dono da organização/);
    expect(t).toMatch(/apagados em até 30 dias/);
    expect(t).toMatch(/Na hora, nome, login e senha/);
    expect(t).toMatch(
      /O MAK Gestão não tem ferramenta própria de análise de uso nem de publicidade\. O mapa do app pode enviar ao fornecedor do mapa dados técnicos de falhas, de desempenho e um identificador técnico do aparelho, conforme a política dele\./,
    );
    expect(t).not.toMatch(/relatório de falhas/);
    expect(t).toMatch(/"Nova tarefa para você"/);
    expect(t).toMatch(/consulta o servidor do MAK Gestão/);
    expect(t).not.toMatch(/administrador da organização/);
    expect(t).not.toMatch(/todos os dados dela/);
  });

  it('Termos: dono, inativa na hora, 30 dias', () => {
    const t = texto('/termos');
    expect(t).toMatch(/só pode ser feito pelo dono da organização: ela fica inativa na hora/);
    expect(t).toMatch(/apagados em até 30 dias/);
    expect(t).not.toMatch(/todos os dados dela/);
  });

  it('notas de revisão: caminho e rótulo reais, sem mexer no manifesto de privacidade', () => {
    const notas = readFileSync('docs/app-review-notes-ios.md', 'utf8');
    expect(notas).toMatch(/"Minha conta" > "Excluir conta"/);
    expect(notas).not.toMatch(/Excluir minha conta/);
    expect(notas).toMatch(/within 30 days/);
    const manifesto = readFileSync('ios/App/App/PrivacyInfo.xcprivacy', 'utf8');
    expect(manifesto).toMatch(/NSPrivacyCollectedDataTypeCrashData/);
  });
});

describe('sem inglês no fluxo de autenticação', () => {
  it('AuthContext e a tela de conta sem acesso falam português', () => {
    const fonte = readFileSync('src/lib/AuthContext.jsx', 'utf8');
    expect(fonte).not.toMatch(/'Authentication required'|'User not registered for this app'|'Failed to load app'/);
    const { container } = render(<UserNotRegisteredError />);
    expect(container.textContent).toMatch(/Acesso restrito/);
    expect(container.textContent).not.toMatch(/Access Restricted|You are not registered|administrator/);
  });
});
