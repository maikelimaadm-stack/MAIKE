package com.makgestao.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // D-PROD-376: a camada do Mapa Geral desenhada pelo Android, colada no mapa do Google.
        registerPlugin(CamadaDoMapaPlugin.class);
        // D-PROD-584: o modo 3D do Mapa Geral (Maps 3D SDK), por cima do app.
        registerPlugin(Mapa3DPlugin.class);
        // D-PROD-346: aviso de registros esperando envio com o app fechado (plugin do próprio app).
        registerPlugin(AvisoDeEnvioPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
