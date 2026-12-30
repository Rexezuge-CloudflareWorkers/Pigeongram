package __PACKAGE_ID__;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import java.math.BigInteger;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.PKCS8EncodedKeySpec;

/**
The app-private native push identity: the generated P-256 key pair, its
HKDF salt and the latest FCM registration token.

The private key stays in this app's sandboxed SharedPreferences (backup is
disabled) because Android's KeyStore EC key agreement is not available on the
shell's API 24 floor. Only the public point and the salt ever cross the
bridge to the engine; the private key never leaves the WebView's host app.
*/
final class NativePushStore {
    private static final String PREFS = "pigeongram_native_push";
    private static final String KEY_PRIVATE = "private_key";
    private static final String KEY_PUBLIC = "public_key";
    private static final String KEY_AUTH = "auth";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_ENDPOINT = "registered_endpoint";
    private static final String KEY_TOKEN = "fcm_token";

    private NativePushStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized void ensureKeys(Context context) throws GeneralSecurityException {
        SharedPreferences preferences = prefs(context);
        if (!preferences.getString(KEY_PRIVATE, "").isEmpty()
                && !preferences.getString(KEY_PUBLIC, "").isEmpty()
                && !preferences.getString(KEY_AUTH, "").isEmpty()) {
            return;
        }
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"), new SecureRandom());
        KeyPair pair = generator.generateKeyPair();
        if (!(pair.getPublic() instanceof ECPublicKey)) {
            throw new GeneralSecurityException("EC key generator returned a non-EC public key");
        }
        ECPoint point = ((ECPublicKey) pair.getPublic()).getW();
        byte[] raw = new byte[65];
        raw[0] = 4;
        writeFixed32(point.getAffineX(), raw, 1);
        writeFixed32(point.getAffineY(), raw, 33);
        byte[] auth = new byte[16];
        new SecureRandom().nextBytes(auth);
        boolean written = preferences.edit()
                .putString(KEY_PRIVATE, Base64.encodeToString(pair.getPrivate().getEncoded(), Base64.NO_WRAP))
                .putString(KEY_PUBLIC, encodeBase64Url(raw))
                .putString(KEY_AUTH, encodeBase64Url(auth))
                .remove(KEY_ENDPOINT)
                .commit();
        if (!written) {
            throw new GeneralSecurityException("Could not persist native push keys");
        }
    }

    private static void writeFixed32(BigInteger value, byte[] target, int offset) throws GeneralSecurityException {
        byte[] bytes = value.toByteArray();
        int start = bytes.length == 33 && bytes[0] == 0 ? 1 : 0;
        int length = bytes.length - start;
        if (length > 32) {
            throw new GeneralSecurityException("P-256 coordinate is too large");
        }
        System.arraycopy(bytes, start, target, offset + 32 - length, length);
    }

    static String encodeBase64Url(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    static byte[] decodeBase64Url(String value) {
        String padded = value;
        while (padded.length() % 4 != 0) {
            padded += "=";
        }
        return Base64.decode(padded, Base64.URL_SAFE | Base64.NO_WRAP);
    }

    static PrivateKey privateKey(Context context) throws GeneralSecurityException {
        String encoded = prefs(context).getString(KEY_PRIVATE, "");
        if (encoded.isEmpty()) {
            throw new GeneralSecurityException("Native push key is missing");
        }
        byte[] der = Base64.decode(encoded, Base64.NO_WRAP);
        return java.security.KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(der));
    }

    static byte[] publicKeyRaw(Context context) throws GeneralSecurityException {
        String encoded = prefs(context).getString(KEY_PUBLIC, "");
        if (encoded.isEmpty()) {
            throw new GeneralSecurityException("Native push public key is missing");
        }
        return decodeBase64Url(encoded);
    }

    static byte[] auth(Context context) {
        String encoded = prefs(context).getString(KEY_AUTH, "");
        if (encoded.isEmpty()) {
            return null;
        }
        return decodeBase64Url(encoded);
    }

    static String publicKey(Context context) {
        return prefs(context).getString(KEY_PUBLIC, "");
    }

    static String authEncoded(Context context) {
        return prefs(context).getString(KEY_AUTH, "");
    }

    static boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    static void setEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    static String registeredEndpoint(Context context) {
        return prefs(context).getString(KEY_ENDPOINT, "");
    }

    static void setRegisteredEndpoint(Context context, String endpoint) {
        prefs(context).edit().putString(KEY_ENDPOINT, endpoint == null ? "" : endpoint).apply();
    }

    static String token(Context context) {
        return prefs(context).getString(KEY_TOKEN, "");
    }

    static void setToken(Context context, String token) {
        prefs(context).edit().putString(KEY_TOKEN, token == null ? "" : token).apply();
    }
}
