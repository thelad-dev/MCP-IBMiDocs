#!/usr/bin/env python3
"""Generate build embeddings with the fine-tuned IBM i Transformer.

This helper belongs to the corpus development workflow. It is not part of the
MCP runtime and does not run during end-user installation.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch
from sentence_transformers import SentenceTransformer


def parse_args() -> argparse.Namespace:
    """Read and validate build accelerator arguments."""
    parser = argparse.ArgumentParser(description="Generate normalized float32 vectors for the IBM i data pack.")
    parser.add_argument("--model", required=True, help="Fine-tuned Sentence Transformers checkpoint.")
    parser.add_argument("--input", required=True, help="JSONL with one JSON text string per line.")
    parser.add_argument("--output", required=True, help="Output float32 binary file.")
    parser.add_argument("--batch-size", type=int, default=128, help="Inference batch size.")
    return parser.parse_args()


def load_texts(input_path: Path) -> list[str]:
    """Load JSONL preserving exactly the order emitted by TypeScript."""
    texts: list[str] = []
    with input_path.open("r", encoding="utf-8") as source:
        for line_number, line in enumerate(source, start=1):
            if not line.strip():
                continue
            value = json.loads(line)
            if not isinstance(value, str):
                raise ValueError(f"Line {line_number} does not contain a JSON string.")
            texts.append(value)
    if not texts:
        raise ValueError("The input file contains no passages.")
    return texts


def main() -> int:
    """Encode the corpus on GPU when available, otherwise CPU."""
    args = parse_args()
    model_path = Path(args.model).resolve()
    input_path = Path(args.input).resolve()
    output_path = Path(args.output).resolve()
    if not model_path.is_dir():
        raise FileNotFoundError(f"Fine-tuned checkpoint not found: {model_path}")

    texts = load_texts(input_path)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(
        f"[ibmi-docs] PyTorch will load {len(texts)} passages on {device} 
        f"with batch={max(1, args.batch_size)}.",
        file=sys.stderr,
        flush=True,
    )
    model = SentenceTransformer(str(model_path), device=device)
    vectors = model.encode(
        texts,
        batch_size=max(1, args.batch_size),
        normalize_embeddings=True,
        convert_to_numpy=True,
        show_progress_bar=True,
    )
    normalized = np.asarray(vectors, dtype="<f4", order="C")
    if normalized.ndim != 2 or normalized.shape[0] != len(texts):
        raise ValueError(f"Unexpected embedding shape: {normalized.shape}")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    normalized.tofile(output_path)
    print(
        f"[ibmi-docs] PyTorch wrote {normalized.shape[0]}x{normalized.shape[1]} 
        f"vectors to {output_path}.",
        file=sys.stderr,
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
