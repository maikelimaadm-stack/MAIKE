import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

/**
 * Endereço que não existe no produto. D-PROD-568: sem o número do erro e sem a nota de administrador (ela lia um campo
 * de perfil que a sessão não tem); só o aviso e a volta ao início, nas cores do tema (claro e escuro).
 */
export default function PageNotFound() {
    const location = useLocation();
    const navigate = useNavigate();
    const pageName = location.pathname.substring(1);

    return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--ds-bg)] text-[var(--ds-texto)]">
            <div className="max-w-md w-full text-center space-y-6">
                <div className="space-y-3">
                    <h1 className="text-2xl font-semibold">{t("common.paginaNaoEncontrada", "Página não encontrada")}</h1>
                    <p className="text-[var(--ds-texto-2)] leading-relaxed">
                        {t("common.aPagina", "A página")} <span className="font-medium text-[var(--ds-texto)]">"{pageName}"</span> {t("common.naoExisteNesteSistema", "não existe neste sistema.")}
                    </p>
                </div>
                <Button type="button" variant="outline" className="min-h-[44px] px-5" onClick={() => navigate('/')}>
                    {t("common.voltarAoInicio", "Voltar ao início")}
                </Button>
            </div>
        </div>
    );
}
