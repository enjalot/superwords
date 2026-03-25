"""Transcription service using mlx-whisper."""

import asyncio
import logging
import os
from typing import Optional

import numpy as np

from superwords.services.audio import decode_audio

logger = logging.getLogger(__name__)

# Model to use - options: "tiny", "base", "small", "medium", "large-v3", "turbo"
DEFAULT_MODEL = "medium"


class TranscriptionService:
    """Handles audio transcription using mlx-whisper."""

    def __init__(self, model_name: Optional[str] = None):
        self.model_name = model_name or os.environ.get("WHISPER_MODEL", DEFAULT_MODEL)
        self._model = None
        self._initialized = False

    async def initialize(self):
        """Load the whisper model."""
        if self._initialized:
            return

        logger.info(f"Loading mlx-whisper model: {self.model_name}")

        # Import mlx_whisper here to avoid loading at module import time
        import mlx_whisper

        # Model will be downloaded automatically on first use
        # We do a dummy transcription to trigger download
        self._mlx_whisper = mlx_whisper
        self._initialized = True
        logger.info("Transcription service initialized")

    async def transcribe(self, audio_data: bytes) -> Optional[dict]:
        """
        Transcribe audio data.

        Args:
            audio_data: WebM/Opus encoded audio bytes

        Returns:
            Dict with text and timing information, or None if no speech detected
        """
        if not self._initialized:
            await self.initialize()

        try:
            pcm_audio = await decode_audio(audio_data)

            if pcm_audio is None or len(pcm_audio) == 0:
                return None

            return await self.transcribe_pcm(pcm_audio)

        except Exception as e:
            logger.error(f"Transcription error: {e}")
            return None

    async def transcribe_pcm(self, audio: np.ndarray) -> Optional[dict]:
        """Transcribe already-decoded audio."""
        if not self._initialized:
            await self.initialize()

        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(
            None,
            self._transcribe_sync,
            audio,
        )

    def _transcribe_sync(self, audio: np.ndarray) -> Optional[dict]:
        """Synchronous transcription (runs in thread pool)."""
        try:
            result = self._mlx_whisper.transcribe(
                audio,
                path_or_hf_repo=f"mlx-community/whisper-{self.model_name}-mlx",
                word_timestamps=True,
            )

            text = result.get("text", "").strip()
            if not text:
                return None

            # Extract timing from segments if available
            segments = result.get("segments", [])
            start = segments[0]["start"] if segments else 0.0
            end = segments[-1]["end"] if segments else 0.0

            return {
                "text": text,
                "start": start,
                "end": end,
                "segments": segments,
            }

        except Exception as e:
            logger.error(f"Sync transcription error: {e}")
            return None
