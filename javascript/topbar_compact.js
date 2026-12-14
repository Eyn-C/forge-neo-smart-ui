/**
 * topbar_compact.js
 *
 * Makes the three Quick Settings dropdowns on the top bar as narrow as their content, and drops the
 * controls that only reserve space:
 *
 *  - UI Preset / Checkpoint: the box width follows the selected label. The label is measured off
 *    screen and handed to CSS as a custom property (--smart-ui-w), so every width rule stays in CSS.
 *  - VAE / Text Encoder: the trailing filter input and both clear buttons (per-token and the big
 *    clear-all) are gone, the dropdown arrow moves inline into their place, and clicking a selected
 *    token removes it. The box is sized by the tokens alone, with a 150px floor for the empty case,
 *    and its width never changes when the list opens. File extensions are hidden from the tokens
 *    and the options, which is a display-only rewrite: the values Gradio holds keep them.
 *
 *  - UI Preset list: it keeps its own width, taken from its widest option, because preset names
 *    differ wildly in length and a list squeezed to a short box cuts options off mid-word. Width
 *    is measured off the rendered options and handed to CSS as --smart-ui-list-w.
 *
 * Untouched on purpose:
 *  - the Checkpoint and VAE lists: Gradio writes their width from the box when they open, and
 *    `min-width: fit-content` is enough for their near-uniform names.
 *  - the component values: nothing here writes input.value or dispatches change events. The token
 *    removal re-uses the hidden button Gradio itself renders, which keeps its own event path.
 *
 * Remove this file and the injected <style> with it to get the stock layout back.
 */
(function () {
    "use strict";

    const STYLE_ID = "smart-ui-topbar-compact";
    const WIDTH_VAR = "--smart-ui-w";
    const LIST_VAR = "--smart-ui-list-w";
    const PAD = 18;      // input right padding (14px) plus a little air before the arrow
    const FLOOR = 56;    // px: keeps an empty box clickable instead of collapsing to a sliver
    const BURSTS = [80, 300, 800, 1600];   // re-measure delays after a click: selections arrive async

    const BOXES = ["forge_ui_preset", "setting_sd_model_checkpoint"];
    const LISTS = ["forge_ui_preset"];   // lists that must not inherit the box width

    const CSS = `
#quicksettings #forge_ui_preset input { width: var(${WIDTH_VAR}, 12em) !important; }
#quicksettings #setting_sd_model_checkpoint input { width: var(${WIDTH_VAR}, 24vw) !important; }

/* The preset list is sized by its widest option, not by the box, so long preset names stay whole.
   Gradio also writes the box width inline on every option, which would leave the hover highlight
   short of the text once the list is wider than the box. */
#quicksettings #forge_ui_preset ul.options { width: var(${LIST_VAR}, 12em) !important; }
#quicksettings #forge_ui_preset ul.options li { width: auto !important; }

#quicksettings #setting_sd_modules { min-width: 150px !important; }

#quicksettings #setting_sd_modules input {
    width: 0 !important;
    min-width: 0 !important;
    flex: 0 0 auto !important;
    padding: 0 !important;
    margin: 0 !important;
    border: 0 !important;
}

/* per-token X and the big clear-all X: the token itself is the button now */
#quicksettings #setting_sd_modules .token-remove { display: none !important; }
#quicksettings #setting_sd_modules .token { cursor: pointer; }

/* The box is sized by the tokens alone; the arrow area takes whatever room the 150px minimum leaves
   over, so the arrow sits at the right edge of an empty box and the width never changes on focus. */
#quicksettings #setting_sd_modules .wrap-inner { width: 100% !important; }
#quicksettings #setting_sd_modules .secondary-wrap { flex: 1 1 auto !important; min-width: 0 !important; }
#quicksettings #setting_sd_modules .icon-wrap {
    position: static !important;
    transform: none !important;
    top: auto !important;
    right: auto !important;
    flex: 0 0 20px !important;
    margin-left: auto !important;
    pointer-events: auto !important;
    cursor: pointer;
}
#quicksettings #setting_sd_modules .icon-wrap:hover { opacity: 0.6; }
`;

    let started = false;
    let ruler = null;
    let timers = [];
    const lastValue = {};

    function textWidth(text, like) {
        if (!ruler) {
            ruler = document.createElement("span");
            ruler.setAttribute("aria-hidden", "true");
            ruler.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;" +
                "white-space:pre;pointer-events:none;";
            document.body.appendChild(ruler);
        }
        const cs = getComputedStyle(like);
        ruler.style.fontFamily = cs.fontFamily;
        ruler.style.fontSize = cs.fontSize;
        ruler.style.fontWeight = cs.fontWeight;
        ruler.style.fontStyle = cs.fontStyle;
        ruler.style.letterSpacing = cs.letterSpacing;
        ruler.textContent = text;
        return ruler.getBoundingClientRect().width;
    }

    function fitBox(id) {
        const root = document.getElementById(id);
        const input = root && root.querySelector("input");
        if (!input) return false;
        // A list is open: the field holds the filter text, and resizing now would make it jump
        if (input.getAttribute("aria-expanded") === "true") return true;

        const text = (input.value || "").trim();
        const width = Math.max(FLOOR, Math.ceil(text ? textWidth(text, input) + PAD : 0));
        if (root.dataset.smartWidth !== String(width)) {
            root.dataset.smartWidth = String(width);
            root.style.setProperty(WIDTH_VAR, width + "px");
        }
        return true;
    }

    function fitAll() {
        BOXES.forEach(fitBox);
    }

    // Width of the widest rendered option, read off the live list while it is open. Gradio keeps
    // every option laid out at full length (the clipping is visual only), so a range over an
    // option's contents reports what the list needs. Only the text is measured, never the option
    // box, so widening the box cannot feed back into the next measurement.
    function fitList(id) {
        const root = document.getElementById(id);
        const list = root && root.querySelector("ul.options");
        if (!list || list.getClientRects().length === 0) return;   // closed: nothing to measure

        let widest = 0;
        list.querySelectorAll("li").forEach((item) => {
            const range = document.createRange();
            range.selectNodeContents(item);
            const text = range.getBoundingClientRect();
            if (!text.width) return;
            const need = text.left - item.getBoundingClientRect().left + text.width;
            if (need > widest) widest = need;
        });
        if (!widest) return;

        const cs = getComputedStyle(list);
        const frame = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
        const bar = Math.max(0, list.offsetWidth - list.clientWidth);      // classic scrollbars
        const box = root.getBoundingClientRect().width;                    // never narrower than the box
        const room = window.innerWidth - list.getBoundingClientRect().left - 8;
        const width = Math.ceil(Math.max(box, Math.min(widest + frame + bar + 2, room)));
        if (root.dataset.smartListW !== String(width)) {
            root.dataset.smartListW = String(width);
            root.style.setProperty(LIST_VAR, width + "px");
        }
    }

    function fitLists() {
        LISTS.forEach(fitList);
    }

    function burst() {
        timers.forEach(clearTimeout);
        timers = BURSTS.map((delay) => setTimeout(fitAll, delay));
    }

    // The filter field is zero-width, so focus would silently swallow keystrokes after the list is
    // gone; hand focus back once the list has really closed (never while it is open, that is filter).
    function listOpen(root) {
        const list = root.querySelector("ul.options");
        return !!list && list.getClientRects().length > 0;
    }

    function releaseFocus() {
        const root = document.getElementById("setting_sd_modules");
        const input = root && root.querySelector("input");
        if (!input || document.activeElement !== input) return;
        if (!listOpen(root)) input.blur();
    }

    function bindBoxes() {
        BOXES.forEach((id) => {
            const root = document.getElementById(id);
            const input = root && root.querySelector("input");
            if (!input || input.dataset.smartBound === "1") return;
            input.dataset.smartBound = "1";
            input.addEventListener("input", fitAll);
            input.addEventListener("change", fitAll);
            // aria-expanded flips on open/close: a closed list is a reliable moment to re-measure
            // the box, and the open one is the only moment the list can be measured
            new MutationObserver(() => {
                fitAll();
                fitLists();                                        // usually visible already here
                requestAnimationFrame(fitLists);                   // in case the list shows a frame later
            }).observe(input, { attributes: true, attributeFilter: ["aria-expanded"] });
        });
    }

    // Forge builds the VAE / Text Encoder options from the file names themselves, so the extension
    // is part of the value it sends back. Hiding it is therefore a text rewrite, not a value change:
    // only what is drawn loses it. The extensions are the ones Forge scans for.
    const EXT_RE = /\.(?:ckpt|pt|pth|bin|safetensors|sft|gguf)(?=\s*$)/i;

    function stripExtensions() {
        const root = document.getElementById("setting_sd_modules");
        if (!root) return;
        root.querySelectorAll(".token, ul.options li").forEach((box) => {
            const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                const next = node.nodeValue.replace(EXT_RE, "");
                if (next !== node.nodeValue) node.nodeValue = next;
            }
        });
    }

    function bindModules() {
        const root = document.getElementById("setting_sd_modules");
        if (!root) return false;
        const arrow = root.querySelector(".icon-wrap");
        if (arrow && arrow.dataset.smartBound !== "1") {
            arrow.dataset.smartBound = "1";
            arrow.addEventListener("click", (event) => {
                // The filter input is zero-width, so it cannot be clicked directly; focusing it is what
                // opens the list, and Gradio handles the rest natively.
                event.preventDefault();
                const input = root.querySelector("input");
                if (input) input.focus();
            });
        }

        const wrap = root.querySelector(".wrap-inner");
        if (wrap && wrap.dataset.smartBound !== "1") {
            wrap.dataset.smartBound = "1";
            wrap.addEventListener("click", (event) => {
                const token = event.target.closest ? event.target.closest(".token") : null;
                if (!token || token.dataset.smartRemoving === "1") return;
                const remove = token.querySelector(".token-remove");
                if (!remove) return;
                // Latch it before acting. Removing a token makes its right neighbour slide into the
                // same slot, so a second call would take that neighbour down with it - which is what
                // a stale second copy of this script would do. One token, one removal, always.
                token.dataset.smartRemoving = "1";
                // The hidden button keeps Gradio's own handler; guard in case it already removed the
                // token by itself, so a stale node can never take a neighbour with it.
                setTimeout(() => {
                    if (token.isConnected) remove.click();
                }, 0);
                // Re-arm only if the token somehow survived, so a failed removal is not a dead click
                setTimeout(() => { delete token.dataset.smartRemoving; }, 800);
            });
        }

        // Tokens and options are redrawn by Gradio on every change; strip again each time. Our own
        // rewrite re-enters once and then finds nothing left to change, so this cannot loop.
        if (root.dataset.smartStrip !== "1") {
            root.dataset.smartStrip = "1";
            new MutationObserver(stripExtensions).observe(root, {
                childList: true, subtree: true, characterData: true,
            });
        }
        stripExtensions();

        return true;
    }

    function poll() {
        BOXES.forEach((id) => {
            const root = document.getElementById(id);
            const input = root && root.querySelector("input");
            if (!input || lastValue[id] === input.value) return;
            lastValue[id] = input.value;
            fitBox(id);
        });
        releaseFocus();
    }

    function start() {
        if (started) return;
        if (!document.getElementById("forge_ui_preset")) return;   // UI not built yet

        if (!document.getElementById(STYLE_ID)) {
            const style = document.createElement("style");
            style.id = STYLE_ID;
            style.textContent = CSS;
            document.head.appendChild(style);
        }

        started = true;
        bindBoxes();
        bindModules();
        fitAll();

        // A click is what changes these boxes by hand (dropdown option or model card)
        document.addEventListener("click", burst, true);
        document.addEventListener("click", () => setTimeout(releaseFocus, 0), true);
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") setTimeout(releaseFocus, 0);
        }, true);
        window.addEventListener("resize", fitAll);
        // Fallback for changes no event reaches here for, e.g. a preset applied by another extension
        setInterval(poll, 1000);
    }

    function boot() {
        if (document.getElementById("forge_ui_preset")) {
            start();
            return;
        }
        if (typeof onUiLoaded === "function") onUiLoaded(start);
        let tries = 0;
        const wait = setInterval(() => {
            if (document.getElementById("forge_ui_preset")) {
                clearInterval(wait);
                start();
            } else if (++tries > 120) {
                clearInterval(wait);
            }
        }, 250);
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
})();
