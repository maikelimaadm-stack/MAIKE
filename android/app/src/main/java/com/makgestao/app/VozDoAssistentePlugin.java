package com.makgestao.app;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Locale;

/**
 * D-PROD-598 — falar com o MAK IA no app Android.
 *
 * A WebView do Android não tem o reconhecedor de voz do navegador, então o app usa o do próprio Android
 * ({@link SpeechRecognizer}) e devolve só o texto: nenhum áudio é guardado nem enviado pelo app. Para ler a resposta
 * em voz alta, {@link TextToSpeech} em português.
 *
 * Métodos: {@code ouvir({ idioma })} resolve com {@code { texto }} (avisa o texto parcial pelo evento {@code parcial});
 * {@code parar()} cancela a escuta; {@code falar({ texto, idioma })} resolve quando termina de falar; {@code calar()}.
 * Erros de {@code ouvir}: códigos {@code sem_permissao}, {@code nao_ouvi}, {@code sem_internet}, {@code ocupado},
 * {@code indisponivel}, {@code cancelado}, {@code falhou}.
 */
@CapacitorPlugin(
    name = "VozDoAssistente",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = VozDoAssistentePlugin.MICROFONE) }
)
public class VozDoAssistentePlugin extends Plugin {

    static final String MICROFONE = "microfone";
    private static final String FALA = "mak-ia-fala";

    private final Handler principal = new Handler(Looper.getMainLooper());
    private SpeechRecognizer reconhecedor;
    private PluginCall escutaAtual;
    private TextToSpeech voz;
    private boolean vozPronta = false;
    private PluginCall falaAtual;
    private String falaPendente;
    private String idiomaPendente;

    @PluginMethod
    public void ouvir(PluginCall call) {
        if (getPermissionState(MICROFONE) != PermissionState.GRANTED) {
            requestPermissionForAlias(MICROFONE, call, "depoisDaPermissao");
            return;
        }
        comecarEscuta(call);
    }

    @PermissionCallback
    private void depoisDaPermissao(PluginCall call) {
        if (getPermissionState(MICROFONE) != PermissionState.GRANTED) {
            call.reject("Microfone não liberado", "sem_permissao");
            return;
        }
        comecarEscuta(call);
    }

    private void comecarEscuta(PluginCall call) {
        principal.post(() -> {
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                call.reject("Reconhecimento de voz indisponível neste aparelho", "indisponivel");
                return;
            }
            encerrarEscuta("cancelado");
            escutaAtual = call;
            reconhecedor = SpeechRecognizer.createSpeechRecognizer(getContext());
            reconhecedor.setRecognitionListener(new Ouvinte(call));
            String idioma = call.getString("idioma", "pt-BR");
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, idioma);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, idioma);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            // D-PROD-601: segurando o botão (áudio como no WhatsApp), espera pausas maiores antes de encerrar.
            if (Boolean.TRUE.equals(call.getBoolean("longo", false))) {
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 6000L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 6000L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 60000L);
            }
            try {
                reconhecedor.startListening(intent);
            } catch (Exception e) {
                encerrarEscuta("falhou");
            }
        });
    }

    /** Termina a escuta atual (rejeitando a chamada com o código, se ela ainda espera). */
    private void encerrarEscuta(String codigo) {
        PluginCall call = escutaAtual;
        escutaAtual = null;
        if (reconhecedor != null) {
            try {
                reconhecedor.cancel();
                reconhecedor.destroy();
            } catch (Exception ignorado) {
                // já parado
            }
            reconhecedor = null;
        }
        if (call != null && codigo != null) call.reject("Escuta encerrada", codigo);
    }

    /** D-PROD-601: soltou o botão — para de ouvir e entrega o que já foi entendido (onResults). */
    @PluginMethod
    public void terminar(PluginCall call) {
        principal.post(() -> {
            if (reconhecedor != null && escutaAtual != null) {
                try {
                    reconhecedor.stopListening();
                } catch (Exception e) {
                    encerrarEscuta("falhou");
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void parar(PluginCall call) {
        principal.post(() -> {
            encerrarEscuta("cancelado");
            call.resolve();
        });
    }

    private class Ouvinte implements RecognitionListener {
        private final PluginCall call;

        Ouvinte(PluginCall call) {
            this.call = call;
        }

        private boolean atual() {
            return escutaAtual == call;
        }

        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int eventType, Bundle params) {}

        @Override
        public void onPartialResults(Bundle partialResults) {
            if (!atual()) return;
            String texto = primeiro(partialResults);
            if (texto == null) return;
            JSObject d = new JSObject();
            d.put("texto", texto);
            notifyListeners("parcial", d);
        }

        @Override
        public void onResults(Bundle results) {
            if (!atual()) return;
            String texto = primeiro(results);
            escutaAtual = null;
            encerrarEscuta(null);
            if (texto == null || texto.trim().isEmpty()) {
                call.reject("Não ouvi nada", "nao_ouvi");
                return;
            }
            JSObject r = new JSObject();
            r.put("texto", texto);
            call.resolve(r);
        }

        @Override
        public void onError(int erro) {
            if (!atual()) return;
            String codigo;
            switch (erro) {
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: codigo = "sem_permissao"; break;
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: codigo = "nao_ouvi"; break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                case SpeechRecognizer.ERROR_SERVER: codigo = "sem_internet"; break;
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: codigo = "ocupado"; break;
                default: codigo = "falhou";
            }
            encerrarEscuta(codigo);
        }
    }

    private static String primeiro(Bundle b) {
        if (b == null) return null;
        ArrayList<String> lista = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return lista == null || lista.isEmpty() ? null : lista.get(0);
    }

    @PluginMethod
    public void falar(PluginCall call) {
        String texto = call.getString("texto", "");
        if (texto == null || texto.trim().isEmpty()) {
            call.resolve();
            return;
        }
        String idioma = call.getString("idioma", "pt-BR");
        principal.post(() -> {
            terminarFala();
            falaAtual = call;
            if (voz == null) {
                falaPendente = texto;
                idiomaPendente = idioma;
                voz = new TextToSpeech(getContext(), status -> principal.post(() -> {
                    vozPronta = status == TextToSpeech.SUCCESS;
                    if (!vozPronta) {
                        terminarFala();
                        return;
                    }
                    voz.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String id) {}
                        @Override public void onDone(String id) { principal.post(VozDoAssistentePlugin.this::terminarFala); }
                        @Override public void onError(String id) { principal.post(VozDoAssistentePlugin.this::terminarFala); }
                    });
                    if (falaPendente != null) {
                        String t = falaPendente;
                        falaPendente = null;
                        dizer(t, idiomaPendente);
                    }
                }));
                return;
            }
            if (!vozPronta) {
                falaPendente = texto;
                idiomaPendente = idioma;
                return;
            }
            dizer(texto, idioma);
        });
    }

    private void dizer(String texto, String idioma) {
        try {
            voz.setLanguage(Locale.forLanguageTag(idioma));
            voz.speak(texto, TextToSpeech.QUEUE_FLUSH, null, FALA);
        } catch (Exception e) {
            terminarFala();
        }
    }

    private void terminarFala() {
        PluginCall call = falaAtual;
        falaAtual = null;
        if (call != null) call.resolve();
    }

    @PluginMethod
    public void calar(PluginCall call) {
        principal.post(() -> {
            falaPendente = null;
            if (voz != null) {
                try {
                    voz.stop();
                } catch (Exception ignorado) {
                    // já calado
                }
            }
            terminarFala();
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        principal.post(() -> {
            encerrarEscuta("cancelado");
            if (voz != null) voz.stop();
            terminarFala();
        });
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        encerrarEscuta("cancelado");
        if (voz != null) {
            voz.shutdown();
            voz = null;
        }
        super.handleOnDestroy();
    }
}
