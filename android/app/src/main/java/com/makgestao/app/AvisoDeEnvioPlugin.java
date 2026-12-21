package com.makgestao.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Base64;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * D-PROD-346 — aviso de registros esperando envio, com o app fechado.
 *
 * As filas do app (o que foi feito sem internet) vivem dentro do app e só o app sabe enviá-las. Com o app fechado,
 * o Android acorda {@link AvisoDeEnvioWorker} a cada 15 minutos, só com internet; se ainda houver registros esperando
 * e o app estiver fora de uso há algum tempo, ele mostra um aviso. O toque abre o app, que envia na hora.
 *
 * O app informa a quantidade com {@link #definirPendentes}. Sem nada pendente, o trabalho é cancelado e o aviso sai.
 */
@CapacitorPlugin(
    name = "AvisoDeEnvio",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = AvisoDeEnvioPlugin.PERMISSAO) }
)
public class AvisoDeEnvioPlugin extends Plugin {

    static final String PERMISSAO = "avisos";
    static final String PREFERENCIAS = "maike_aviso_de_envio";
    static final String PENDENTES = "pendentes";
    static final String ULTIMO_USO = "ultimo_uso";
    static final String TRABALHO = "maike-aviso-de-envio";

    static SharedPreferences preferencias(Context contexto) {
        return contexto.getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE);
    }

    private void marcarUso() {
        preferencias(getContext()).edit().putLong(ULTIMO_USO, System.currentTimeMillis()).apply();
    }

    @Override
    public void load() {
        marcarUso();
    }

    @Override
    protected void handleOnResume() {
        marcarUso();
        // O app aberto envia sozinho: o aviso que estava na tela sai.
        AvisoDeEnvioWorker.tirarAviso(getContext());
    }

    @Override
    protected void handleOnPause() {
        marcarUso();
    }

    @PluginMethod
    public void definirPendentes(PluginCall call) {
        int quantidade = Math.max(0, call.getInt("quantidade", 0));
        preferencias(getContext()).edit().putInt(PENDENTES, quantidade).putLong(ULTIMO_USO, System.currentTimeMillis()).apply();
        WorkManager trabalhos = WorkManager.getInstance(getContext());
        if (quantidade > 0) {
            Constraints comInternet = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
            PeriodicWorkRequest pedido = new PeriodicWorkRequest.Builder(AvisoDeEnvioWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(comInternet)
                .build();
            trabalhos.enqueueUniquePeriodicWork(TRABALHO, ExistingPeriodicWorkPolicy.KEEP, pedido);
        } else {
            trabalhos.cancelUniqueWork(TRABALHO);
            AvisoDeEnvioWorker.tirarAviso(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void pedirPermissao(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState(PERMISSAO) == PermissionState.GRANTED) {
            responderPermissao(call, true);
            return;
        }
        requestPermissionForAlias(PERMISSAO, call, "aoResponderPermissao");
    }

    @PermissionCallback
    private void aoResponderPermissao(PluginCall call) {
        responderPermissao(call, getPermissionState(PERMISSAO) == PermissionState.GRANTED);
    }

    private void responderPermissao(PluginCall call, boolean concedida) {
        JSObject resposta = new JSObject();
        resposta.put("concedida", concedida);
        call.resolve(resposta);
    }

    // ─── D-PROD-436 — aviso de tarefa nova (teste) ─────────────────────────────────────────────────────────────────

    static final String TRABALHO_TAREFAS = "maike-aviso-de-tarefa";
    static final String CONFERENCIA_TAREFAS = "maike-aviso-de-tarefa-agora";
    /** Quem é a última sessão configurada (cliente e usuário do JWT). Não é segredo: só serve para comparar. */
    static final String USUARIO = "usuario";

    /**
     * O app passa o endereço do servidor e a sessão "Manter conectado"; o Android passa a conferir a cada ~15 min
     * (mesmo com o app fechado) e já confere uma vez agora.
     *
     * O token vai cifrado ({@link CofreDoAviso}). Se o aparelho não conseguir cifrar, nada é guardado e nada é
     * agendado: o app recebe a recusa e segue sem o aviso.
     */
    @PluginMethod
    public void configurarAvisoDeTarefas(PluginCall call) {
        String url = call.getString("url");
        String token = call.getString("token");
        if (url == null || url.isEmpty() || token == null || token.isEmpty()) {
            call.reject("url e token são obrigatórios");
            return;
        }
        WorkManager trabalhos = WorkManager.getInstance(getContext());
        SharedPreferences prefs = AvisoDeTarefaWorker.preferencias(getContext());
        if (!CofreDoAviso.guardar(prefs, token)) {
            trabalhos.cancelUniqueWork(TRABALHO_TAREFAS);
            trabalhos.cancelUniqueWork(CONFERENCIA_TAREFAS);
            call.reject("não foi possível proteger a sessão neste aparelho");
            return;
        }
        String anterior = prefs.getString(AvisoDeTarefaWorker.URL_BASE, null);
        String usuarioAnterior = prefs.getString(USUARIO, null);
        String usuario = identidadeDoToken(token);
        // Outro servidor, ou outro usuário na mesma instalação: recomeça do zero (a primeira conferência só marca o
        // ponto de partida, então não avisa tarefas antigas do novo usuário).
        boolean trocouDeServidor = anterior != null && !anterior.equals(url);
        // Sem JWT legível não dá para saber quem é: não troca a identidade guardada e não reseta por isso. O token do
        // mesmo usuário é renovado com frequência, então na dúvida não se mexe.
        boolean trocouDeUsuario = usuario != null && usuarioAnterior != null && !usuarioAnterior.equals(usuario);
        SharedPreferences.Editor edicao = prefs.edit().putString(AvisoDeTarefaWorker.URL_BASE, url);
        if (usuario != null) edicao.putString(USUARIO, usuario);
        if (trocouDeServidor || trocouDeUsuario) edicao.remove(AvisoDeTarefaWorker.DESDE).remove(AvisoDeTarefaWorker.AVISADAS);
        edicao.apply();
        Constraints comInternet = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        trabalhos.enqueueUniquePeriodicWork(
            TRABALHO_TAREFAS,
            ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(AvisoDeTarefaWorker.class, 15, TimeUnit.MINUTES).setConstraints(comInternet).build()
        );
        trabalhos.enqueueUniqueWork(
            CONFERENCIA_TAREFAS,
            ExistingWorkPolicy.KEEP,
            new OneTimeWorkRequest.Builder(AvisoDeTarefaWorker.class).setConstraints(comInternet).build()
        );
        call.resolve();
    }

    /**
     * Saiu da conta (ou a sessão não é "Manter conectado"): para de conferir e esquece tudo: token cifrado, texto puro
     * antigo, usuário, ponto de partida e avisos já dados.
     */
    @PluginMethod
    public void pararAvisoDeTarefas(PluginCall call) {
        WorkManager trabalhos = WorkManager.getInstance(getContext());
        trabalhos.cancelUniqueWork(TRABALHO_TAREFAS);
        trabalhos.cancelUniqueWork(CONFERENCIA_TAREFAS);
        AvisoDeTarefaWorker.preferencias(getContext()).edit().clear().apply();
        call.resolve();
    }

    /**
     * Quem é a sessão: cliente e usuário do payload do JWT ("cliente/usuario"). Só serve para comparar com a sessão
     * anterior; a assinatura não é validada aqui (quem valida é o servidor). Devolve null se não for um JWT legível.
     */
    static String identidadeDoToken(String token) {
        try {
            String[] partes = token.split("\\.");
            if (partes.length < 2) return null;
            byte[] corpo = Base64.decode(partes[1], Base64.URL_SAFE | Base64.NO_WRAP);
            JSONObject payload = new JSONObject(new String(corpo, StandardCharsets.UTF_8));
            String usuarioId = payload.optString("usuario_id", "");
            if (usuarioId.isEmpty()) return null;
            return payload.optString("cliente_id", "") + "/" + usuarioId;
        } catch (Exception falha) {
            return null;
        }
    }
}
