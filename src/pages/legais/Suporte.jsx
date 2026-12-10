/**
 * Página de suporte do MAK Gestão: contato, perguntas frequentes e como excluir a conta.
 * Só contém o que o sistema faz hoje.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import PaginaLegal, { EmailSuporte, SecaoLegal, ValorLegal } from '@/pages/legais/PaginaLegal';
import { CNPJ, RESPONSAVEL, SITE_OFICIAL } from '@/lib/legal/infoLegal';

/** @param {{ autenticado: boolean }} props */
const Suporte = ({ autenticado }) => (
  <PaginaLegal atual="suporte" titulo="Suporte" autenticado={autenticado}>
    <SecaoLegal id="contato" titulo="Fale com a gente">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          E-mail de suporte:{' '}
          <EmailSuporte />
        </li>
        <li>
          Site:{' '}
          <a className="font-medium text-[#16a34a] underline underline-offset-2" href={SITE_OFICIAL}>
            {SITE_OFICIAL.replace('https://', '')}
          </a>
        </li>
        <li>
          Responsável pelo serviço: <ValorLegal valor={RESPONSAVEL} />, CNPJ <ValorLegal valor={CNPJ} />.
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
        Qualquer usuário pode excluir a própria conta. Excluir a organização inteira só pode ser feito pelo administrador
        da organização. Também dá para pedir pelo e-mail <EmailSuporte />, informando o login e a organização. O passo a
        passo e o que é apagado ou mantido estão na página{' '}
        <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/excluir-conta">
          Excluir conta
        </Link>
        . Veja também a{' '}
        <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/privacidade#exclusao">
          Política de Privacidade
        </Link>
        .
      </p>
    </SecaoLegal>
  </PaginaLegal>
);

export default Suporte;
