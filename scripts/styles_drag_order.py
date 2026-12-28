"""Drag-to-reorder for prompt styles: a hidden button receives the new order computed by JS
and writes it back into the real dropdown value via gr.update.

No Forge Neo core code is modified; the order only affects the selection list of the current
session and never rewrites styles.csv. An empty-string payload means "nothing pending", while
"[]" means an explicit clear; the two must be kept distinct.
"""
import json

import gradio as gr

from modules import script_callbacks, scripts, shared

_dropdowns = {}


def _capture(component, **kwargs):
    eid = getattr(component, "elem_id", None)
    if eid in ("txt2img_styles", "img2img_styles"):
        _dropdowns[eid] = component


script_callbacks.on_after_component(_capture, name="styles_drag_order")


def _reorder(payload, tabname):
    # Empty string: JS has no pending order, keep the current value
    if not payload:
        return gr.update()
    try:
        order = json.loads(payload)
    except Exception:
        return gr.update()
    if not isinstance(order, list):
        return gr.update()
    known = shared.prompt_styles.styles
    # JS reads token text with .trim(), but style names are stored verbatim from the CSV,
    # so a name like "0.Medical " (trailing space) fails a plain membership test and
    # vanishes on the next reorder. Match the exact key first, then fall back to the
    # trimmed key so the real (untrimmed) name is written back.
    by_trimmed = {name.strip(): name for name in known}
    value = []
    for n in order:
        if not isinstance(n, str):
            continue
        if n in known:
            value.append(n)
        elif n.strip() in by_trimmed:
            value.append(by_trimmed[n.strip()])
    # An explicitly empty list means a clear (e.g. the virtual token is removed after the prompt is emptied)
    return gr.update(value=value)


class StylesDragOrderScript(scripts.Script):
    def title(self):
        return "Styles drag order"

    def show(self, is_img2img):
        return scripts.AlwaysVisible

    def ui(self, is_img2img):
        tabname = "img2img" if is_img2img else "txt2img"
        dd = _dropdowns.get(tabname + "_styles")
        if dd is None:
            print("[styles-drag-order] dropdown not captured: %s_styles" % tabname)
            return []
        with gr.Group(visible=False):
            btn = gr.Button(value="reorder styles", elem_id=tabname + "_styles_reorder_btn")
            data = gr.Textbox(value="", elem_id=tabname + "_styles_reorder_data")
        btn.click(
            fn=lambda payload, t=tabname: _reorder(payload, t),
            _js="function(){ return stylesDragOrderPayload('" + tabname + "'); }",
            inputs=[data],
            outputs=[dd],
            show_progress=False,
        )
        return []
