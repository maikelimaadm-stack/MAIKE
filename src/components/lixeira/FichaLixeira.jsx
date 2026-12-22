import React from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { BotaoRestaurar, colunasDaLixeira, valorDaLixeira } from "@/components/lixeira/TabelaLixeira";
import { porqueNaoVolta } from "@/lib/lixeira/regrasDaLixeira";
import { NA_LIXEIRA } from "@/services/lixeiraService";
import { t } from "@/lib/i18n";

/**
 * O registro da lixeira: os mesmos dados da linha, só leitura, e o Restaurar.
 * @param {{ item: any, situacao: string, ocupado: boolean, onRestaurar: (item: any) => void }} props
 */
export default function FichaLixeira({ item, situacao, ocupado, onRestaurar }) {
  if (!item) return null;
  return (
    <CadastroFormShell embedded title={item.nome}>
      <div className="mg-b1-record-form">
        <div className="b1 mg-b1-form-grid w-full min-h-0" data-testid="lixeira-ficha" data-densidade={DENSIDADE_BASE1}>
          {colunasDaLixeira(situacao).filter((c) => c.id !== "voltar").map((c) => (
            <B1Field key={c.id} label={c.label} span={6} hasValue locked disabled>
              <input type="text" value={valorDaLixeira(item, c.id) || "–"} className={B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case")} readOnly />
            </B1Field>
          ))}
          {situacao === NA_LIXEIRA ? (
            <div className="col-span-12 mk-lixeira__ficha-acao">
              {item.pode_restaurar ? (
                <BotaoRestaurar item={item} ocupado={ocupado} onRestaurar={onRestaurar} />
              ) : (
                <p className="mk-lixeira__explica">{t("settings.lixeiraNaoVolta", "Não volta")}. {porqueNaoVolta(item)}</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </CadastroFormShell>
  );
}
