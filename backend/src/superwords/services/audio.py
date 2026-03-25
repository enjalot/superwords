"""Shared audio decoding helpers."""

import asyncio
import logging
from typing import Optional

import numpy as np

logger = logging.getLogger(__name__)


async def decode_audio(audio_data: bytes, sample_rate: int = 16000) -> Optional[np.ndarray]:
    """Decode WebM/Opus audio to mono PCM floats."""
    try:
        if len(audio_data) < 4:
            logger.error("Audio data too short: %s bytes", len(audio_data))
            return None

        process = await asyncio.create_subprocess_exec(
            "ffmpeg",
            "-f", "webm",
            "-i", "pipe:0",
            "-ar", str(sample_rate),
            "-ac", "1",
            "-f", "s16le",
            "-acodec", "pcm_s16le",
            "pipe:1",
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await process.communicate(input=audio_data)

        if process.returncode != 0:
            process = await asyncio.create_subprocess_exec(
                "ffmpeg",
                "-i", "pipe:0",
                "-ar", str(sample_rate),
                "-ac", "1",
                "-f", "s16le",
                "-acodec", "pcm_s16le",
                "pipe:1",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await process.communicate(input=audio_data)

        if process.returncode != 0:
            logger.error("ffmpeg conversion failed: %s", stderr.decode()[-500:])
            return None

        if not stdout:
            logger.warning("ffmpeg produced no output")
            return None

        audio = np.frombuffer(stdout, dtype=np.int16).astype(np.float32) / 32768.0
        return audio
    except Exception as exc:
        logger.error("Audio decode error: %s", exc, exc_info=True)
        return None
