package com.makgestao.app;

import android.os.Build;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * D-PROD-584 — o modo 3D do Mapa Geral (só para ver), com o mapa 3D do Google (Maps 3D SDK for Android).
 *
 * A página monta a cena (pastos, linhas, nomes e a câmera: src/lib/mapa3d/cenaDo3D.js) e chama {@link #abrir}. A tela
 * ({@link Mapa3DTela}) abre por cima do app, na mesma Activity (a página continua viva e recebe os eventos):
 *  - "toque" {areaId}: tocou num pasto ou no nome dele; a página fecha o 3D e abre o detalhe do pasto;
 *  - "fechado": o voltar da tela ou o voltar do aparelho;
 *  - "falha" {motivo}: o mapa 3D não abriu (sem internet, chave sem o Maps 3D SDK ligado, aparelho antigo).
 * A chave é a mesma do mapa de hoje, lida do AndroidManifest (com.google.android.geo.maps3d.API_KEY).
 * O Maps 3D SDK pede Android 8 (API 26); abaixo disso o 3D responde "indisponivel" e a página avisa.
 */
@CapacitorPlugin(name = "Mapa3D")
public class Mapa3DPlugin extends Plugin {

    private Mapa3DTela tela;
    private OnBackPressedCallback voltar;

    @PluginMethod
    public void abrir(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.reject("indisponivel");
            return;
        }
        JSObject cena = call.getObject("cena");
        if (cena == null) {
            call.reject("sem-cena");
            return;
        }
        getActivity().runOnUiThread(() -> {
            fecharTela();
            try {
                tela = new Mapa3DTela(getActivity(), cena, new Mapa3DTela.Ouvinte() {
                    @Override
                    public void tocou(String areaId) {
                        JSObject e = new JSObject();
                        e.put("areaId", areaId);
                        notifyListeners("toque", e);
                    }

                    @Override
                    public void voltou() {
                        fecharTela();
                        notifyListeners("fechado", new JSObject());
                    }

                    @Override
                    public void falhou(String motivo) {
                        fecharTela();
                        JSObject e = new JSObject();
                        e.put("motivo", motivo);
                        notifyListeners("falha", e);
                    }
                });
            } catch (Exception erro) {
                tela = null;
                call.reject("falha", erro);
                return;
            }
            // O voltar do aparelho fecha o 3D antes de chegar na página (o último registrado é o primeiro a ouvir).
            voltar = new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    fecharTela();
                    notifyListeners("fechado", new JSObject());
                }
            };
            getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), voltar);
            call.resolve();
        });
    }

    @PluginMethod
    public void fechar(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            fecharTela();
            call.resolve();
        });
    }

    private void fecharTela() {
        if (voltar != null) {
            voltar.remove();
            voltar = null;
        }
        if (tela != null) {
            Mapa3DTela velha = tela;
            tela = null;
            velha.fechar();
        }
    }

    @Override
    protected void handleOnResume() {
        if (tela != null) tela.retomar();
    }

    @Override
    protected void handleOnPause() {
        if (tela != null) tela.pausar();
    }

    @Override
    protected void handleOnDestroy() {
        fecharTela();
    }
}
