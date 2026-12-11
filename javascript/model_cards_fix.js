(function () {
    const ID = "txt2img_checkpoints";
    const TICK = 400;
    const GRACE = 1200;
    const DEADLINE = 15000;
    let emptySince = 0, fired = false, timer = null;
    const t0 = Date.now();

    function app() { return (typeof gradioApp === "function") ? gradioApp() : document; }
    function done(msg) {
        fired = true;
        if (timer) { clearInterval(timer); timer = null; }
        console.log("[model-cards-fix] " + msg);
    }

    function check() {
        if (fired) return;
        if (Date.now() - t0 > DEADLINE) { done("deadline reached, left as-is"); return; }

        const root = app();
        const pane = root.getElementById(ID + "_cards");
        const btn  = root.getElementById(ID + "_extra_refresh_internal");
        if (!pane || !btn) return;

        const cards = pane.querySelectorAll("div.card");

        if (cards.length > 0) {
            emptySince = 0;
            if (pane.querySelectorAll("div.card:not(.hidden)").length === 0) {
                if (typeof applyExtraNetworkFilter !== "function" ||
                    typeof extraNetworksApplyFilter === "undefined" ||
                    typeof extraNetworksApplyFilter[ID] !== "function") {
                    return;
                }
                try { applyExtraNetworkFilter(ID); } catch (e) { return; }
                done("cards present but hidden -> re-applied filter only, NO DOM rebuild");
            } else {
                done("cards visible, nothing to do");
            }
            return;
        }

        if (!emptySince) emptySince = Date.now();
        if (Date.now() - emptySince < GRACE) return;

        btn.dispatchEvent(new Event("click"));
        done("card container empty > " + GRACE + "ms -> single internal refresh");
    }

    function start() { timer = setInterval(check, TICK); check(); }
    if (typeof onUiLoaded === "function") onUiLoaded(start);
    else document.addEventListener("DOMContentLoaded", start);
})();
