"""Download ML models for transcription and diarization."""

import logging
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# Load environment variables from .env file
# Path: src/superwords/download_models.py -> parent x3 -> backend/.env
env_path = Path(__file__).parent.parent.parent / ".env"
load_dotenv(env_path)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def download_whisper_model(model_name: str = "medium"):
    """Download mlx-whisper model."""
    logger.info(f"Downloading mlx-whisper model: {model_name}")

    try:
        from huggingface_hub import snapshot_download

        # Download the model files directly
        repo_id = f"mlx-community/whisper-{model_name}-mlx"
        logger.info(f"Downloading {repo_id}...")

        snapshot_download(
            repo_id=repo_id,
            local_files_only=False,
        )
        logger.info(f"Successfully downloaded whisper-{model_name}")

    except Exception as e:
        logger.error(f"Failed to download whisper model: {e}")
        raise


def download_pyannote_models():
    """Download pyannote models for diarization."""
    hf_token = os.environ.get("HF_TOKEN")

    if not hf_token:
        logger.warning(
            "HF_TOKEN not set. Pyannote models require a HuggingFace token.\n"
            "1. Create an account at https://huggingface.co\n"
            "2. Accept the model terms at:\n"
            "   - https://huggingface.co/pyannote/speaker-diarization-3.1\n"
            "   - https://huggingface.co/pyannote/segmentation-3.0\n"
            "3. Create a token at https://huggingface.co/settings/tokens\n"
            "4. Set HF_TOKEN environment variable\n"
        )
        return

    logger.info("Downloading pyannote models...")

    # Set HF_TOKEN in environment for huggingface_hub to pick up automatically
    os.environ["HF_TOKEN"] = hf_token

    try:
        from pyannote.audio import Pipeline
        import torch

        # Download the speaker diarization pipeline
        # Note: newer huggingface_hub uses 'token' instead of 'use_auth_token'
        pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
        )
        logger.info("Successfully downloaded pyannote speaker-diarization")

    except Exception as e:
        logger.error(f"Failed to download pyannote models: {e}")
        logger.info("Diarization will use fallback mode without speaker detection")


def main():
    """Download all required models."""
    logger.info("Starting model download...")

    # Download whisper model
    model_name = os.environ.get("WHISPER_MODEL", "medium")
    download_whisper_model(model_name)

    # Download pyannote models (optional, requires HF_TOKEN)
    download_pyannote_models()

    logger.info("Model download complete!")


if __name__ == "__main__":
    main()
