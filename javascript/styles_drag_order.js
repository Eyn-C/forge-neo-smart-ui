/**
 * styles_drag_order.js
 * Drag to reorder style tokens: native HTML5 drag and drop; on drop a hidden button is triggered
 * and the server writes the new order back into the real Gradio dropdown value
 * (so the displayed order and the applied order match).
 * The DOM is never moved manually; a click (no movement) still deselects the token natively.
 * The submit channel is also reused by the "P/N Prompt" token: a payload of "" means
 * nothing is pending, while "[]" means an explicit clear. The two are not interchangeable.
 */
(function () {
    "use strict";

    let dragState = null; // {tab, name}
    let pending = null;   // {tab, order}

    function app() { return (typeof gradioApp === "function") ? gradioApp() : document; }

    function tokensOf(tab) {
        const dd = app().querySelector("#" + tab + "_styles");
        return dd ? Array.from(dd.querySelectorAll(".token")) : [];
    }

    function tokenName(token) {
        const span = token.querySelector("span");
        return span ? span.textContent.trim() : "";
    }

    function clearIndicators() {
        app().querySelectorAll(".token.styles-drop-before, .token.styles-drop-after")
            .forEach((el) => el.classList.remove("styles-drop-before", "styles-drop-after"));
    }

    // Hidden button _js callback: returns the pending order as JSON, otherwise an empty string
    // so the server ignores the call. "" (nothing pending) and "[]" (explicit clear) must be
    // kept distinct, otherwise the last token can never be removed.
    window.stylesDragOrderPayload = function (tab) {
        if (pending && pending.tab === tab) {
            const order = pending.order;
            pending = null;
            return [JSON.stringify(order)];
        }
        return [""];
    };

    // Submit channel reused by other scripts (the "P/N Prompt" token)
    window.stylesDragOrderSubmit = function (tab, order) {
        if (!Array.isArray(order)) return;
        pending = { tab: tab, order: order.slice() };
        const btn = app().querySelector("#" + tab + "_styles_reorder_btn");
        if (btn) btn.dispatchEvent(new Event("click"));
    };

    function onDragStart(e) {
        const token = e.currentTarget;
        const tab = token.closest("#txt2img_styles") ? "txt2img"
            : token.closest("#img2img_styles") ? "img2img" : null;
        if (!tab) return;
        dragState = { tab: tab, name: tokenName(token) };
        token.classList.add("styles-dragging");
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setData("text/plain", dragState.name); } catch (err) { /* IE fallback */ }
    }

    function onDragEnd(e) {
        e.currentTarget.classList.remove("styles-dragging");
        clearIndicators();
        dragState = null;
    }

    function onDragOver(e) {
        if (!dragState) return;
        const token = e.currentTarget;
        const tab = token.closest("#txt2img_styles") ? "txt2img"
            : token.closest("#img2img_styles") ? "img2img" : null;
        if (tab !== dragState.tab || tokenName(token) === dragState.name) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const rect = token.getBoundingClientRect();
        const before = (e.clientX - rect.left) < rect.width / 2;
        clearIndicators();
        token.classList.add(before ? "styles-drop-before" : "styles-drop-after");
    }

    function onDrop(e) {
        if (!dragState) return;
        const token = e.currentTarget;
        const tab = token.closest("#txt2img_styles") ? "txt2img"
            : token.closest("#img2img_styles") ? "img2img" : null;
        if (tab !== dragState.tab) return;
        e.preventDefault();
        const targetName = tokenName(token);
        if (!targetName || targetName === dragState.name) { clearIndicators(); return; }

        const rect = token.getBoundingClientRect();
        const before = (e.clientX - rect.left) < rect.width / 2;

        const order = tokensOf(tab).map(tokenName).filter(Boolean);
        const from = order.indexOf(dragState.name);
        if (from < 0) { clearIndicators(); return; }
        order.splice(from, 1);
        let to = order.indexOf(targetName);
        if (to < 0) { clearIndicators(); return; }
        if (!before) to += 1;
        order.splice(to, 0, dragState.name);

        clearIndicators();
        window.stylesDragOrderSubmit(tab, order);
        dragState = null;
    }

    function bind() {
        ["txt2img", "img2img"].forEach((tab) => {
            tokensOf(tab).forEach((token) => {
                if (token.dataset.dragBound) return;
                token.dataset.dragBound = "1";
                token.setAttribute("draggable", "true");
                token.addEventListener("dragstart", onDragStart);
                token.addEventListener("dragend", onDragEnd);
                token.addEventListener("dragover", onDragOver);
                token.addEventListener("drop", onDrop);
            });
        });
    }

    function start() {
        bind();
        // Tokens are rendered dynamically by Svelte, so observe the subtree of both dropdowns and rebind events
        ["txt2img_styles", "img2img_styles"].forEach((id) => {
            const el = app().querySelector("#" + id);
            if (!el) return;
            const observer = new MutationObserver(() => bind());
            observer.observe(el, { childList: true, subtree: true });
        });
    }

    if (typeof onUiLoaded === "function") onUiLoaded(start);
    else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();