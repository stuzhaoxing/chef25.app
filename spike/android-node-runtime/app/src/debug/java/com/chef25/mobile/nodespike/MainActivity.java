package com.chef25.mobile.nodespike;

import android.webkit.WebView;

import org.json.JSONArray;

public final class MainActivity extends TavernActivity {
    private boolean automationStarted;

    @Override
    protected void onTavernPageLoaded(WebView tavernWebView) {
        String message = getIntent().getStringExtra("CHEF25_UI_TEST_MESSAGE");
        if (message == null || message.isEmpty() || automationStarted) {
            return;
        }
        automationStarted = true;

        String apiURL = getIntent().getStringExtra("CHEF25_UI_TEST_API_URL");
        String model = getIntent().getStringExtra("CHEF25_UI_TEST_MODEL");
        JSONArray values = new JSONArray()
            .put(message)
            .put(apiURL == null ? "" : apiURL)
            .put(model == null ? "" : model);

        String script =
            "(async () => {"
                + "const [text, apiURL, model] = " + values + ";"
                + "const log = value => console.log('[Chef25 automation] ' + value);"
                + "const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));"
                + "const waitFor = async (predicate, timeout, label) => {"
                + "const started = Date.now();"
                + "while (!predicate()) {"
                + "if (Date.now() - started > timeout) throw new Error('Timed out: ' + label);"
                + "await sleep(250);"
                + "}"
                + "};"
                + "let onboardingDismissed = false;"
                + "const onboardingTimer = setInterval(() => {"
                + "const popup = Array.from(document.querySelectorAll('.popup'))"
                + ".find(element => element.querySelector('.onboarding'));"
                + "if (!popup) return;"
                + "const button = popup.querySelector('.popup-button-ok');"
                + "if (button) {"
                + "button.click();"
                + "onboardingDismissed = true;"
                + "clearInterval(onboardingTimer);"
                + "log('onboarding dismissed');"
                + "}"
                + "}, 250);"
                + "await waitFor(() => window.jQuery && "
                + "document.querySelector('#main_api') && "
                + "document.querySelector('#send_textarea'), 40000, 'UI controls');"
                + "clearInterval(onboardingTimer);"
                + "if (apiURL) {"
                + "const jq = window.jQuery;"
                + "jq('#main_api').val('openai').trigger('change');"
                + "await sleep(500);"
                + "jq('#chat_completion_source').val('custom').trigger('change');"
                + "await sleep(500);"
                + "jq('#custom_api_url_text').val(apiURL).trigger('input');"
                + "jq('#custom_model_id')"
                + ".val(model || 'chef25-local-fake').trigger('input');"
                + "jq('#api_key_custom').val('').trigger('input');"
                + "await sleep(1000);"
                + "const openai = await import(document.location.origin + '/scripts/openai.js');"
                + "const st = await import(document.location.origin + '/script.js');"
                + "if (st.main_api !== 'openai') "
                + "throw new Error('Main API did not switch to openai');"
                + "if (openai.oai_settings.chat_completion_source !== 'custom') "
                + "throw new Error('Chat completion source did not switch to custom');"
                + "if (openai.oai_settings.custom_url !== apiURL) "
                + "throw new Error('Custom API URL was not applied');"
                + "log('custom API configured: ' + apiURL + ' / ' + model);"
                + "}"
                + "await waitFor(() => "
                + "document.querySelector('#send_textarea') && "
                + "document.querySelector('#send_but'), 10000, 'send controls');"
                + "const textarea = document.querySelector('#send_textarea');"
                + "textarea.focus();"
                + "textarea.value = text;"
                + "textarea.dispatchEvent(new InputEvent('input', {"
                + "bubbles: true, inputType: 'insertText', data: text"
                + "}));"
                + "await sleep(500);"
                + "const sendButton = document.querySelector('#send_but');"
                + "sendButton.click();"
                + "log('message submitted: ' + text);"
                + "})().catch(error => console.error('[Chef25 automation]', error));";

        tavernWebView.evaluateJavascript(script, null);
    }
}
