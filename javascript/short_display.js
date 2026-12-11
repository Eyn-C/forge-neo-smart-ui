/**
 * short_display.js
 * Display-only short names for the top bar VAE / text encoder dropdown (multi-value tokens and option list):
 *  - only visible text nodes are rewritten; input.value is never touched and no events are dispatched;
 *  - short names for Checkpoint come from the server-side choices labels, so they are not handled here;
 *  - characterData is not observed, so there is no self-triggering loop.
 */
(function () {
    "use strict";
    const TARGETS = ["setting_sd_modules"];
    const EXT = /\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i;

    function shortText(s) {
        if (!s) return s;
        let t = s.trim();
        t = t.replace(/\s\[[0-9a-f]{8,12}\]$/i, "");
        const slash = Math.max(t.lastIndexOf("/"), t.lastIndexOf("\\"));
        if (slash >= 0) t = t.slice(slash + 1);
        t = t.replace(EXT, "");
        return t || s;
    }

    function cleanContainer(el) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
        const nodes = [];
        let n;
        while ((n = walker.nextNode())) nodes.push(n);
        nodes.forEach((node) => {
            const p = node.parentElement;
            if (!p || p.tagName === "INPUT" || p.tagName === "TEXTAREA") return;
            if (p.closest(".token-remove")) return;
            const nv = shortText(node.nodeValue);
            if (nv !== node.nodeValue) node.nodeValue = nv;
        });
    }

    function run() {
        TARGETS.forEach((id) => {
            const el = document.getElementById(id);
            if (el) cleanContainer(el);
        });
    }

    function start() {
        let timer = null;
        const observer = new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(run, 120);
        });
        function bind() {
            let found = 0;
            TARGETS.forEach((id) => {
                const el = document.getElementById(id);
                if (el) { observer.observe(el, { childList: true, subtree: true }); found++; }
            });
            return found;
        }
        if (bind() > 0) { setTimeout(run, 300); return; }
        let tries = 0;
        const poll = setInterval(() => {
            if (bind() > 0 || ++tries > 20) clearInterval(poll);
            if (tries === 1) setTimeout(run, 300);
        }, 500);
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else if (document.body) start();
    else window.addEventListener("load", start);
})();