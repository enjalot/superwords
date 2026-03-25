"""Speaker diarization service using diart."""

# IMPORTANT: Import torch patch before any torch/pyannote imports
import superwords.torch_patch  # noqa: F401

import asyncio
import logging
from typing import Optional
import os

import numpy as np

from superwords.services.audio import decode_audio

logger = logging.getLogger(__name__)


class DiarizationService:
    """Handles speaker diarization using diart/pyannote."""

    def __init__(self, num_speakers: int = 2):
        self.num_speakers = num_speakers
        self._pipeline = None
        self._initialized = False
        self._speaker_embeddings = {}
        self._current_speaker = "SPEAKER_0"
        self._mode = "uninitialized"

    async def initialize(self):
        """Initialize the diarization pipeline."""
        if self._initialized:
            return

        logger.info("Initializing diarization service...")

        # Check for HuggingFace token (required for pyannote models)
        hf_token = os.environ.get("HF_TOKEN")
        if not hf_token:
            logger.warning(
                "HF_TOKEN not set. Speaker diarization requires a HuggingFace token "
                "with access to pyannote models. Set HF_TOKEN environment variable."
            )
            # We'll still initialize but use a simple fallback
            self._initialized = True
            self._use_fallback = True
            self._mode = "fallback_no_hf_token"
            return

        try:
            # Import diart components
            from diart import SpeakerDiarization, SpeakerDiarizationConfig
            import torch

            # Use MPS if available on Mac, but diart may not fully support it
            # Fall back to CPU for compatibility
            device = torch.device("cpu")
            logger.info(f"Using device: {device}")

            # Create diarization config and pipeline
            config = SpeakerDiarizationConfig(
                max_speakers=self.num_speakers,
                device=device,
            )
            self._pipeline = SpeakerDiarization(config=config)

            self._use_fallback = False
            self._initialized = True
            self._mode = "diart_recent_frames"
            logger.info("Diarization service initialized with diart")

        except Exception as e:
            logger.warning(f"Failed to initialize diart: {e}. Using fallback.")
            self._use_fallback = True
            self._initialized = True
            self._mode = "fallback_init_error"

    async def process(self, audio_data: bytes) -> dict:
        """
        Process audio and determine speaker.

        Args:
            audio_data: WebM/Opus encoded audio bytes

        Returns:
            Dict with speaker label
        """
        if not self._initialized:
            await self.initialize()

        if self._use_fallback:
            return await self._process_fallback(audio_data)

        try:
            pcm_audio = await decode_audio(audio_data)

            if pcm_audio is None:
                return {"speaker": self._current_speaker}

            return await self.process_pcm(pcm_audio)

        except Exception as e:
            logger.error(f"Diarization error: {e}")
            return {"speaker": self._current_speaker}

    @property
    def mode(self) -> str:
        """Return the active diarization mode."""
        return self._mode

    async def process_pcm(self, audio: np.ndarray) -> dict:
        """Determine the active speaker for already-decoded audio."""
        if not self._initialized:
            await self.initialize()

        if self._use_fallback:
            return {"speaker": self._current_speaker}

        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(
            None,
            self._process_sync,
            audio,
        )

    def _process_sync(self, audio: np.ndarray) -> dict:
        """Synchronous diarization processing using pyannote segmentation model directly."""
        try:
            import torch

            # Ensure audio is float32 and properly shaped
            if audio.dtype != np.float32:
                audio = audio.astype(np.float32)

            # Get the segmentation model from the pipeline
            # diart wraps pyannote models in its own classes
            segmentation = self._pipeline.segmentation
            model = segmentation.model  # Get the underlying pyannote model

            # pyannote segmentation model expects [batch, samples] tensor
            waveform = torch.from_numpy(audio).unsqueeze(0)  # [1, samples]

            with torch.no_grad():
                # Call the model directly with tensor
                # Output shape: [batch, frames, num_speakers] (e.g., [1, 56, 3])
                seg_output = model(waveform)

                if seg_output is not None and seg_output.numel() > 0:
                    # seg_output shape is [batch, frames, num_speakers]
                    # Remove batch dimension and convert to numpy
                    data = seg_output[0].cpu().numpy()  # [frames, num_speakers]

                    if data.size > 0:
                        # Focus on the most recent frames so we classify the current turn,
                        # not whichever speaker dominated the entire clip.
                        recent_frames = data[-min(len(data), 16):]
                        speaker_activity = recent_frames.mean(axis=0)

                        if len(speaker_activity) > 0:
                            # Get the most active speaker
                            most_active = int(np.argmax(speaker_activity))
                            # Clamp to max_speakers
                            most_active = min(most_active, self.num_speakers - 1)
                            self._current_speaker = f"SPEAKER_{most_active}"

            return {"speaker": self._current_speaker}

        except Exception as e:
            logger.error(f"Sync diarization error: {e}")
            return {"speaker": self._current_speaker}

    async def _process_fallback(self, audio_data: bytes) -> dict:
        """
        Simple fallback diarization based on audio characteristics.
        This is a placeholder that alternates speakers based on silence detection.
        """
        # For now, just return the current speaker
        # In a real implementation, you might do simple energy-based detection
        return {"speaker": self._current_speaker}

    async def reset(self):
        """Reset speaker tracking for a new session."""
        self._speaker_embeddings = {}
        self._current_speaker = "SPEAKER_0"
        logger.info("Diarization service reset")
