package com.makgestao.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * D-PROD-436 — aviso de tarefa nova no celular, mesmo com o app fechado (teste, sem serviço externo).
 *
 * O Android acorda este trabalho a cada ~15 minutos (só com internet) e também quando o app pede uma conferência.
 * Ele pergunta ao servidor "fui incluído como responsável em alguma tarefa desde a última vez?" e mostra uma
 * notificação por tarefa. Só usa a sessão que a pessoa marcou "Manter conectado" (o app passa e tira).
 * Servidor recusou a sessão: para de conferir até o app passar uma nova.
 */
public class AvisoDeTarefaWorker extends Worker {

    static final String CANAL = "tarefas_novas";
    static final String PREFERENCIAS = "maike_aviso_de_tarefa";
    static final String URL_BASE = "url";
    /** Nome antigo do token, em texto puro. Não se grava mais: só para apagar o que versões anteriores deixaram. */
    static final String TOKEN = "token";
    static final String DESDE = "desde";
    static final String AVISADAS = "avisadas";
    static final String EXTRA_TAREFA = "maike_tarefa_id";
    private static final int MAX_AVISADAS = 50;
    /** Verde do logo: pinta o "M" pequeno da barra e o nome do app na notificação. */
    private static final int COR_DA_MARCA = Color.rgb(69, 195, 92);
    private static final Object TRAVA = new Object();

    public AvisoDeTarefaWorker(@NonNull Context contexto, @NonNull WorkerParameters parametros) {
        super(contexto, parametros);
    }

    static SharedPreferences preferencias(Context contexto) {
        return contexto.getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE);
    }

    @NonNull
    @Override
    public Result doWork() {
        synchronized (TRAVA) {
            try {
                conferir(getApplicationContext());
            } catch (Exception falha) {
                // Sem internet, servidor fora ou resposta estranha: tenta de novo na próxima conferência.
            }
            return Result.success();
        }
    }

    private static void conferir(Context contexto) throws Exception {
        SharedPreferences prefs = preferencias(contexto);
        String base = prefs.getString(URL_BASE, null);
        // O token sai do cofre cifrado (e migra o texto puro antigo, se houver). Sem ele, não há o que conferir.
        String token = CofreDoAviso.ler(prefs);
        if (base == null || token == null) return;
        String desde = prefs.getString(DESDE, "");
        String endereco = base + "/api/native/lancamentos-tarefa/avisos"
            + (desde.isEmpty() ? "" : "?desde=" + URLEncoder.encode(desde, "UTF-8"));
        HttpURLConnection conexao = (HttpURLConnection) new URL(endereco).openConnection();
        conexao.setConnectTimeout(15000);
        conexao.setReadTimeout(20000);
        conexao.setRequestProperty("Authorization", "Bearer " + token);
        conexao.setRequestProperty("Accept", "application/json");
        try {
            int codigo = conexao.getResponseCode();
            if (codigo == 401 || codigo == 403) {
                // Sessão vencida ou recusada: não insiste com ela. Esquece o token (cifrado e antigo), o ponto de
                // partida e os avisos dados, e para de conferir até o app passar uma sessão nova.
                prefs.edit().remove(TOKEN).remove(CofreDoAviso.TOKEN_CIFRADO).remove(DESDE).remove(AVISADAS).apply();
                pararConferencias(contexto);
                return;
            }
            if (codigo != 200) return;
            JSONObject resposta = new JSONObject(ler(conexao.getInputStream()));
            JSONArray tarefas = resposta.optJSONArray("tarefas");
            List<String> avisadas = new ArrayList<>(Arrays.asList(prefs.getString(AVISADAS, "").split(",")));
            avisadas.remove("");
            if (tarefas != null) {
                for (int i = 0; i < tarefas.length(); i++) {
                    JSONObject tarefa = tarefas.getJSONObject(i);
                    String id = tarefa.optString("id", "");
                    if (id.isEmpty() || avisadas.contains(id)) continue;
                    mostrar(contexto, tarefa);
                    avisadas.add(id);
                }
            }
            while (avisadas.size() > MAX_AVISADAS) avisadas.remove(0);
            String agora = resposta.optString("agora", "");
            SharedPreferences.Editor edicao = prefs.edit().putString(AVISADAS, String.join(",", avisadas));
            if (!agora.isEmpty()) edicao.putString(DESDE, agora);
            edicao.apply();
        } finally {
            conexao.disconnect();
        }
    }

    /**
     * Cancela a conferência periódica e a pedida agora. Chamado de dentro do próprio trabalho: o cancelamento pode
     * interromper esta execução, e tudo bem, porque ela já terminou o que tinha a fazer. Nunca lança.
     */
    private static void pararConferencias(Context contexto) {
        try {
            WorkManager trabalhos = WorkManager.getInstance(contexto);
            trabalhos.cancelUniqueWork(AvisoDeEnvioPlugin.TRABALHO_TAREFAS);
            trabalhos.cancelUniqueWork(AvisoDeEnvioPlugin.CONFERENCIA_TAREFAS);
        } catch (RuntimeException falha) {
            // WorkManager indisponível: o token já foi apagado, então as próximas conferências saem sem fazer nada.
        }
    }

    private static String ler(InputStream entrada) throws Exception {
        ByteArrayOutputStream saida = new ByteArrayOutputStream();
        byte[] pedaco = new byte[4096];
        int lidos;
        while ((lidos = entrada.read(pedaco)) != -1) saida.write(pedaco, 0, lidos);
        return saida.toString(StandardCharsets.UTF_8.name());
    }

    private static void mostrar(Context contexto, JSONObject tarefa) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        criarCanal(contexto);
        String id = tarefa.optString("id", "");
        String titulo = tarefa.optString("titulo", "Tarefa");
        StringBuilder texto = new StringBuilder(titulo);
        String local = tarefa.optString("local", "");
        String prazo = tarefa.optString("prazo", "");
        if (!local.isEmpty() && !"null".equals(local)) texto.append(" · ").append(local);
        if (!prazo.isEmpty() && !"null".equals(prazo)) texto.append(" · Prazo ").append(prazo);

        Intent abrir = new Intent(contexto, MainActivity.class);
        abrir.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        abrir.putExtra(EXTRA_TAREFA, id);
        int numero = 47000 + (id.hashCode() & 0x0fff);
        PendingIntent aoTocar = PendingIntent.getActivity(contexto, numero, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder aviso = new NotificationCompat.Builder(contexto, CANAL)
            .setSmallIcon(R.drawable.ic_stat_mak)
            .setColor(COR_DA_MARCA)
            .setContentTitle("Nova tarefa para você")
            .setContentText(texto.toString())
            .setStyle(new NotificationCompat.BigTextStyle().bigText(texto.toString()))
            .setContentIntent(aoTocar)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH);
        Bitmap logo = BitmapFactory.decodeResource(contexto.getResources(), R.mipmap.ic_launcher);
        if (logo != null) aviso.setLargeIcon(logo);
        try {
            NotificationManagerCompat.from(contexto).notify(numero, aviso.build());
        } catch (SecurityException semPermissao) {
            // A pessoa tirou a permissão de avisos: nada a fazer.
        }
    }

    private static void criarCanal(Context contexto) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager gerenciador = contexto.getSystemService(NotificationManager.class);
        if (gerenciador == null || gerenciador.getNotificationChannel(CANAL) != null) return;
        NotificationChannel canal = new NotificationChannel(CANAL, "Tarefas novas", NotificationManager.IMPORTANCE_HIGH);
        canal.setDescription("Avisa quando você é incluído como responsável em uma tarefa.");
        gerenciador.createNotificationChannel(canal);
    }
}
