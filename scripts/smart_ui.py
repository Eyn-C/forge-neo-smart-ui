import inspect

import gradio as gr

from modules import script_callbacks, shared

# ---- sd-model-profiles-neo compatibility bridge --------------------------------
# That extension rebuilds its Profile dropdown from an arch it reads out of a gr.State, and the
# frontend only fills that State after the page has loaded. Forge's own load handler changes the
# checkpoint before that, so the extension can emit a list rebuilt for an empty arch and wipe its
# own dropdown until the next preset switch. Forge stores the active preset name before the
# checkpoint changes, so the name is already known on the server when the list is rebuilt: hand it
# over at that moment instead of trusting the incoming one. Nothing here is registered globally, so
# if the extension is removed the bridge is never installed and this section stays inert.
_mp_bridged = False


def _real_arch(fallback=""):
    return getattr(shared.opts, "forge_preset", "") or (fallback or "")


def _bridge_model_profiles():
    global _mp_bridged
    if _mp_bridged:
        return
    try:
        from lib_model_profiles import ui as mpui
    except Exception as e:
        print("[smart-ui] model-profiles bridge skipped: %r" % (e,))
        return
    orig = getattr(mpui, "_dropdown", None)
    if orig is None:
        print("[smart-ui] model-profiles bridge skipped: no _dropdown")
        return
    if list(inspect.signature(orig).parameters)[:4] != ["arch", "selected", "keep", "checkpoint"]:
        print("[smart-ui] model-profiles bridge skipped: _dropdown signature changed")
        return

    def bridged(arch, selected=None, keep=False, checkpoint=None):
        real = _real_arch(arch)
        if real != arch:
            # The incoming selection was resolved against another preset, so it cannot be kept
            selected, keep = None, False
        if not real:
            return gr.update()  # Nothing known yet: leave the list alone
        return orig(real, selected, keep, checkpoint)

    mpui._dropdown = bridged
    _mp_bridged = True


def _capture(component, **kwargs):
    # Only reached when that extension built its UI in this process
    if getattr(component, "elem_id", None) == "model_profiles_select":
        _bridge_model_profiles()


script_callbacks.on_after_component(_capture, name="smart_ui")