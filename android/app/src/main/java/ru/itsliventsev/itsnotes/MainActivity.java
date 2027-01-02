package ru.itsliventsev.itsnotes;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Оболочка Capacitor с защитой приватности:
 *  - FLAG_SECURE запрещает скриншоты и превью окна в списке недавних;
 *  - onPause/onResume шлют web-слою события жизненного цикла (itsnotes:lifecycle),
 *    по которым JS блокирует приложение (app-lock) / учитывает время в фоне;
 *  - ACTION_SEND (text/*) передаётся в web: на холодном старте web забирает пейлоад
 *    через window.itsnotesNative.takeShare(), на тёплом — приходит событие itsnotes:share.
 *
 * Контракт с web (см. src/core/platform.ts: NATIVE_SHARE_EVENT, NATIVE_LIFECYCLE_EVENT):
 *   window.addEventListener('itsnotes:share', e => e.detail // { title?, text })
 *   window.addEventListener('itsnotes:lifecycle', e => e.detail // { event: 'pause'|'resume', at, awayMs })
 *   const pending = window.itsnotesNative?.takeShare?.(); // JSON-строка { title?, text } или null
 */
public class MainActivity extends BridgeActivity {

    private static final String SHARE_EVENT = "itsnotes:share";
    private static final String LIFECYCLE_EVENT = "itsnotes:lifecycle";

    /** Отложенный шаринг для холодного старта (JSON { title?, text }); читается/чистится takeShare(). */
    private volatile String pendingShareJson = null;
    /** Момент ухода приложения в фон (мс), 0 — приложение на переднем плане. */
    private long backgroundedAt = 0L;

    /** JS-мост для однократного получения отложенного шаринга. */
    public final class ShareBridge {
        @JavascriptInterface
        public String takeShare() {
            synchronized (MainActivity.this) {
                String out = pendingShareJson;
                pendingShareJson = null;
                return out;
            }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        applySecureFlag();
        installNativeBridge();
        // Холодный старт по шарингу: страница ещё не загружена — копим пейлоад до takeShare().
        captureShareIntent(getIntent(), false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // Тёплый старт (launchMode=singleTask): web уже загружен — доставляем событием.
        captureShareIntent(intent, true);
    }

    @Override
    public void onPause() {
        backgroundedAt = System.currentTimeMillis();
        dispatchLifecycle("pause", backgroundedAt, 0L);
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        applySecureFlag();
        long now = System.currentTimeMillis();
        long away = backgroundedAt > 0L ? Math.max(0L, now - backgroundedAt) : 0L;
        backgroundedAt = 0L;
        dispatchLifecycle("resume", now, away);
    }

    /** FLAG_SECURE: запрет скриншотов и превью в списке недавних. */
    private void applySecureFlag() {
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );
    }

    private void installNativeBridge() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.addJavascriptInterface(new ShareBridge(), "itsnotesNative");
    }

    /**
     * Извлекает текст из ACTION_SEND (text/*).
     * @param deliverNow true — web загружен, шлём событие; false — складываем в pendingShareJson.
     */
    private void captureShareIntent(Intent intent, boolean deliverNow) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String type = intent.getType();
        if (type == null || !type.startsWith("text/")) return;
        CharSequence textExtra = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (textExtra == null) return;
        String text = textExtra.toString().trim();
        if (text.isEmpty()) return;
        CharSequence subjectExtra = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
        String title = subjectExtra != null ? subjectExtra.toString().trim() : "";

        JSONObject payload = new JSONObject();
        String json;
        try {
            payload.put("text", text);
            if (!title.isEmpty()) payload.put("title", title);
            json = payload.toString();
        } catch (JSONException ignored) {
            return;
        }

        if (deliverNow && dispatchShare(json)) {
            synchronized (this) {
                pendingShareJson = null;
            }
            return;
        }
        synchronized (this) {
            pendingShareJson = json;
        }
    }

    private boolean dispatchShare(String json) {
        WebView webView = webViewOrNull();
        if (webView == null) return false;
        final String js = "window.dispatchEvent(new CustomEvent(" + jsString(SHARE_EVENT)
            + ",{detail:JSON.parse(" + jsString(json) + ")}));";
        webView.post(new Runnable() {
            @Override
            public void run() {
                try {
                    webView.evaluateJavascript(js, null);
                } catch (Throwable ignored) {
                    // webview уже уничтожен — не роняем приложение
                }
            }
        });
        return true;
    }

    private void dispatchLifecycle(String name, long at, long awayMs) {
        WebView webView = webViewOrNull();
        if (webView == null) return;
        JSONObject detail = new JSONObject();
        try {
            detail.put("event", name);
            detail.put("at", at);
            detail.put("awayMs", awayMs);
        } catch (JSONException ignored) {
            return;
        }
        final String js = "window.dispatchEvent(new CustomEvent(" + jsString(LIFECYCLE_EVENT)
            + ",{detail:JSON.parse(" + jsString(detail.toString()) + ")}));";
        webView.post(new Runnable() {
            @Override
            public void run() {
                try {
                    webView.evaluateJavascript(js, null);
                } catch (Throwable ignored) {
                    // webview уже уничтожен
                }
            }
        });
    }

    /**
     * Сериализует строку в безопасный JS-литерал через org.json (кавычки, слэши,
     * управляющие символы) и дополнительно экранирует U+2028/U+2029: в JSON они
     * допустимы как есть, но ломают JS-строку до ES2019.
     */
    private static String jsString(String value) {
        return JSONObject.quote(value)
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029");
    }

    private WebView webViewOrNull() {
        if (getBridge() == null) return null;
        return getBridge().getWebView();
    }
}
