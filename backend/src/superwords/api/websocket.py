"""WebSocket endpoint for real-time audio transcription."""

import asyncio
import base64
import json
import logging
import time
from typing import Optional

import numpy as np

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from superwords.services.transcription import TranscriptionService
from superwords.services.diarization import DiarizationService
from superwords.services.phrase_detector import PhraseDetector, PhraseConfig, PhraseStatus
from superwords.services.audio import decode_audio
from superwords.services.speaker_profiles import (
    SpeakerProfile,
    build_speaker_profile_from_embedding,
    classify_embedding,
)
from superwords.services.speaker_embedding_service import SpeakerEmbeddingService

logger = logging.getLogger(__name__)

router = APIRouter()

_shared_transcription_service: Optional[TranscriptionService] = None
_shared_diarization_service: Optional[DiarizationService] = None
_shared_speaker_embedding_service: Optional[SpeakerEmbeddingService] = None
_service_init_lock = asyncio.Lock()


async def get_shared_services() -> tuple[TranscriptionService, DiarizationService, SpeakerEmbeddingService]:
    """Get shared model services while keeping per-connection session state separate."""
    global _shared_transcription_service, _shared_diarization_service, _shared_speaker_embedding_service

    async with _service_init_lock:
        if _shared_transcription_service is None:
            logger.info("Initializing shared transcription service...")
            _shared_transcription_service = TranscriptionService()
            await _shared_transcription_service.initialize()

        if _shared_diarization_service is None:
            logger.info("Initializing shared diarization service...")
            _shared_diarization_service = DiarizationService()
            await _shared_diarization_service.initialize()

        if _shared_speaker_embedding_service is None:
            logger.info("Initializing shared speaker embedding service...")
            _shared_speaker_embedding_service = SpeakerEmbeddingService()
            await _shared_speaker_embedding_service.initialize()

    return _shared_transcription_service, _shared_diarization_service, _shared_speaker_embedding_service


class AudioProcessor:
    """Processes audio chunks and produces transcripts with speaker labels."""

    def __init__(self):
        self.transcription_service: Optional[TranscriptionService] = None
        self.diarization_service: Optional[DiarizationService] = None
        self.phrase_detector: Optional[PhraseDetector] = None
        self.speaker_embedding_service: Optional[SpeakerEmbeddingService] = None
        self._initialized = False
        self._audio_start_ms: Optional[int] = None  # When recording started
        self._pcm_buffer: np.ndarray = np.array([], dtype=np.float32)
        self._processed_audio_ms: int = 0
        self._transcription_overlap_ms: int = 800
        self._speaker_window_ms: int = 4000
        self._speaker_profiles: list[SpeakerProfile] = []

    async def initialize(self):
        """Initialize ML models (lazy loading)."""
        if self._initialized:
            return

        (
            self.transcription_service,
            self.diarization_service,
            self.speaker_embedding_service,
        ) = await get_shared_services()

        logger.info("Initializing phrase detector...")
        self.phrase_detector = PhraseDetector()

        self._initialized = True
        logger.info("Audio processor initialized")

    def update_config(self, config_dict: dict):
        """Update phrase detection configuration."""
        if self.phrase_detector:
            config = PhraseConfig.from_dict(config_dict)
            self.phrase_detector.update_config(config)
            return config.to_dict()
        return None

    def get_config(self) -> dict:
        """Get current phrase detection configuration."""
        if self.phrase_detector:
            return self.phrase_detector.config.to_dict()
        return PhraseConfig().to_dict()

    def set_speaker_profiles(self, profiles: list[dict]) -> dict:
        """Set seeded speaker profiles for this session."""
        self._speaker_profiles = [SpeakerProfile.from_dict(profile) for profile in profiles]
        return self.get_speaker_profiles()

    def get_speaker_profiles(self) -> dict:
        """Return seeded speaker profile metadata for this session."""
        return {
            "seeded": len(self._speaker_profiles) > 0,
            "count": len(self._speaker_profiles),
            "profiles": [profile.to_dict() for profile in self._speaker_profiles],
        }

    async def process_audio(self, audio_data: bytes, client_meta: Optional[dict] = None) -> dict:
        """
        Process an incremental audio chunk and return transcript phrases.

        Args:
            audio_data: WebM/Opus encoded audio bytes (standalone chunk)

        Returns:
            Dict containing transcript phrases and timing metrics
        """
        if not self._initialized:
            await self.initialize()

        started_perf = time.perf_counter()
        server_received_ms = int(time.time() * 1000)
        metrics = {
            "chunk_id": client_meta.get("chunk_id") if client_meta else f"chunk-{server_received_ms}",
            "chunk_index": client_meta.get("chunk_index") if client_meta else None,
            "audio_bytes": len(audio_data),
            "chunk_audio_ms": 0,
            "audio_duration_ms": 0,
            "processed_audio_before_ms": self._processed_audio_ms,
            "transcription_window_ms": 0,
            "transcription_offset_ms": 0,
            "diarization_window_ms": 0,
            "phrases_emitted": 0,
            "speaker": "SPEAKER_0",
            "whisper_model": self.transcription_service.model_name,
            "diarization_mode": self.diarization_service.mode,
            "embedding_mode": self.speaker_embedding_service.mode,
            "client": client_meta or {},
            "server": {
                "received_at": server_received_ms,
                "audio_decode_ms": 0.0,
                "transcription_ms": 0.0,
                "diarization_ms": 0.0,
                "embedding_ms": 0.0,
                "phrase_detection_ms": 0.0,
                "total_processing_ms": 0.0,
            },
        }

        # Set audio start time on first chunk
        if self._audio_start_ms is None:
            self._audio_start_ms = int(
                client_meta.get("snapshot_started_at")
                if client_meta and client_meta.get("snapshot_started_at")
                else time.time() * 1000
            )
            self.phrase_detector.start_session()

        # Decode only this chunk (not the entire recording)
        decode_started = time.perf_counter()
        pcm_chunk = await decode_audio(audio_data)
        metrics["server"]["audio_decode_ms"] = round((time.perf_counter() - decode_started) * 1000, 2)

        if pcm_chunk is None or len(pcm_chunk) == 0:
            # Empty chunk — check for silence-based phrase completion
            phrase_started = time.perf_counter()
            phrases = self.phrase_detector.process_transcription(
                segments=[],
                speaker=self.diarization_service._current_speaker,
                audio_start_ms=self._audio_start_ms,
            )
            metrics["phrases_emitted"] = len(phrases)
            metrics["speaker"] = self.diarization_service._current_speaker
            metrics["server"]["phrase_detection_ms"] = round((time.perf_counter() - phrase_started) * 1000, 2)
            metrics["server"]["total_processing_ms"] = round((time.perf_counter() - started_perf) * 1000, 2)
            return {"phrases": [p.to_dict() for p in phrases], "metrics": metrics}

        # Append to accumulated PCM buffer
        self._pcm_buffer = np.concatenate([self._pcm_buffer, pcm_chunk])
        chunk_duration_ms = self._duration_ms(pcm_chunk)
        total_duration_ms = self._duration_ms(self._pcm_buffer)
        metrics["chunk_audio_ms"] = chunk_duration_ms
        metrics["audio_duration_ms"] = total_duration_ms

        # Slice from the full buffer for each model
        transcription_audio, transcription_offset_ms = self._slice_for_transcription(
            self._pcm_buffer, total_duration_ms,
        )
        diarization_audio = self._slice_for_diarization(self._pcm_buffer)
        metrics["transcription_window_ms"] = self._duration_ms(transcription_audio)
        metrics["transcription_offset_ms"] = transcription_offset_ms
        metrics["diarization_window_ms"] = self._duration_ms(diarization_audio)

        # Run transcription, diarization, and embedding in parallel
        timings: dict[str, float] = {}

        async def timed(name: str, coro):
            t = time.perf_counter()
            result = await coro
            timings[name] = round((time.perf_counter() - t) * 1000, 2)
            return result

        transcription_result, diarization_result, seeded_embedding = await asyncio.gather(
            timed("transcription_ms", self.transcription_service.transcribe_pcm(transcription_audio)),
            timed("diarization_ms", self.diarization_service.process_pcm(diarization_audio)),
            timed("embedding_ms", self.speaker_embedding_service.embed(diarization_audio)),
        )
        metrics["server"].update(timings)

        # Determine speaker
        speaker = diarization_result.get("speaker", "SPEAKER_0")
        speaker_source = "diarization"
        metrics["embedding_mode"] = self.speaker_embedding_service.mode
        seeded_result = classify_embedding(seeded_embedding, self._speaker_profiles)
        if seeded_result is not None:
            speaker = seeded_result["speaker"]
            speaker_source = "seeded_profile"
            metrics["seed_label"] = seeded_result["label"]
            metrics["seed_similarity"] = round(seeded_result["similarity"], 4)
        metrics["speaker"] = speaker
        metrics["speaker_source"] = speaker_source
        metrics["diarization_mode"] = self.diarization_service.mode

        # Phrase detection
        if not transcription_result:
            phrase_started = time.perf_counter()
            phrases = self.phrase_detector.process_transcription(
                segments=[],
                speaker=speaker,
                audio_start_ms=self._audio_start_ms,
            )
            metrics["phrases_emitted"] = len(phrases)
            metrics["server"]["phrase_detection_ms"] = round((time.perf_counter() - phrase_started) * 1000, 2)
            metrics["server"]["total_processing_ms"] = round((time.perf_counter() - started_perf) * 1000, 2)
            return {"phrases": [p.to_dict() for p in phrases], "metrics": metrics}

        segments = self._shift_segments(
            transcription_result.get("segments", []),
            transcription_offset_ms / 1000,
        )

        phrase_started = time.perf_counter()
        phrases = self.phrase_detector.process_transcription(
            segments=segments,
            speaker=speaker,
            audio_start_ms=self._audio_start_ms,
        )
        metrics["server"]["phrase_detection_ms"] = round((time.perf_counter() - phrase_started) * 1000, 2)
        metrics["phrases_emitted"] = len(phrases)
        metrics["transcript_preview"] = transcription_result.get("text", "")[:120]
        self._processed_audio_ms = max(self._processed_audio_ms, total_duration_ms)
        metrics["processed_audio_after_ms"] = self._processed_audio_ms
        metrics["server"]["total_processing_ms"] = round((time.perf_counter() - started_perf) * 1000, 2)

        return {"phrases": [p.to_dict() for p in phrases], "metrics": metrics}

    async def finalize(self) -> Optional[dict]:
        """Finalize any remaining words when session ends."""
        if self.phrase_detector:
            phrase = self.phrase_detector.force_finalize()
            if phrase:
                return phrase.to_dict()
        return None

    async def reset(self):
        """Reset the processor state for a new session."""
        self._audio_start_ms = None
        self._pcm_buffer = np.array([], dtype=np.float32)
        self._processed_audio_ms = 0
        if self.phrase_detector:
            self.phrase_detector.reset()
        if self.diarization_service:
            await self.diarization_service.reset()
        logger.info("Audio processor reset")

    @staticmethod
    def _duration_ms(audio: np.ndarray) -> int:
        """Return the duration of decoded audio."""
        return int((len(audio) / 16000) * 1000)

    def _slice_for_transcription(self, audio: np.ndarray, duration_ms: int) -> tuple[np.ndarray, int]:
        """Return the unprocessed tail plus a small overlap for word continuity."""
        slice_start_ms = max(0, self._processed_audio_ms - self._transcription_overlap_ms)
        if duration_ms <= slice_start_ms:
            return audio, 0
        start_sample = int((slice_start_ms / 1000) * 16000)
        return audio[start_sample:], slice_start_ms

    def _slice_for_diarization(self, audio: np.ndarray) -> np.ndarray:
        """Keep speaker detection focused on the recent turn."""
        duration_ms = self._duration_ms(audio)
        slice_start_ms = max(0, duration_ms - self._speaker_window_ms)
        start_sample = int((slice_start_ms / 1000) * 16000)
        return audio[start_sample:]

    @staticmethod
    def _shift_segments(segments: list, offset_seconds: float) -> list:
        """Shift segment and word timestamps by an offset."""
        shifted_segments = []
        for segment in segments:
            shifted_segment = dict(segment)
            shifted_segment["start"] = segment.get("start", 0.0) + offset_seconds
            shifted_segment["end"] = segment.get("end", 0.0) + offset_seconds
            shifted_words = []
            for word in segment.get("words", []):
                shifted_word = dict(word)
                shifted_word["start"] = word.get("start", 0.0) + offset_seconds
                shifted_word["end"] = word.get("end", 0.0) + offset_seconds
                shifted_words.append(shifted_word)
            shifted_segment["words"] = shifted_words
            shifted_segments.append(shifted_segment)
        return shifted_segments


class SpeakerProfileRequest(BaseModel):
    """Enrollment payload for seeded speaker profiles."""

    speaker_id: str
    label: str
    audio: str


@router.post("/speaker-profile")
async def create_speaker_profile(request: SpeakerProfileRequest):
    """Create a seeded speaker profile from enrollment audio."""
    audio_bytes = base64.b64decode(request.audio)
    pcm_audio = await decode_audio(audio_bytes)
    if pcm_audio is None or len(pcm_audio) == 0:
        return {"ok": False, "message": "Unable to decode enrollment audio."}

    _, _, speaker_embedding_service = await get_shared_services()
    embedding = await speaker_embedding_service.embed(pcm_audio)
    profile = build_speaker_profile_from_embedding(
        embedding,
        speaker_id=request.speaker_id,
        label=request.label,
    )
    return {
        "ok": True,
        "profile": profile.to_dict(),
        "duration_ms": int((len(pcm_audio) / 16000) * 1000),
        "embedding_mode": speaker_embedding_service.mode,
    }


@router.websocket("/ws/transcribe")
async def websocket_transcribe(websocket: WebSocket):
    """
    WebSocket endpoint for real-time audio transcription.

    Protocol:
    - Client sends: {"type": "audio", "data": "<base64 encoded webm>"}
    - Client sends: {"type": "config", "data": {...config options...}}
    - Client sends: {"type": "get_config"}
    - Client sends: {"type": "speaker_profiles", "data": {"profiles": [...]}}
    - Client sends: {"type": "get_speaker_profiles"}
    - Client sends: {"type": "stop"} to end session
    - Server sends: {"type": "transcript", "data": {...}}
    - Server sends: {"type": "config", "data": {...current config...}}
    - Server sends: {"type": "speaker_profiles", "data": {...seed status...}}
    - Server sends: {"type": "metrics", "data": {...timing data...}}
    - Server sends: {"type": "error", "message": "..."}
    """
    await websocket.accept()
    logger.info("WebSocket connection established")

    processor = AudioProcessor()

    try:
        # Initialize processor on first connection (loads models)
        await processor.initialize()

        # Send initial config to client
        await websocket.send_json({
            "type": "config",
            "data": processor.get_config()
        })
        await websocket.send_json({
            "type": "speaker_profiles",
            "data": processor.get_speaker_profiles()
        })

        while True:
            # Receive message from client
            raw_message = await websocket.receive_text()

            try:
                message = json.loads(raw_message)
            except json.JSONDecodeError:
                await websocket.send_json({
                    "type": "error",
                    "message": "Invalid JSON format"
                })
                continue

            msg_type = message.get("type")

            if msg_type == "stop":
                logger.info("Client requested stop")
                # Finalize any remaining words
                final_phrase = await processor.finalize()
                if final_phrase:
                    await websocket.send_json({
                        "type": "transcript",
                        "data": final_phrase
                    })
                await processor.reset()
                await websocket.send_json({
                    "type": "stopped",
                    "message": "Session ended"
                })
                break

            elif msg_type == "config":
                # Update configuration
                config_data = message.get("data", {})
                updated_config = processor.update_config(config_data)
                if updated_config:
                    await websocket.send_json({
                        "type": "config",
                        "data": updated_config
                    })
                else:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Failed to update config"
                    })

            elif msg_type == "get_config":
                # Return current configuration
                await websocket.send_json({
                    "type": "config",
                    "data": processor.get_config()
                })

            elif msg_type == "speaker_profiles":
                payload = message.get("data", {})
                profiles = payload.get("profiles", [])
                await websocket.send_json({
                    "type": "speaker_profiles",
                    "data": processor.set_speaker_profiles(profiles)
                })

            elif msg_type == "get_speaker_profiles":
                await websocket.send_json({
                    "type": "speaker_profiles",
                    "data": processor.get_speaker_profiles()
                })

            elif msg_type == "audio":
                audio_b64 = message.get("data")
                if not audio_b64:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Missing audio data"
                    })
                    continue

                try:
                    # Decode base64 audio
                    audio_bytes = base64.b64decode(audio_b64)

                    # Log header to verify WebM format
                    header_hex = audio_bytes[:20].hex() if len(audio_bytes) > 20 else audio_bytes.hex()
                    logger.debug(f"Received audio: {len(audio_bytes)} bytes, header: {header_hex}")

                    # Check for valid WebM header (EBML: 1a45dfa3)
                    if not audio_bytes.startswith(b'\x1a\x45\xdf\xa3'):
                        logger.warning(f"Audio doesn't have WebM header, got: {header_hex[:8]}")

                    audio_meta = message.get("meta", {})

                    # Process audio and get transcript phrases
                    result = await processor.process_audio(audio_bytes, audio_meta)
                    phrases = result["phrases"]
                    metrics = result["metrics"]

                    # Send each phrase as a separate message
                    for phrase in phrases:
                        logger.info(f"Transcript [{phrase.get('status')}]: {phrase.get('text', '')[:50]}...")
                        await websocket.send_json({
                            "type": "transcript",
                            "data": phrase
                        })

                    metrics["server"]["sent_at"] = int(time.time() * 1000)
                    await websocket.send_json({
                        "type": "metrics",
                        "data": metrics,
                    })

                except Exception as e:
                    logger.error(f"Error processing audio: {e}", exc_info=True)
                    await websocket.send_json({
                        "type": "error",
                        "message": f"Processing error: {str(e)}"
                    })

            else:
                await websocket.send_json({
                    "type": "error",
                    "message": f"Unknown message type: {msg_type}"
                })

    except WebSocketDisconnect:
        logger.info("WebSocket disconnected")
        await processor.reset()
    except Exception as e:
        logger.error(f"WebSocket error: {e}", exc_info=True)
        await processor.reset()
        try:
            await websocket.send_json({
                "type": "error",
                "message": f"Server error: {str(e)}"
            })
        except Exception:
            pass
