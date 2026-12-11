/**
 * Termos de Uso do MAK Gestão.
 * Marcadores PREENCHER_* vêm de infoLegal.js e devem ser preenchidos antes da publicação.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import PaginaLegal, { EmailSuporte, SecaoLegal, ValorLegal } from '@/pages/legais/PaginaLegal';
import { CNPJ, NOME_PRODUTO, RESPONSAVEL } from '@/lib/legal/infoLegal';

/** Seções do índice (mesmos ids do corpo abaixo). */
const INDICE = [
  { id: 'servico', titulo: '1. O serviço' },
  { id: 'conta', titulo: '2. Conta e acesso' },
  { id: 'responsabilidades', titulo: '3. Responsabilidades do usuário' },
  { id: 'disponibilidade', titulo: '4. Disponibilidade' },
  { id: 'mapas', titulo: '5. Mapas e localização' },
  { id: 'propriedade', titulo: '6. Propriedade e dados' },
  { id: 'limitacao', titulo: '7. Limitação de responsabilidade' },
  { id: 'alteracoes', titulo: '8. Alterações destes termos' },
  { id: 'encerramento', titulo: '9. Encerramento da conta' },
  { id: 'lei-foro', titulo: '10. Lei aplicável e foro' },
];

/** @param {{ autenticado: boolean }} props */
const Termos = ({ autenticado }) => (
  <PaginaLegal atual="termos" titulo="Termos de Uso" autenticado={autenticado} indice={INDICE}>
    <p>
      Estes termos regulam o uso do {NOME_PRODUTO}, sistema de gestão rural. Ao criar ou usar uma conta, você concorda
      com eles. Se não concordar, não use o serviço.
    </p>

    <SecaoLegal id="servico" titulo="1. O serviço">
      <p>
        O {NOME_PRODUTO} reúne ferramentas para gestão da fazenda: mapa com pastos e pontos, rebanho e manejos, estoque,
        financeiro, bens e abastecimentos, tarefas e cadastros. Ele pode ser usado no computador, no celular e no
        aplicativo, inclusive sem internet para o que já foi baixado.
      </p>
    </SecaoLegal>

    <SecaoLegal id="conta" titulo="2. Conta e acesso">
      <p>
        O acesso é feito por usuário e senha. Quem administra a fazenda no sistema cadastra os usuários e define o que
        cada um pode fazer. Você deve manter sua senha em sigilo e não deve compartilhá-la. Qualquer ação feita com a
        sua conta é tratada como sua.
      </p>
    </SecaoLegal>

    <SecaoLegal id="responsabilidades" titulo="3. Responsabilidades do usuário">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Manter os dados cadastrados corretos e atualizados.</li>
        <li>Guardar a própria senha e avisar a administração da fazenda se suspeitar de uso indevido da conta.</li>
        <li>Usar o sistema de forma adequada, sem tentar burlar controles de acesso nem prejudicar o serviço ou outras pessoas.</li>
        <li>
          Tomar as decisões de manejo, compra, venda e financeiras da fazenda com base no seu próprio julgamento. Mapas,
          medidas e totais mostrados pelo sistema são apoio à gestão, não substituem a conferência em campo nem a
          orientação técnica ou contábil.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="disponibilidade" titulo="4. Disponibilidade">
      <p>
        Trabalhamos para manter o serviço disponível, mas ele pode sofrer interrupções para manutenção, atualização ou por
        falhas de terceiros, como provedores de internet e de mapas. Para o que já foi baixado no aplicativo, o uso sem
        internet continua possível. O envio do que foi registrado depende de conexão.
      </p>
    </SecaoLegal>

    <SecaoLegal id="mapas" titulo="5. Mapas e localização">
      <p>
        O mapa usa serviços de terceiros, como o Google Maps. A localização do aparelho só é usada quando você ativa a
        função e autoriza o acesso. As imagens e as medições de área dependem desses serviços e podem não representar a
        realidade com precisão.
      </p>
    </SecaoLegal>

    <SecaoLegal id="propriedade" titulo="6. Propriedade e dados">
      <p>
        O sistema, sua marca e seu código pertencem ao responsável pelo serviço. Os dados cadastrados pela fazenda
        continuam sendo da fazenda. Eles são tratados conforme a{' '}
        <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/privacidade">
          Política de Privacidade
        </Link>
        .
      </p>
    </SecaoLegal>

    <SecaoLegal id="limitacao" titulo="7. Limitação de responsabilidade">
      <p>
        Na máxima extensão permitida pela lei, o responsável não responde por prejuízos indiretos, lucros cessantes ou
        perdas decorrentes de decisões tomadas com base nas informações do sistema, de indisponibilidades ou de erros de
        digitação feitos pelos usuários. Nada nestes termos afasta direitos que a lei garante ao consumidor.
      </p>
    </SecaoLegal>

    <SecaoLegal id="alteracoes" titulo="8. Alterações destes termos">
      <p>
        Estes termos podem ser alterados. A data de vigência no topo da página indica a versão em vigor. Continuar usando
        o serviço depois da publicação de uma nova versão significa que você a aceita.
      </p>
    </SecaoLegal>

    <SecaoLegal id="encerramento" titulo="9. Encerramento da conta">
      <p>
        Qualquer usuário pode excluir a própria conta e, com isso, sai da organização. Excluir a organização inteira
        (a fazenda e todos os dados dela) só pode ser feito pelo administrador da organização. O passo a passo, o que é
        apagado e o que é mantido estão na página{' '}
        <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/excluir-conta">
          Excluir conta
        </Link>
        , e a{' '}
        <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/privacidade#exclusao">
          Política de Privacidade
        </Link>{' '}
        trata do mesmo assunto.
      </p>
    </SecaoLegal>

    <SecaoLegal id="lei-foro" titulo="10. Lei aplicável e foro">
      <p>
        Estes termos são regidos pela legislação brasileira. Fica eleito o foro do domicílio de{' '}
        <ValorLegal valor={RESPONSAVEL} /> (CNPJ <ValorLegal valor={CNPJ} />) para qualquer questão deles decorrente, sem prejuízo
        das regras de proteção ao consumidor que forem aplicáveis. Dúvidas podem ser enviadas para{' '}
        <EmailSuporte />
        .
      </p>
    </SecaoLegal>
  </PaginaLegal>
);

export default Termos;
