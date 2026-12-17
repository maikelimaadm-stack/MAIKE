package com.makgestao.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // D-PROD-376: a camada do Mapa Geral desenhada pelo Android, colada no mapa do Google.
        registerPlugin(CamadaDoMapaPlugin.class);
        // D-PROD-346: aviso de registros esperando envio com o app fechado (plugin do próprio app).
        registerPlugin(AvisoDeEnvioPlugin.class);
        // D-PROD-598: falar com o MAK IA (reconhecedor de voz e leitura em voz alta do Android).
        registerPlugin(VozDoAssistentePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
