package com.makgestao.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.JSObject;
import com.google.android.gms.maps3d.GoogleMap3D;
import com.google.android.gms.maps3d.Map3DView;
import com.google.android.gms.maps3d.OnMap3DViewReadyCallback;
import com.google.android.gms.maps3d.model.AltitudeMode;
import com.google.android.gms.maps3d.model.Camera;
import com.google.android.gms.maps3d.model.CollisionBehavior;
import com.google.android.gms.maps3d.model.LatLngAltitude;
import com.google.android.gms.maps3d.model.Marker;
import com.google.android.gms.maps3d.model.MarkerOptions;
import com.google.android.gms.maps3d.model.Polygon;
import com.google.android.gms.maps3d.model.PolygonOptions;
import com.google.android.gms.maps3d.model.PolylineOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * D-PROD-584 — a tela do modo 3D no Android: o Map3DView em tela cheia por cima da página, com o voltar redondo no alto
 * à esquerda (layout/mapa_3d.xml). Desenha a cena que a página mandou: pastos presos ao chão na cor do Mapa Geral, com
 * o contorno; linhas na cor delas; o nome de cada pasto (some quando encosta em outro). Tocar num pasto ou no nome
 * dele avisa a página com o id do pasto.
 *
 * Só é criada no Android 8+ (Mapa3DPlugin confere): as classes do Maps 3D SDK ficam só aqui.
 */
final class Mapa3DTela {

    interface Ouvinte {
        void tocou(String areaId);

        void voltou();

        void falhou(String motivo);
    }

    private static final long ESPERA_DO_MAPA_MS = 2000;

    private final Activity activity;
    private final JSObject cena;
    private final Ouvinte ouvinte;
    private final View raiz;
    private final Map3DView mapa;
    private final Handler principal = new Handler(Looper.getMainLooper());
    private boolean desenhou = false;
    private boolean fechada = false;

    Mapa3DTela(Activity activity, JSObject cena, Ouvinte ouvinte) {
        this.activity = activity;
        this.cena = cena;
        this.ouvinte = ouvinte;
        raiz = LayoutInflater.from(activity).inflate(R.layout.mapa_3d, null, false);
        mapa = raiz.findViewById(R.id.mapa_3d);
        View voltar = raiz.findViewById(R.id.mapa_3d_voltar);
        voltar.setOnClickListener(v -> ouvinte.voltou());
        // o voltar fica abaixo da barra de status, como os botões do mapa de cima
        final int margem = Math.round(12 * activity.getResources().getDisplayMetrics().density);
        ViewCompat.setOnApplyWindowInsetsListener(raiz, (v, insets) -> {
            Insets barras = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) voltar.getLayoutParams();
            lp.topMargin = barras.top + margem;
            lp.setMarginStart(barras.left + margem);
            voltar.setLayoutParams(lp);
            return insets;
        });
        ViewGroup conteudo = activity.findViewById(android.R.id.content);
        conteudo.addView(raiz, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.requestApplyInsets(raiz);
        mapa.onCreate(null);
        mapa.onResume();
        mapa.getMap3DViewAsync(new OnMap3DViewReadyCallback() {
            @Override
            public void onMap3DViewReady(@NonNull GoogleMap3D google) {
                if (fechada) return;
                google.setCamera(cameraDaCena());
                // As formas entram quando o mapa termina de carregar (antes disso o SDK pode perdê-las); se esse aviso
                // não vier, entram depois de uma espera curta.
                google.setOnMapReadyListener((pronto) -> {
                    google.setOnMapReadyListener(null);
                    principal.post(() -> desenhar(google));
                });
                principal.postDelayed(() -> desenhar(google), ESPERA_DO_MAPA_MS);
            }

            @Override
            public void onError(@NonNull Exception erro) {
                principal.post(() -> {
                    if (!fechada) ouvinte.falhou("falha");
                });
            }
        });
    }

    void retomar() {
        if (!fechada) mapa.onResume();
    }

    void pausar() {
        if (!fechada) mapa.onPause();
    }

    void fechar() {
        if (fechada) return;
        fechada = true;
        principal.removeCallbacksAndMessages(null);
        try {
            mapa.onPause();
            mapa.onDestroy();
        } catch (Exception ignorada) {
            // o mapa já estava indo embora
        }
        if (raiz.getParent() instanceof ViewGroup) ((ViewGroup) raiz.getParent()).removeView(raiz);
    }

    private Camera cameraDaCena() {
        JSONObject c = cena.optJSONObject("camera");
        if (c == null) c = new JSONObject();
        return new Camera(
            new LatLngAltitude(c.optDouble("lat", 0), c.optDouble("lng", 0), c.optDouble("altitude", 0)),
            c.optDouble("rumo", 0),
            c.optDouble("inclinacao", 60),
            0.0,
            c.optDouble("distancia", 2000));
    }

    private void desenhar(GoogleMap3D google) {
        if (desenhou || fechada) return;
        desenhou = true;
        float densidade = activity.getResources().getDisplayMetrics().density;
        JSONArray pastos = cena.optJSONArray("pastos");
        for (int i = 0; pastos != null && i < pastos.length(); i++) {
            JSONObject p = pastos.optJSONObject(i);
            if (p == null) continue;
            List<LatLngAltitude> caminho = pontos(p.optJSONArray("pontos"));
            if (caminho.size() < 3) continue;
            PolygonOptions o = new PolygonOptions();
            o.setPath(caminho);
            o.setFillColor(cor(p.optString("cor"), p.optDouble("opacidade", 0.5)));
            o.setStrokeColor(cor(p.optString("corDoContorno"), 1));
            o.setStrokeWidth(2.0 * densidade);
            o.setAltitudeMode(AltitudeMode.CLAMP_TO_GROUND);
            Polygon forma = google.addPolygon(o);
            String id = p.optString("id");
            if (forma != null) forma.setClickListener(() -> principal.post(() -> tocou(id)));
        }
        JSONArray linhas = cena.optJSONArray("linhas");
        for (int i = 0; linhas != null && i < linhas.length(); i++) {
            JSONObject l = linhas.optJSONObject(i);
            if (l == null) continue;
            List<LatLngAltitude> caminho = pontos(l.optJSONArray("pontos"));
            if (caminho.size() < 2) continue;
            PolylineOptions o = new PolylineOptions();
            o.setPath(caminho);
            o.setStrokeColor(cor(l.optString("cor"), 1));
            o.setStrokeWidth(3.0 * densidade);
            o.setAltitudeMode(AltitudeMode.CLAMP_TO_GROUND);
            google.addPolyline(o);
        }
        JSONArray nomes = cena.optJSONArray("nomes");
        for (int i = 0; nomes != null && i < nomes.length(); i++) {
            JSONObject n = nomes.optJSONObject(i);
            if (n == null) continue;
            MarkerOptions o = new MarkerOptions();
            o.setPosition(new LatLngAltitude(n.optDouble("lat", 0), n.optDouble("lng", 0), 0.0));
            o.setLabel(n.optString("texto"));
            o.setAltitudeMode(AltitudeMode.CLAMP_TO_GROUND);
            o.setCollisionBehavior(CollisionBehavior.OPTIONAL_AND_HIDES_LOWER_PRIORITY);
            Marker marcador = google.addMarker(o);
            String id = n.optString("id");
            if (marcador != null) marcador.setClickListener(() -> principal.post(() -> tocou(id)));
        }
    }

    private void tocou(String id) {
        if (!fechada && id != null && !id.isEmpty()) ouvinte.tocou(id);
    }

    private static List<LatLngAltitude> pontos(JSONArray lista) {
        List<LatLngAltitude> saida = new ArrayList<>();
        for (int i = 0; lista != null && i < lista.length(); i++) {
            JSONObject p = lista.optJSONObject(i);
            if (p != null) saida.add(new LatLngAltitude(p.optDouble("lat", 0), p.optDouble("lng", 0), 0.0));
        }
        return saida;
    }

    /** "#rrggbb" + opacidade (0 a 1) → cor do Android; cor inválida vira o cinza do pasto sem cor. */
    private static int cor(String hex, double opacidade) {
        int base;
        try {
            base = Color.parseColor(hex);
        } catch (Exception e) {
            base = Color.parseColor("#94A3B8");
        }
        int alfa = (int) Math.round(Math.max(0, Math.min(1, opacidade)) * 255);
        return Color.argb(alfa, Color.red(base), Color.green(base), Color.blue(base));
    }
}
