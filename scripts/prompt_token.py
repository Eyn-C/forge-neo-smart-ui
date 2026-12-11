"""The "P/N Prompt" token: turns the current prompt box content into a sortable virtual style entry.

- Only the in-memory style dictionary is touched; path="do_not_save" keeps save_styles from writing CSV;
- Wraps the two apply methods: while the virtual token is present, the live prompt text is spliced in at
  its position (live content, not a snapshot);
- Wraps reload so the token is re-injected after a style refresh; wraps extract so pasting parameters
  does not swallow the prompt.
No Forge Neo core code is modified.
"""
import gradio as gr

from modules import shared, script_callbacks, styles as styles_mod

VIRTUAL_NAME = "\u2b1b P/N Prompt"  # ⬛ P/N Prompt
_VIRTUAL = styles_mod.PromptStyle(VIRTUAL_NAME, "{prompt}", "{prompt}", "do_not_save")


def ensure_injected():
    """Put the virtual token first in the style dictionary: dropdown choices follow dict key order,
    so keeping it on top makes it easy to pick."""
    db = shared.prompt_styles
    if db is None:
        return
    styles = db.styles
    if styles and next(iter(styles)) == VIRTUAL_NAME:
        styles[VIRTUAL_NAME] = _VIRTUAL
        return
    rest = [(k, v) for k, v in styles.items() if k != VIRTUAL_NAME]
    styles.clear()
    styles[VIRTUAL_NAME] = _VIRTUAL
    styles.update(rest)


def _join_with_virtual(prompt, names, db, negative):
    """Splice with the virtual token present: walk the list in order and insert the current live
    prompt text at the virtual token's position."""
    acc = None
    for n in names:
        if n == VIRTUAL_NAME:
            text = prompt
            if text and text.strip():
                parts = [x for x in ((acc or "").strip(), text.strip()) if x]
                acc = ", ".join(parts)
            continue
        style = db.styles.get(n, db.no_style)
        text = style.negative_prompt if negative else style.prompt
        text = text or ""
        if "{prompt}" in text:
            acc = text.replace("{prompt}", acc or "")
            acc = acc.strip().strip(",").strip()
        else:
            parts = [x for x in ((acc or "").strip(), text.strip()) if x]
            acc = ", ".join(parts)
    return acc or ""


def _wrap_db():
    db = shared.prompt_styles
    if db is None or getattr(db, "_prompt_token_wrapped", False):
        return
    db._prompt_token_wrapped = True
    ensure_injected()

    orig_reload = db.reload

    def reload():
        orig_reload()
        ensure_injected()

    db.reload = reload

    orig_apply = db.apply_styles_to_prompt
    orig_apply_neg = db.apply_negative_styles_to_prompt

    def apply(prompt, styles):
        if VIRTUAL_NAME in styles:
            return _join_with_virtual(prompt, styles, db, negative=False)
        return orig_apply(prompt, styles)

    def apply_neg(prompt, styles):
        if VIRTUAL_NAME in styles:
            return _join_with_virtual(prompt, styles, db, negative=True)
        return orig_apply_neg(prompt, styles)

    db.apply_styles_to_prompt = apply
    db.apply_negative_styles_to_prompt = apply_neg

    orig_extract = db.extract_styles_from_prompt

    def extract(positive, negative):
        saved = db.styles.pop(VIRTUAL_NAME, None)
        try:
            return orig_extract(positive, negative)
        finally:
            if saved is not None:
                ensure_injected()

    db.extract_styles_from_prompt = extract


_wrap_db()
# Belt and braces: confirm once more after UI components are created (covers load-order differences)
script_callbacks.on_after_component(lambda component, **kw: _wrap_db(), name="prompt_token_wrap")