import inspect
import os
import gradio as gr

from modules import shared, script_callbacks, sd_models
from modules_forge import main_entry as M

# Keep the model dropdown in native full-name mode; both paths are normalized server-side so they stay
# consistent. Short display for VAE/TE is handled purely in the display layer by javascript/short_display.js.
try:
    if shared.opts.sd_checkpoint_dropdown_use_short:
        shared.opts.set("sd_checkpoint_dropdown_use_short", False)
        shared.opts.save(shared.config_filename)
        print("[smart-ui] checkpoint dropdown back to native full-name mode")
except Exception as e:
    print("[smart-ui] option non-fatal: %r" % (e,))

_original = M.on_preset_change
_hooked = False


def _norm_checkpoint(raw):
    try:
        if raw:
            info = sd_models.get_closet_checkpoint_match(raw)
            if info is not None:
                return info.name
    except Exception:
        pass
    return raw


def _patched(preset):
    global _hooked
    _remember_arch(preset)
    if not _hooked:
        _hooked = True
        print("[smart-ui] hooked: on_preset_change")
    result = _original(preset)
    try:
        # Model: normalize to the full name (same as the card-click path); choices carry full names
        # plus short-name labels, so a value from any source resolves and never shows blank
        ckpt_choices = []
        for full in M.model_choices()[0]:
            info = sd_models.get_closet_checkpoint_match(full)
            label = info.name_for_extra if info is not None else full
            ckpt_choices.append((label, full))
        result[0] = gr.update(value=_norm_checkpoint(result[0].get("value")),
                              choices=ckpt_choices)
        # VAE: fill in choices only when the option table is ready and the value can be mapped; the value
        # stays native and the short display is left to JS
        if M.module_list and M.module_map:
            stored = getattr(shared.opts, "forge_additional_modules_%s" % preset, []) or []
            names = [os.path.basename(m) for m in stored]
            if shared.opts.sd_modules_dropdown_use_short:
                value, choices = names, list(M.module_list.keys())
            else:
                value = [M.module_map[n] for n in names if n in M.module_map]
                choices = list(M.module_map.values())
            if all(v in choices for v in value):
                result[1] = gr.update(value=value, choices=choices)
    except Exception as e:
        print("[smart-ui] non-fatal: %r" % (e,))
    return result


M.on_preset_change = _patched

# Page load and the refresh button rebuild the option table through refresh_models, which overwrites the
# short-name labels set by the preset switch. Wrap it at the source: the model list returns
# (short-name label, full-name value), and the value is still the full name, so all three paths display
# consistently. model_choices() is not touched, so the Hires checkpoint and the model merge page are
# unaffected.
_orig_refresh_models = M.refresh_models


def _refresh_models_short():
    ckpts, modules = _orig_refresh_models()
    pairs = []
    for full in ckpts:
        info = sd_models.get_closet_checkpoint_match(full)
        pairs.append((info.name_for_extra if info is not None else full, full))
    return pairs, modules


M.refresh_models = _refresh_models_short

# ---- sd-model-profiles-neo compatibility bridge --------------------------------
# That extension rebuilds its Profile dropdown from an arch it reads out of a gr.State, and the
# frontend only fills that State after the page has loaded. Forge's own load handler changes the
# checkpoint before that, so the extension can emit a list rebuilt for an empty arch and wipe its
# own dropdown until the next preset switch. Forge stores the active preset name before the
# checkpoint changes, so the name is already known on the server when the list is rebuilt: hand it
# over at that moment instead of trusting the incoming one. Nothing here is registered globally, so
# if the extension is removed the bridge is never installed and this section stays inert.
_last_arch = ""
_mp_bridged = False


def _remember_arch(arch):
    global _last_arch
    arch = (arch or "").strip()
    if arch:
        _last_arch = arch


def _real_arch(fallback=""):
    return getattr(shared.opts, "forge_preset", "") or _last_arch or (fallback or "")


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
    print("[smart-ui] bridged: model_profiles _dropdown <- %r" % (_real_arch(),))


def _capture(component, **kwargs):
    # Once the hidden button used by card clicks exists, its .success(_load_presets) handlers are already
    # registered; wrapping _load_presets here normalizes model values written by the card path to full
    # names as well.
    elem_id = getattr(component, "elem_id", None)
    if elem_id == "change_checkpoint":
        orig = M._load_presets

        def wrapped(ckpt, vae, dtype, preset):
            return orig(_norm_checkpoint(ckpt), vae, dtype, preset)

        M._load_presets = wrapped
        print("[smart-ui] hooked: _load_presets (card path)")
    if elem_id == "model_profiles_select":
        # Only reached when that extension built its UI in this process
        _bridge_model_profiles()


script_callbacks.on_after_component(_capture, name="smart_ui")