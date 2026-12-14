/**
 * D-PROD-565 (R17) — a biblioteca única de ícones.
 *  B1: um ícone por módulo, sem repetir, e o nome no menu é o do componente da biblioteca.
 *  B2: toda ação padrão e todo status têm desenho da web e símbolo do iPhone.
 *  B3: os mapas derivados mantêm os símbolos que o iPhone já recebia.
 *  B4: telas novas não importam ícone de módulo por conta própria: o menu lateral e a tela de módulos usam a biblioteca.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ICONE_DO_MODULO, ICONE_DA_ACAO, ICONE_DO_STATUS, ICONE_DA_ABA,
  ICONE_WEB_DO_SF, SF_DO_ICONE_WEB, SF_DA_CLASSE, nomeDoIcone, sfDaAcao, sfDaAba,
} from '@/lib/icones/iconesDoSistema';
import { DEFAULT_MENU } from '@/lib/menuConfig';

describe('D-PROD-565 — biblioteca de ícones', () => {
  it('B1: um ícone por módulo, único, e igual ao do menu', () => {
    const webs = Object.values(ICONE_DO_MODULO).map((m) => m.web);
    expect(new Set(webs).size).toBe(webs.length);
    for (const modulo of DEFAULT_MENU) {
      expect(ICONE_DO_MODULO[modulo.id], modulo.id).toBeTruthy();
      expect(nomeDoIcone(ICONE_DO_MODULO[modulo.id].web)).toBe(modulo.icon);
    }
    expect(ICONE_DO_MODULO.manejo.sf).toBeNull();
    expect(ICONE_DO_MODULO['gestao-rural'].sf).toBe('banknote');
  });

  it('B2: ações e status completos', () => {
    for (const grupo of [ICONE_DA_ACAO, ICONE_DO_STATUS, ICONE_DA_ABA]) {
      for (const [id, c] of Object.entries(grupo)) {
        expect(c.web, id).toBeTruthy();
        expect(typeof c.sf, id).toBe('string');
      }
    }
    for (const id of ['salvar', 'excluir', 'editar', 'filtrar', 'voltar', 'novo']) expect(ICONE_DA_ACAO[id], id).toBeTruthy();
    for (const id of ['sincronizado', 'erro', 'vencido', 'pendente']) expect(ICONE_DO_STATUS[id], id).toBeTruthy();
  });

  it('B3: símbolos do iPhone de sempre', () => {
    expect(sfDaAcao('voltar')).toBe('chevron.left');
    expect(sfDaAcao('excluir')).toBe('trash');
    expect(sfDaAcao('conta')).toBe('person.crop.circle');
    expect(sfDaAba('inicio')).toBe('house');
    expect(sfDaAba('__modulos')).toBe('square.grid.2x2');
    expect(SF_DA_CLASSE['lucide-chevron-left']).toBe('chevron.left');
    expect(SF_DA_CLASSE['lucide-arrow-left']).toBe('chevron.left');
    expect(SF_DO_ICONE_WEB.Trash2).toBe('trash');
    expect(nomeDoIcone(ICONE_WEB_DO_SF.trash)).toBe('Trash2');
  });

  it('B4: menu lateral e tela de módulos usam a biblioteca; telas só com texto', () => {
    const mods = readFileSync('src/components/navigation/MobileModulesView.jsx', 'utf8');
    expect(mods).toContain('ICONE_DO_MODULO');
    expect(mods).not.toContain('ICONE_TELA');
    const lateral = readFileSync('src/components/navigation/NavegacaoLateral.jsx', 'utf8');
    expect(lateral).toContain('iconeDoModulo');
    for (const nome of ['Boxes', 'Banknote', 'PawPrint', 'Package']) expect(lateral, nome).not.toContain(nome);
  });
});
