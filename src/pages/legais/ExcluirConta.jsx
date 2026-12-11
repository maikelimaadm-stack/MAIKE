/**
 * Página pública de exclusão de conta do MAK Gestão (URL exigida pelo Google Play).
 * Abre sem login. Dados de contato vêm de infoLegal.js.
 *
 * Regras do produto: qualquer usuário exclui a PRÓPRIA conta (mesmo sem nenhuma permissão no sistema);
 * excluir a organização inteira é só do administrador da organização.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import PaginaLegal, { EmailSuporte, SecaoLegal } from '@/pages/legais/PaginaLegal';
import { NOME_PRODUTO } from '@/lib/legal/infoLegal';

const classeLink = 'font-medium text-[#16a34a] underline underline-offset-2';

/** @param {{ autenticado: boolean }} props */
const ExcluirConta = ({ autenticado }) => (
  <PaginaLegal atual="excluir-conta" titulo="Excluir conta" autenticado={autenticado}>
    <p>
      Esta página explica como excluir a sua conta do {NOME_PRODUTO}, o que é apagado e o que é mantido.
    </p>

    <SecaoLegal id="quem" titulo="Quem pode excluir">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>Qualquer usuário</strong>, mesmo sem nenhuma permissão no sistema, pode excluir a{' '}
          <strong>própria conta</strong>. Ao excluir, os dados pessoais da conta são apagados ou anonimizados e o usuário
          sai da organização.
        </li>
        <li>
          <strong>Excluir a organização inteira</strong> (com todos os dados dela) só pode ser feito pelo{' '}
          <strong>administrador da organização</strong>.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="como" titulo="Como pedir">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>No aplicativo e no site:</strong> toque no seu nome no topo (Conta) &gt; &quot;Minha conta&quot; &gt;
          &quot;Excluir minha conta&quot;. O dono da organização, na mesma tela, transfere a propriedade para outro usuário
          ou usa &quot;Excluir organização&quot;.
        </li>
        <li>
          <strong>Por e-mail</strong> (se não conseguir entrar no app): escreva para <EmailSuporte />, informando o seu login e a organização. Os
          pedidos feitos por e-mail são atendidos em até 15 dias.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="apagado" titulo="O que é apagado ou anonimizado">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Nome, login e senha (hash) da conta.</li>
        <li>A conta deixa de servir para entrar.</li>
        <li>O vínculo com a organização termina.</li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="mantido" titulo="O que é mantido">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          Os registros (rebanho, mapa, estoque, financeiro, tarefas e outros) pertencem à organização e
          continuam com ela.
        </li>
        <li>
          Lançamentos financeiros e registros de auditoria são mantidos sem a identificação da pessoa, inclusive por
          exigência legal e fiscal e para o histórico da organização.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="mais" titulo="Veja também">
      <p>
        <Link className={classeLink} to="/privacidade">
          Política de Privacidade
        </Link>{' '}
        ·{' '}
        <Link className={classeLink} to="/suporte">
          Suporte
        </Link>
      </p>
    </SecaoLegal>
  </PaginaLegal>
);

export default ExcluirConta;
