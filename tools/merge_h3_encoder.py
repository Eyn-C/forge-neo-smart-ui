"""Merge an abliterated llama.cpp Qwen3-VL-32B text encoder with MiniMax-H3's vision tower.

H3 refuses llama.cpp text encoders because they keep Qwen3-VL's vision tower in a separate mmproj file, and its
loader reads a single GGUF (forge_h3/models.py, inspect_model). This tool writes one GGUF that H3 accepts:

  * the language model from the llama.cpp file, renamed to Hugging Face names and cut to H3's 50 layers
  * the vision tower taken verbatim from an H3 text encoder that already carries it (e.g. H3_qwen3vl_32B-Q4KM.gguf)

Quantized blocks are copied as they are: nothing is dequantized or requantized, so the output keeps the llama.cpp
file's per-tensor types. Norm tensors stay as stored (F32 from the i-quants, BF16 from H3's own file).

Usage:
    python merge_h3_encoder.py -m Huihui-....i1-Q4_K_M.gguf -v H3_qwen3vl_32B-Q4KM.gguf
"""

import argparse
import sys
from pathlib import Path

import gguf

LAYER_SUFFIXES = {
    "attn_norm.weight": "input_layernorm.weight",
    "attn_q.weight": "self_attn.q_proj.weight",
    "attn_k.weight": "self_attn.k_proj.weight",
    "attn_v.weight": "self_attn.v_proj.weight",
    "attn_output.weight": "self_attn.o_proj.weight",
    "attn_q_norm.weight": "self_attn.q_norm.weight",
    "attn_k_norm.weight": "self_attn.k_norm.weight",
    "ffn_norm.weight": "post_attention_layernorm.weight",
    "ffn_gate.weight": "mlp.gate_proj.weight",
    "ffn_up.weight": "mlp.up_proj.weight",
    "ffn_down.weight": "mlp.down_proj.weight",
}
TOP_LEVEL = {"token_embd.weight": "model.embed_tokens.weight"}
# H3 reads the hidden state after layer 50 and has no LM head, so these never reach the model
DROPPED = {"output_norm.weight", "output.weight", "lm_head.weight"}

LAYERS = 50


def rename(name: str) -> str | None:
    if name in DROPPED:
        return None
    if name in TOP_LEVEL:
        return TOP_LEVEL[name]
    if not name.startswith("blk."):
        return None
    _, index, rest = name.split(".", 2)
    if int(index) >= LAYERS:
        return None
    if rest not in LAYER_SUFFIXES:
        raise SystemExit(f"unexpected language-model tensor {name!r}: add it to LAYER_SUFFIXES")
    return f"model.layers.{index}.{LAYER_SUFFIXES[rest]}"


def add(writer, name: str, tensor, label: str) -> None:
    # raw_dtype + the tensor's own (byte) shape round-trips quantized blocks unchanged
    writer.add_tensor(name, tensor.data, raw_dtype=tensor.tensor_type)
    if label:
        print(f"  {label} {tensor.tensor_type.name:5s} {list(tensor.shape)}", flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    here = Path(r"G:\sd-webui-forge-neo-classic\sd-webui-forge-neo\models\text_encoder\H3")
    parser.add_argument("-m", "--model", type=Path, default=here / "Huihui-Qwen3-VL-32B-Instruct-abliterated.i1-Q4_K_M.gguf")
    parser.add_argument("-v", "--vision", type=Path, default=here / "H3_qwen3vl_32B-Q4KM.gguf")
    parser.add_argument("-o", "--output", type=Path, default=None)
    args = parser.parse_args()

    output = args.output or args.model.with_name(args.model.stem + "-H3vis.gguf")
    if output.exists():
        raise SystemExit(f"{output} exists: delete it or pass -o")

    print(f"language model : {args.model}")
    print(f"vision tower   : {args.vision}")
    print(f"output         : {output}")

    model_reader = gguf.GGUFReader(args.model)
    vision_reader = gguf.GGUFReader(args.vision)

    model_tensors = {t.name: t for t in model_reader.tensors}
    vision_tensors = [t for t in vision_reader.tensors if t.name.startswith("visual.")]
    if not vision_tensors:
        raise SystemExit(f"{args.vision.name} carries no visual.* tensors")

    renamed = {}
    for name, tensor in model_tensors.items():
        new = rename(name)
        if new is not None:
            renamed[new] = tensor

    expected = 1 + LAYERS * len(LAYER_SUFFIXES) + len(vision_tensors)
    if len(renamed) + len(vision_tensors) != expected:
        raise SystemExit(f"{len(renamed)} language-model tensors, expected {expected - len(vision_tensors)}")

    print(f"writing {len(renamed)} language-model tensors, {len(vision_tensors)} vision tensors")
    writer = gguf.GGUFWriter(str(output), arch="qwen3vl")
    for name, tensor in renamed.items():
        add(writer, name, tensor, "")
    for tensor in vision_tensors:
        add(writer, tensor.name, tensor, "")
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()

    print("verifying the written file")
    result = {t.name: t for t in gguf.GGUFReader(str(output)).tensors}
    problems = []
    sources = {**renamed, **{t.name: t for t in vision_tensors}}
    if set(result) != set(sources):
        problems.append(f"name mismatch: {len(set(result) ^ set(sources))} differ")
    for name, source in sources.items():
        written = result.get(name)
        if written is None:
            continue
        if written.tensor_type != source.tensor_type:
            problems.append(f"{name}: {source.tensor_type.name} -> {written.tensor_type.name}")
        elif written.n_bytes != source.n_bytes or list(written.shape) != list(source.shape):
            problems.append(f"{name}: shape/bytes differ")
    if problems:
        print("\n".join(problems[:20]))
        raise SystemExit("the written file does not reproduce its sources")

    size = output.stat().st_size / 2**30
    print(f"done: {len(result)} tensors, {size:.2f} GiB")
    print("copy it to models\\text_encoder and pick it as the MiniMax H3 text encoder")
    return 0


if __name__ == "__main__":
    sys.exit(main())
