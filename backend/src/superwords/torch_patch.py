"""
Patch torch.load for PyTorch 2.6+ compatibility with pyannote models.

This module MUST be imported before any pyannote/diart imports.
PyTorch 2.6 changed weights_only default to True, which breaks loading
pyannote models that use omegaconf serialization.
"""

import torch

if not hasattr(torch, '_superwords_patched'):
    _original_torch_load = torch.load

    def _patched_torch_load(*args, **kwargs):
        # FORCE weights_only=False for all loads to support pyannote models
        # from HuggingFace (trusted source). This overrides even explicit True values.
        kwargs['weights_only'] = False
        return _original_torch_load(*args, **kwargs)

    torch.load = _patched_torch_load
    torch._superwords_patched = True
    print("[torch_patch] Applied torch.load patch for pyannote compatibility")
