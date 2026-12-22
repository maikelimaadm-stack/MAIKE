/** D-PROD-740: a tela Permissões não apaga a permissão de um módulo criado no Studio, que ela ainda não mostra. */
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import ConfiguracaoPermissoesTelas from '@/components/usuarios/ConfiguracaoPermissoesTelas';

const DO_STUDIO = { modulo_id: 'mak-studio', tela_id: 'studio:d1', visualizar: true, novo: true, grupos: { g_valores: 'ver' } };
const MODULOS = [{ id: 'mapa', title: 'Mapa', pages: [{ id: 'pec-mapa-cadastro', title: 'Mapa Cadastro' }] }, { id: 'manejo', title: 'Manejo', pages: [{ id: 'pec-lotes', title: 'Lotes' }] }];

it('mexer em outra tela e em outro módulo mantém a linha do módulo criado, com os grupos de campos', () => {
  let atual;
  const Tela = () => {
    const [dados, setDados] = useState({ modulos_permitidos: ['mapa', 'mak-studio'], permissoes_telas: [DO_STUDIO] });
    atual = dados;
    return <ConfiguracaoPermissoesTelas formData={dados} modules={MODULOS} onChange={(campo, valor) => setDados((d) => ({ ...d, [campo]: valor }))} />;
  };
  render(<Tela />);
  const caixas = () => screen.getAllByRole('checkbox');
  fireEvent.click(caixas()[2]);
  fireEvent.click(caixas()[1]);
  fireEvent.click(caixas()[0]);
  expect(atual.modulos_permitidos).toEqual(['mak-studio', 'manejo']);
  expect(atual.permissoes_telas.length).toBeGreaterThan(1);
  expect(atual.permissoes_telas.find((l) => l.tela_id === 'studio:d1')).toEqual(DO_STUDIO);
});
