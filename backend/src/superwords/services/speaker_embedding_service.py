"""Speaker embedding extraction with pyannote fallback."""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Optional

import numpy as np

from superwords.services.speaker_profiles import extract_speaker_features

logger = logging.getLogger(__name__)


class SpeakerEmbeddingService:
    """Extract speaker embeddings, preferring pyannote when available."""

    def __init__(self):
        self._initialized = False
        self._inference = None
        self._mode = "uninitialized"

    async def initialize(self):
        """Initialize the embedding backend."""
        if self._initialized:
            return

        hf_token = os.environ.get("HF_TOKEN")
        if not hf_token:
            self._mode = "fallback_spectral"
            self._initialized = True
            return

        try:
            import torch
            from pyannote.audio import Inference

            self._inference = Inference(
                "pyannote/embedding",
                window="whole",
                device=torch.device("cpu"),
                use_auth_token=hf_token,
            )
            self._mode = "pyannote_embedding"
        except Exception as exc:
            logger.warning("Failed to initialize pyannote embedding model: %s", exc)
            self._mode = "fallback_spectral"

        self._initialized = True

    @property
    def mode(self) -> str:
        """Return the active embedding mode."""
        return self._mode

    async def embed(self, audio: np.ndarray) -> np.ndarray:
        """Extract an embedding from decoded audio."""
        if not self._initialized:
            await self.initialize()

        if self._mode != "pyannote_embedding":
            return extract_speaker_features(audio)

        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(None, self._embed_sync, audio)

    def _embed_sync(self, audio: np.ndarray) -> np.ndarray:
        """Run pyannote embedding extraction synchronously."""
        try:
            import torch

            waveform = torch.from_numpy(audio.astype(np.float32)).unsqueeze(0)
            embedding = self._inference(
                {
                    "waveform": waveform,
                    "sample_rate": 16000,
                }
            )
            if isinstance(embedding, np.ndarray):
                return embedding.squeeze().astype(np.float32)
            return np.asarray(embedding).squeeze().astype(np.float32)
        except Exception as exc:
            logger.warning("Embedding extraction failed, falling back: %s", exc)
            self._mode = "fallback_spectral"
            return extract_speaker_features(audio)
