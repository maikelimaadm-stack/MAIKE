/**
 * Página pública de exclusão de conta do MAK Gestão (URL exigida pelo Google Play).
 * Abre sem login. Dados de contato vêm de infoLegal.js.
 *
 * Regras do produto (o que o servidor faz, `backend/src/modules/conta/contaService.js`): qualquer usuário exclui a
 * PRÓPRIA conta (mesmo sem nenhuma permissão no sistema) e os dados pessoais dela são apagados ou anonimizados na
 * hora; excluir a organização inteira é só do DONO da organização: ela fica inativa na hora e ninguém mais entra; ele
 * escolhe se pode voltar atrás em 30 dias (só a conta dele fica, bloqueada — D-PROD-735) ou se exclui sem volta; os
 * dados dela são apagados de vez a pedido do dono pelo suporte, em até 30 dias (D-PROD-567).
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
          <strong>própria conta</strong>. Ao excluir, os dados pessoais da conta são apagados ou anonimizados na hora e o
          usuário sai da organização.
        </li>
        <li>
          <strong>Excluir a organização inteira</strong> só pode ser feito pelo{' '}
          <strong>dono da organização</strong>. Ao excluir, a organização fica inativa na hora e ninguém mais entra
          nela.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="como" titulo="Como pedir">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>No aplicativo e no site:</strong> toque no botão da conta no topo (seu nome ou inicial) &gt;
          &quot;Minha conta&quot; &gt; &quot;Excluir conta&quot;. O dono da organização não exclui só a própria conta: na
          mesma tela, usa &quot;Excluir organização&quot; ou transfere a propriedade para outro usuário (&quot;Transferir
          propriedade&quot;) e depois exclui a conta.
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

    <SecaoLegal id="organizacao" titulo="Quando a organização é excluída">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Na hora, a organização fica inativa, todos os acessos são encerrados e ninguém mais entra nela.</li>
        <li>
          O dono escolhe: <strong>guardar por 30 dias</strong>, e nesse prazo pode restaurar a organização entrando com o
          seu login e a sua senha, ou <strong>excluir agora, sem volta</strong>.
        </li>
        <li>
          Na hora, os dados pessoais das contas da organização são apagados ou anonimizados. Se a organização ficar
          guardada, a conta do dono é a única mantida, bloqueada, só para ele poder restaurar; no fim dos 30 dias, os
          dados pessoais dela também são apagados ou anonimizados. As contas dos outros usuários não voltam.
        </li>
        <li>
          Para apagar definitivamente os dados da organização (rebanho, mapa, estoque, financeiro e outros), o dono da
          organização pede pelo canal de suporte, <EmailSuporte />. Os dados são apagados em até 30 dias.
        </li>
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
