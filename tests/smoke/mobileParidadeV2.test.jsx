/**
 * UX-MOBILE-V2 paridade 2 (D-PROD-88): campos de lançamento e seletores no
 * padrão Base1. JSDOM não aplica media query: prova estrutura e comportamento.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import React from 'react';

beforeEach(() => cleanup());

describe('PAR — campo de lançamento (LancField)', () => {
  it('PAR1 — rótulo dentro do campo, sobe quando há valor e aponta para o controle', async () => {
    const { default: LancField } = await import('@/components/cadastro/base1/LancField');
    const Caso = () => {
      const [v, setV] = React.useState('');
      return (
        <LancField label="Quantidade" required>
          <input value={v} onChange={(e) => setV(e.target.value)} />
        </LancField>
      );
    };
    render(<Caso />);
    const campo = screen.getByLabelText(/quantidade/i);
    const caixa = campo.closest('.mg-field');
    expect(caixa).not.toHaveClass('mg-has-value');
    await act(async () => fireEvent.change(campo, { target: { value: '12' } }));
    expect(caixa).toHaveClass('mg-has-value');
  });

  it('PAR1b — Select que já monta com valor (ou remonta, ex.: Qualidade do bebedouro ao trocar o Tipo) fica com o rótulo em cima (D-PROD-220)', async () => {
    const { default: LancField } = await import('@/components/cadastro/base1/LancField');
    const { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } = await import('@/components/ui/select');
    const Campo = ({ valor, rotulo }) => (
      <LancField label={rotulo}>
        <Select value={valor} onValueChange={() => {}}>
          <SelectTrigger aria-label={rotulo}>
            <SelectValue placeholder="Selecione" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Boa">Boa</SelectItem>
            <SelectItem value="Ruim">Ruim</SelectItem>
          </SelectContent>
        </Select>
      </LancField>
    );
    const Caso = () => {
      const [mostra, setMostra] = React.useState(true);
      return (
        <>
          <button type="button" onClick={() => setMostra((m) => !m)}>alternar</button>
          {mostra ? <Campo valor="Boa" rotulo="Qualidade" /> : null}
          <Campo valor="" rotulo="Status" />
        </>
      );
    };
    render(<Caso />);
    const caixa = (nome) => screen.getByRole('combobox', { name: nome }).closest('.mg-field');
    expect(caixa('Qualidade')).toHaveClass('mg-has-value');
    expect(caixa('Status')).not.toHaveClass('mg-has-value');
    // Some e volta (o campo remonta com o valor): continua com o rótulo em cima.
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'alternar' })));
    expect(screen.queryByRole('combobox', { name: 'Qualidade' })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'alternar' })));
    expect(caixa('Qualidade')).toHaveClass('mg-has-value');
    expect(caixa('Status')).not.toHaveClass('mg-has-value');
  });

  it('PAR2 — nenhum formulário de lançamento mantém o FL antigo (rótulo em cima, borda slate)', () => {
    const arquivos = execSync("grep -rln '^const FL\\b' src", { encoding: 'utf8' }).split('\n').filter(Boolean);
    for (const arq of arquivos) {
      if (arq.endsWith('FormularioLote.jsx')) continue; // FL legado sem uso no arquivo
      expect(readFileSync(arq, 'utf8'), arq).toMatch(/const FL = LancField;/);
    }
  });
});

describe('PAR — seletores', () => {
  it('PAR3 — nenhum <select> nativo solto nos formulários', () => {
    const achados = execSync("grep -rln '<select' src/components src/pages || true", { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      .filter((f) => !f.endsWith('base1/B1Select.jsx'));
    expect(achados).toEqual([]);
  });

  it('PAR4 — B1Select no desktop abre o painel de seleção abaixo do campo, com a mesma API (D-PROD-106)', async () => {
    const { default: B1Select } = await import('@/components/cadastro/base1/B1Select');
    const onChange = vi.fn();
    render(
      <B1Select aria-label="Tipo" value="" onChange={onChange}>
        <option value="">SELECIONE</option>
        <option value="a">A</option>
      </B1Select>,
    );
    const campo = screen.getByRole('combobox', { name: 'Tipo' });
    await act(async () => fireEvent.click(campo));
    // "SELECIONE" não vira opção; "A" sim.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['A']);
    await act(async () => fireEvent.click(screen.getByRole('option', { name: /^A$/i })));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ target: { value: 'a' } }));
  });

  it('PAR5 — select genérico e autocomplete têm o caminho de folha no celular', () => {
    expect(readFileSync('src/components/ui/select.jsx', 'utf8')).toMatch(/mk-select /);
    expect(readFileSync('src/styles/maike-mobile-shell.css', 'utf8')).toMatch(/\[data-radix-popper-content-wrapper\]:has\(> \.mk-select\)/);
    // D-PROD-593: o autocomplete abre pela peça única de escolha, que tem a folha (lista com pesquisa) do celular.
    expect(readFileSync('src/components/financeiro/AutocompleteGenerico.jsx', 'utf8')).toMatch(/<B1Escolha\b/);
    expect(readFileSync('src/components/cadastro/base1/B1Escolha.jsx', 'utf8')).toMatch(/<MobileSheet\b/);
  });
});

describe('PAR — lista', () => {
  it('PAR6 — resumo em palavras: total da lista e, quando houver, a seleção (D-PROD-164)', () => {
    const fonte = readFileSync('src/components/cadastro/base1/CadastroListaChrome.jsx', 'utf8');
    expect(fonte.indexOf('b1-sum__total')).toBeGreaterThan(0);
    expect(fonte.indexOf('b1-sum__sel')).toBeGreaterThan(fonte.indexOf('b1-sum__total'));
  });
});
