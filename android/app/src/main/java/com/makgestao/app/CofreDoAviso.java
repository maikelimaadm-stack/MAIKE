package com.makgestao.app;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * D-PROD-436 — cofre do token do aviso de tarefa (teste, Android).
 *
 * O token da sessão "Manter conectado" não fica em texto puro. Ele é cifrado com AES-256/GCM, usando uma chave que
 * vive no AndroidKeyStore (o Android guarda a chave fora do alcance do app). Nas preferências fica só uma string
 * Base64 com o IV de 12 bytes seguido do texto cifrado.
 *
 * Quem falhar ao cifrar ou decifrar não recebe o token: a entrada ruim é apagada e a leitura devolve null. Nunca
 * lança para fora: o plugin e o worker seguem sem derrubar nada.
 *
 * Versões anteriores gravavam o token em texto puro na chave "token". A leitura migra esse valor para o cifrado e
 * apaga o texto puro. Não usamos androidx.security (descontinuada): o cofre é o próprio Keystore.
 */
final class CofreDoAviso {

    /** Alias da chave AES no AndroidKeyStore. Só este cofre usa. */
    static final String ALIAS = "maike_aviso_de_tarefa_token";
    /** Chave nova das preferências: IV (12 bytes) + texto cifrado, em Base64. */
    static final String TOKEN_CIFRADO = "token_cifrado";
    /** Chave antiga, em texto puro. Só serve para migrar e apagar. */
    static final String TOKEN_LEGADO = "token";

    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMACAO = "AES/GCM/NoPadding";
    private static final int TAMANHO_IV = 12;
    private static final int TAMANHO_TAG_BITS = 128;
    private static final int TAMANHO_TAG_BYTES = TAMANHO_TAG_BITS / 8;

    private CofreDoAviso() {
    }

    /**
     * Guarda o token cifrado e tira o texto puro. Devolve false se não conseguiu cifrar; nesse caso não sobra
     * nenhum token guardado (o chamador não deve agendar a conferência).
     */
    static synchronized boolean guardar(SharedPreferences prefs, String token) {
        if (token == null || token.isEmpty()) {
            apagar(prefs);
            return false;
        }
        try {
            String cifrado = cifrar(token);
            prefs.edit().putString(TOKEN_CIFRADO, cifrado).remove(TOKEN_LEGADO).apply();
            return true;
        } catch (Throwable falha) {
            // Não conseguiu cifrar: melhor não guardar nada do que guardar em texto puro.
            apagar(prefs);
            return false;
        }
    }

    /**
     * Devolve o token guardado, ou null se não houver ou se não der para decifrar. Migra o texto puro antigo, se
     * existir, e nunca lança.
     */
    static synchronized String ler(SharedPreferences prefs) {
        try {
            String legado = prefs.getString(TOKEN_LEGADO, null);
            if (legado != null) {
                // Migração: o texto puro vira cifrado e sai das preferências, com sucesso ou não.
                boolean migrado = guardar(prefs, legado);
                return migrado ? legado : null;
            }
            String cifrado = prefs.getString(TOKEN_CIFRADO, null);
            if (cifrado == null) return null;
            String token = decifrar(cifrado);
            if (token == null || token.isEmpty()) {
                apagar(prefs);
                return null;
            }
            return token;
        } catch (Throwable falha) {
            // Entrada ruim (Base64 inválido, IV errado, chave perdida, tag inválida): apaga e segue sem sessão.
            apagar(prefs);
            return null;
        }
    }

    /** Apaga o token, cifrado ou em texto puro. A chave do Keystore fica: é só uma chave, sem dado do usuário. */
    static synchronized void apagar(SharedPreferences prefs) {
        try {
            prefs.edit().remove(TOKEN_CIFRADO).remove(TOKEN_LEGADO).apply();
        } catch (Throwable falha) {
            // Nada a fazer.
        }
    }

    private static String cifrar(String token) throws GeneralSecurityException, IOException {
        Cipher cifra = Cipher.getInstance(TRANSFORMACAO);
        // Sem IV informado, o Keystore gera um IV aleatório a cada cifragem (exigido pelo spec abaixo).
        cifra.init(Cipher.ENCRYPT_MODE, chave(true));
        byte[] iv = cifra.getIV();
        if (iv == null || iv.length != TAMANHO_IV) throw new GeneralSecurityException("IV inesperado");
        byte[] cifrado = cifra.doFinal(token.getBytes(StandardCharsets.UTF_8));
        byte[] tudo = new byte[iv.length + cifrado.length];
        System.arraycopy(iv, 0, tudo, 0, iv.length);
        System.arraycopy(cifrado, 0, tudo, iv.length, cifrado.length);
        return Base64.encodeToString(tudo, Base64.NO_WRAP);
    }

    private static String decifrar(String valor) throws GeneralSecurityException, IOException {
        byte[] tudo = Base64.decode(valor, Base64.NO_WRAP);
        // IV + pelo menos a tag: menos que isso não é dado válido.
        if (tudo.length <= TAMANHO_IV + TAMANHO_TAG_BYTES) throw new GeneralSecurityException("dado curto");
        byte[] iv = Arrays.copyOfRange(tudo, 0, TAMANHO_IV);
        byte[] cifrado = Arrays.copyOfRange(tudo, TAMANHO_IV, tudo.length);
        // Decifrar nunca cria chave nova: se a chave sumiu, o token antigo não serve mais.
        SecretKey chave = chave(false);
        if (chave == null) throw new GeneralSecurityException("chave perdida");
        Cipher cifra = Cipher.getInstance(TRANSFORMACAO);
        cifra.init(Cipher.DECRYPT_MODE, chave, new GCMParameterSpec(TAMANHO_TAG_BITS, iv));
        return new String(cifra.doFinal(cifrado), StandardCharsets.UTF_8);
    }

    /** Chave AES-256 do Keystore. Com {@code criar}, gera a chave se ela ainda não existe; sem, devolve null. */
    private static SecretKey chave(boolean criar) throws GeneralSecurityException, IOException {
        KeyStore armazem = KeyStore.getInstance(KEYSTORE);
        armazem.load(null);
        Key existente = armazem.getKey(ALIAS, null);
        if (existente instanceof SecretKey) return (SecretKey) existente;
        if (!criar) return null;
        KeyGenerator gerador = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        gerador.init(
            new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build()
        );
        return gerador.generateKey();
    }
}
