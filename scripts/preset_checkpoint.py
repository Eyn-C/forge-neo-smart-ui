"""Forge Neo keeps the model in use inside the UI Preset itself: `config.json` ->
`forge_preset_models` holds a checkpoint per preset, `main_entry.on_preset_change` writes it into the
checkpoint dropdown on every preset switch, and `main_entry._save_models_to_preset` saves whatever
you load into the preset on screen. The result is that a preset switch also swaps the checkpoint.

This script breaks that link at runtime, without touching Forge's files:

- switching a UI Preset still brings its sampler, steps, CFG, size and the VAE / Text Encoder
  modules, but the checkpoint you have loaded stays where it is
- the checkpoint is never stored into a preset again, whoever tries: Forge's own checkpoint /
  modules / dtype handlers, or sd-model-profiles-neo's "Save as preset" (which writes
  `forge_preset_models` directly, so that road is patched too)
- presets that already carry a checkpoint lose it once, on the first start

The patch has to be in place before `forge_main_entry()` registers the preset dropdown, hence
`on_before_ui`. Delete this file and restart to get Forge's own behaviour back.
"""

import gradio as gr

from modules import script_callbacks, shared

MARK = "__smart_ui_preset_checkpoint__"


def _log(text):
    print("[smart-ui] preset checkpoint: %s" % text)


def _strip_stored() -> int:
    """Drop the checkpoint every preset has in opts.forge_preset_models; returns how many were dropped."""
    stored = shared.opts.data.get("forge_preset_models")
    if not isinstance(stored, dict):
        return 0
    dropped = 0
    for models in stored.values():
        if isinstance(models, dict) and "checkpoint" in models:
            models.pop("checkpoint")
            dropped += 1
    return dropped


def _patch_main_entry():
    try:
        from modules_forge import main_entry
    except Exception as exc:
        _log("skipped, modules_forge.main_entry not available: %r" % (exc,))
        return

    original_change = getattr(main_entry, "on_preset_change", None)
    original_save = getattr(main_entry, "_save_models_to_preset", None)
    if original_change is None or original_save is None:
        _log("skipped, Forge renamed on_preset_change / _save_models_to_preset")
        return

    if not getattr(original_change, MARK, False):
        def on_preset_change(preset_name):
            updates = original_change(preset_name)
            try:
                # output 0 of on_preset_change is the checkpoint dropdown
                updates[0] = gr.update(value=shared.opts.sd_model_checkpoint)
            except Exception:
                _log("could not keep the checkpoint: outputs are not the expected list")
            return updates

        setattr(on_preset_change, MARK, True)
        main_entry.on_preset_change = on_preset_change

    if not getattr(original_save, MARK, False):
        def _save_models_to_preset(preset, key, value):
            if key == "checkpoint":
                return  # modules and dtype still follow the preset
            return original_save(preset, key, value)

        setattr(_save_models_to_preset, MARK, True)
        main_entry._save_models_to_preset = _save_models_to_preset


def _patch_model_profiles():
    """sd-model-profiles-neo stores a preset's model files itself instead of going through main_entry."""
    try:
        from lib_model_profiles import registry
    except Exception:
        return  # that extension is not installed
    original = getattr(registry, "set_preset_models", None)
    if original is None or getattr(original, MARK, False):
        return

    def set_preset_models(name, models):
        if isinstance(models, dict) and "checkpoint" in models:
            models = {key: value for key, value in models.items() if key != "checkpoint"}
        return original(name, models)

    setattr(set_preset_models, MARK, True)
    registry.set_preset_models = set_preset_models


def _setup():
    try:
        dropped = _strip_stored()
        if dropped:
            shared.opts.save(shared.config_filename)
            _log("removed the checkpoint Forge had saved in %d preset(s)" % dropped)
        _patch_main_entry()
        _patch_model_profiles()
    except Exception as exc:
        _log("failed: %r" % (exc,))


script_callbacks.on_before_ui(_setup)
script_callbacks.on_app_started(lambda *args: _patch_model_profiles())
