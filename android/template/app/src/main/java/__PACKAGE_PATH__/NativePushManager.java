package __PACKAGE_ID__;

import android.content.Context;
import android.content.res.Resources;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

import org.json.JSONObject;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
Native FCM configuration, credential generation and notification decryption.

Firebase is configured from rendered resource values rather than a mandatory
google-services.json, so a deployment without native push still builds. The
wire format matches the engine's `push-fcm.ts`: P-256 ECDH, HKDF-SHA256 with
the subscription's auth salt and the app's public point as info, then
AES-256-GCM.
*/
final class NativePushManager {
    private static final String NATIVE_PUSH_INFO = "Pigeongram Native Push v1\0";

    private NativePushManager() {}

    static boolean isConfigured(Context context) {
        Resources resources = context.getResources();
        return resources.getBoolean(R.bool.native_push_configured)
                && !resources.getString(R.string.native_push_application_id).isEmpty()
                && !resources.getString(R.string.native_push_api_key).isEmpty()
                && !resources.getString(R.string.native_push_project_id).isEmpty()
                && !resources.getString(R.string.native_push_sender_id).isEmpty();
    }

    static synchronized boolean ensureFirebase(Context context) {
        if (!FirebaseApp.getApps(context).isEmpty()) {
            return true;
        }
        if (!isConfigured(context)) {
            return false;
        }
        Resources resources = context.getResources();
        try {
            FirebaseOptions options = new FirebaseOptions.Builder()
                    .setApplicationId(resources.getString(R.string.native_push_application_id))
                    .setApiKey(resources.getString(R.string.native_push_api_key))
                    .setProjectId(resources.getString(R.string.native_push_project_id))
                    .setGcmSenderId(resources.getString(R.string.native_push_sender_id))
                    .build();
            FirebaseApp.initializeApp(context, options);
            return !FirebaseApp.getApps(context).isEmpty();
        } catch (RuntimeException error) {
            return false;
        }
    }

    static JSONObject credentials(Context context, String token, String previousEndpoint) throws Exception {
        NativePushStore.ensureKeys(context);
        JSONObject credentials = new JSONObject();
        credentials.put("token", token);
        credentials.put("publicKey", NativePushStore.publicKey(context));
        credentials.put("auth", NativePushStore.authEncoded(context));
        if (previousEndpoint == null || previousEndpoint.isEmpty()) {
            credentials.put("previousEndpoint", JSONObject.NULL);
        } else {
            credentials.put("previousEndpoint", previousEndpoint);
        }
        return credentials;
    }

    static void onTokenRefresh(Context context, String token) {
        if (token == null || token.isEmpty()) {
            return;
        }
        NativePushStore.setToken(context, token);
        if (NativePushStore.isEnabled(context)) {
            ShellBridge.notifyTokenRotated();
        }
    }

    /** Decrypts one FCM data envelope; malformed or stale ciphertext is dropped. */
    @SuppressWarnings("PMD.AvoidCatchingGenericException")
    static JSONObject decryptPayload(Context context, String envelopeJson) {
        try {
            JSONObject envelope = new JSONObject(envelopeJson);
            if (envelope.optInt("v") != 1) {
                return null;
            }
            byte[] ephemeral = NativePushStore.decodeBase64Url(envelope.getString("ephemeral"));
            byte[] iv = NativePushStore.decodeBase64Url(envelope.getString("iv"));
            byte[] ciphertext = NativePushStore.decodeBase64Url(envelope.getString("ciphertext"));
            if (ephemeral.length != 65 || ephemeral[0] != 4 || iv.length != 12 || ciphertext.length < 16) {
                return null;
            }
            byte[] appPublic = NativePushStore.publicKeyRaw(context);
            byte[] auth = NativePushStore.auth(context);
            if (appPublic.length != 65 || auth == null || auth.length != 16) {
                return null;
            }

            AlgorithmParameters parameters = AlgorithmParameters.getInstance("EC");
            parameters.init(new ECGenParameterSpec("secp256r1"));
            ECParameterSpec ecParameters = parameters.getParameterSpec(ECParameterSpec.class);
            BigInteger x = new BigInteger(1, Arrays.copyOfRange(ephemeral, 1, 33));
            BigInteger y = new BigInteger(1, Arrays.copyOfRange(ephemeral, 33, 65));
            PublicKey ephemeralKey = KeyFactory.getInstance("EC")
                    .generatePublic(new ECPublicKeySpec(new ECPoint(x, y), ecParameters));
            PrivateKey privateKey = NativePushStore.privateKey(context);

            KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
            agreement.init(privateKey);
            agreement.doPhase(ephemeralKey, true);
            byte[] sharedSecret = agreement.generateSecret();

            byte[] info = concat(NATIVE_PUSH_INFO.getBytes(StandardCharsets.UTF_8), appPublic);
            byte[] key = hkdfSha256(sharedSecret, auth, info);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
            byte[] plaintext = cipher.doFinal(ciphertext);
            return new JSONObject(new String(plaintext, StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return null;
        }
    }

    private static byte[] concat(byte[] left, byte[] right) {
        byte[] combined = new byte[left.length + right.length];
        System.arraycopy(left, 0, combined, 0, left.length);
        System.arraycopy(right, 0, combined, left.length, right.length);
        return combined;
    }

    private static byte[] hkdfSha256(byte[] inputKey, byte[] salt, byte[] info) throws GeneralSecurityException {
        byte[] pseudoRandom = hmacSha256(salt, inputKey);
        byte[] expandInput = Arrays.copyOf(info, info.length + 1);
        expandInput[info.length] = 1;
        return hmacSha256(pseudoRandom, expandInput);
    }

    private static byte[] hmacSha256(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }
}
