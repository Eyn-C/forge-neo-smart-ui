/**
 * prompt_token.js
 * Automatic management of the "P/N Prompt" token:
 *  - if either the positive or the negative prompt is non-empty, make sure the virtual token is in
 *    the selected list (first position by default); if both are empty, remove it;
 *  - reuses the drag-sorting hidden button write-back channel, so the real value stays in sync;
 *  - appearance: a square showing only the letter P, no prompt text and no hover tooltip;
 *  - works with the "clear prompt" button: that button is served by the server writing the textarea
 *    value back, which does not fire an input event, so delayed re-checks after the click plus a
 *    low-frequency poll are used as a safety net.
 * The virtual token name is kept in the hidden native span, so drag-sorting still reads it fine.
 */
(function () {
    "use strict";
    const VIRTUAL_NAME = "\u2b1b P/N Prompt";
    const TABS = ["txt2img", "img2img"];
    const POLL_MS = 700;
    const CLEAR_CHECK_DELAYS = [200, 500, 900, 1500];

    const lastAny = {};

    function app() { return (typeof gradioApp === "function") ? gradioApp() : document; }

    function promptText(tab) {
        const pos = app().querySelector("#" + tab + "_prompt textarea");
        const neg = app().querySelector("#" + tab + "_neg_prompt textarea");
        const p = pos ? pos.value.trim() : "";
        const n = neg ? neg.value.trim() : "";
        return { pos: p, neg: n, any: !!(p || n) };
    }

    function tokenName(token) {
        const span = token.querySelector("span");
        return span ? span.textContent.trim() : "";
    }

    function currentOrder(tab) {
        const dd = app().querySelector("#" + tab + "_styles");
        if (!dd) return [];
        return Array.from(dd.querySelectorAll(".token")).map(tokenName).filter(Boolean);
    }

    function submit(tab, order) {
        if (typeof window.stylesDragOrderSubmit === "function") {
            window.stylesDragOrderSubmit(tab, order);
        }
    }

    function markTokens(tab) {
        const dd = app().querySelector("#" + tab + "_styles");
        if (!dd) return;
        dd.querySelectorAll(".token").forEach((token) => {
            if (tokenName(token) === VIRTUAL_NAME) {
                token.classList.add("prompt-token");
                if (token.title) token.title = "";
            } else {
                token.classList.remove("prompt-token");
            }
        });
    }

    function syncVirtual(tab) {
        const t = promptText(tab);
        lastAny[tab] = t.any;
        const order = currentOrder(tab);
        const has = order.indexOf(VIRTUAL_NAME) >= 0;
        if (t.any && !has) {
            submit(tab, [VIRTUAL_NAME].concat(order));
        } else if (!t.any && has) {
            submit(tab, order.filter((n) => n !== VIRTUAL_NAME));
        }
        markTokens(tab);
    }

    function poll(tab) {
        const t = promptText(tab);
        if (lastAny[tab] !== t.any) {
            syncVirtual(tab);
        }
    }

    function bindInputs(tab) {
        ["_prompt", "_neg_prompt"].forEach((suffix) => {
            const ta = app().querySelector("#" + tab + suffix + " textarea");
            if (!ta || ta.dataset.promptTokenBound) return;
            ta.dataset.promptTokenBound = "1";
            let timer = null;
            ta.addEventListener("input", () => {
                clearTimeout(timer);
                timer = setTimeout(() => syncVirtual(tab), 300);
            });
        });
    }

    // The "clear prompt" button writes back from the server, so the value change fires no input event:
    // re-check a few times after the click
    function bindClearButton(tab) {
        const btn = app().querySelector("#" + tab + "_clear_prompt");
        if (!btn || btn.dataset.promptTokenClear) return;
        btn.dataset.promptTokenClear = "1";
        btn.addEventListener("click", () => {
            CLEAR_CHECK_DELAYS.forEach((ms) => setTimeout(() => syncVirtual(tab), ms));
        });
    }

    function start() {
        TABS.forEach((tab) => {
            bindInputs(tab);
            bindClearButton(tab);
            syncVirtual(tab);
            const dd = app().querySelector("#" + tab + "_styles");
            if (dd) {
                // Re-apply the marker after Svelte re-renders; no synchronous submit here, to avoid a feedback loop
                const observer = new MutationObserver(() => markTokens(tab));
                observer.observe(dd, { childList: true, subtree: true });
            }
        });
        // Safety net: also sync when the prompt is changed by other means (clear button, parameter recall, etc.)
        setInterval(() => TABS.forEach(poll), POLL_MS);
    }

    if (typeof onUiLoaded === "function") onUiLoaded(start);
    else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();