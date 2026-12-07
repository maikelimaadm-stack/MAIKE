/**
 * Página de suporte do MAK Gestão: contato, perguntas frequentes e como excluir a conta.
 * Só contém o que o sistema faz hoje.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import PaginaLegal, { SecaoLegal } from '@/pages/legais/PaginaLegal';
import { CNPJ, EMAIL_SUPORTE, RESPONSAVEL, SITE_OFICIAL } from '@/lib/legal/infoLegal';

/** @param {{ autenticado: boolean }} props */
const Suporte = ({ autenticado }) => (
  <PaginaLegal atual="suporte" titulo="Suporte" autenticado={autenticado}>
    <SecaoLegal id="contato" titulo="Fale com a gente">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          E-mail de suporte:{' '}
          <a className="font-medium text-[#16a34a] underline underline-offset-2" href={`mailto:${EMAIL_SUPORTE}`}>
            {EMAIL_SUPORTE}
          </a>
        </li>
        <li>
          Site:{' '}
          <a className="font-medium text-[#16a34a] underline underline-offset-2" href={SITE_OFICIAL}>
            {SITE_OFICIAL.replace('https://', '')}
          </a>
        </li>
        <li>
          Responsável pelo serviço: <strong>{RESPONSAVEL}</strong>, CNPJ <strong>{CNPJ}</strong>.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="perguntas" titulo="Perguntas frequentes">
      <div className="space-y-4">
        <div>
          <p className="font-semibold text-slate-800">Não consigo entrar. O que faço?</p>
          <p>
            Confira o usuário e a senha, com atenção a maiúsculas e minúsculas (o aviso de Caps Lock aparece na tela de
            entrada). Se o problema continuar, procure quem administra a fazenda no sistema ou escreva para o suporte.
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-800">O aplicativo funciona sem internet?</p>
          <p>
            Sim, para o que já foi baixado. Depois de preparar o aplicativo com internet, você consulta e registra
            informações sem conexão. O que foi feito é enviado quando a internet voltar. Enquanto houver envio pendente,
            o aplicativo mostra um aviso.
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-800">Não consigo anexar foto ou gravar áudio numa tarefa.</p>
          <p>
            Essas funções pedem permissão de câmera, galeria ou microfone, somente quando você as usa. Se a permissão foi
            negada, ative-a nas configurações do aparelho ou do navegador. O restante do sistema continua funcionando.
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-800">Minha posição não aparece no mapa.</p>
          <p>
            Para mostrar a sua posição, o mapa precisa da permissão de localização do aparelho ou do navegador, e o
            aparelho precisa estar com o GPS ou a localização ligados. Sem isso, o mapa funciona normalmente, só sem a sua
            posição.
          </p>
        </div>
      </div>
    </SecaoLegal>

    <SecaoLegal id="exclusao" titulo="Como excluir a minha conta">
      <p>
        Quando a função estiver disponível no aplicativo, o pedido de exclusão fica no menu da conta. Até lá, envie um
        e-mail para{' '}
        <a className="font-medium text-[#16a34a] underline underline-offset-2" href={`mailto:${EMAIL_SUPORTE}`}>
          {EMAIL_SUPORTE}
        </a>{' '}
        pedindo a exclusão da conta, informando o login cadastrado.
      </p>
      <p>
        Na exclusão, seu nome e seu login são anonimizados e sua senha é invalidada, então a conta deixa de servir para
        entrar. Os registros financeiros e de auditoria da fazenda são mantidos, sem a identificação da conta, para
        preservar o histórico da fazenda. Por isso, o registro da conta pode não ser apagado fisicamente. Os detalhes
        estão na seção de exclusão de conta da{' '}
        <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/privacidade">
          Política de Privacidade
        </Link>
        .
      </p>
    </SecaoLegal>
  </PaginaLegal>
);

export default Suporte;
