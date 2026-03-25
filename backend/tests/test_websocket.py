import numpy as np
from fastapi.testclient import TestClient
import pytest

from superwords.main import app
from superwords.api import websocket as websocket_module


class FakeAudioProcessor:
    def __init__(self):
        self._config = {
            "silence_threshold_ms": 500,
            "end_punctuation_marks": [".", "?", "!"],
            "pause_punctuation_marks": [",", ";", ":"],
            "min_words_for_phrase": 1,
            "max_words_before_force": 50,
            "max_phrase_duration_ms": 10_000,
            "min_phrase_duration_ms": 200,
            "low_confidence_threshold": 0.5,
            "emit_interim": True,
            "interim_update_interval_ms": 300,
            "emit_on_speaker_change": True,
        }

    async def initialize(self):
        return None

    def get_config(self):
        return dict(self._config)

    def update_config(self, config_dict):
        self._config.update(config_dict)
        return self.get_config()

    async def finalize(self):
        return None

    async def reset(self):
        return None

    def get_speaker_profiles(self):
        return {"seeded": False, "count": 0, "profiles": []}


def test_websocket_uses_isolated_processor_per_connection(monkeypatch):
    monkeypatch.setattr(websocket_module, "AudioProcessor", FakeAudioProcessor)
    client = TestClient(app)

    with client.websocket_connect("/ws/transcribe") as ws1:
        initial = ws1.receive_json()
        assert initial["data"]["silence_threshold_ms"] == 500
        speaker_status = ws1.receive_json()
        assert speaker_status["type"] == "speaker_profiles"

        ws1.send_json({"type": "config", "data": {"silence_threshold_ms": 123}})
        updated = ws1.receive_json()
        assert updated["data"]["silence_threshold_ms"] == 123

        with client.websocket_connect("/ws/transcribe") as ws2:
            second_initial = ws2.receive_json()
            assert second_initial["data"]["silence_threshold_ms"] == 500
            second_status = ws2.receive_json()
            assert second_status["type"] == "speaker_profiles"


class FakeTranscriptionService:
    def __init__(self):
        self.received_lengths = []
        self.model_name = "medium"

    async def transcribe_pcm(self, audio):
        self.received_lengths.append(len(audio))
        return {
            "segments": [
                {
                    "start": 0.0,
                    "end": 0.5,
                    "words": [
                        {"word": "hello", "start": 0.0, "end": 0.5, "probability": 0.9},
                    ],
                }
            ]
        }


class FakeDiarizationService:
    def __init__(self):
        self.received_lengths = []
        self._current_speaker = "SPEAKER_0"
        self.mode = "fake_diarization"

    async def process_pcm(self, audio):
        self.received_lengths.append(len(audio))
        return {"speaker": self._current_speaker}


class FakeSpeakerEmbeddingService:
    def __init__(self):
        self.mode = "fallback_spectral"

    async def embed(self, audio):
        return np.ones(35, dtype=np.float32)


class FakePhraseDetector:
    def __init__(self):
        self.calls = []

    def start_session(self):
        return None

    def process_transcription(self, segments, speaker, audio_start_ms):
        self.calls.append((segments, speaker, audio_start_ms))
        return []


@pytest.mark.asyncio
async def test_audio_processor_only_transcribes_new_tail(monkeypatch):
    processor = websocket_module.AudioProcessor()
    processor.transcription_service = FakeTranscriptionService()
    processor.diarization_service = FakeDiarizationService()
    processor.speaker_embedding_service = FakeSpeakerEmbeddingService()
    processor.phrase_detector = FakePhraseDetector()
    processor._initialized = True

    first_audio = np.zeros(16_000 * 2, dtype=np.float32)
    second_audio = np.zeros(16_000 * 4, dtype=np.float32)
    decoded = [first_audio, second_audio]

    async def fake_decode_audio(_audio_bytes):
        return decoded.pop(0)

    monkeypatch.setattr(websocket_module, "decode_audio", fake_decode_audio)

    first_result = await processor.process_audio(
        b"first",
        {"chunk_id": "chunk-1", "chunk_index": 1, "chunk_ended_at": 1000, "snapshot_started_at": 1000},
    )
    second_result = await processor.process_audio(
        b"second",
        {"chunk_id": "chunk-2", "chunk_index": 2, "chunk_ended_at": 2000, "snapshot_started_at": 1000},
    )

    assert processor.transcription_service.received_lengths == [32_000, 44_800]
    shifted_segments = processor.phrase_detector.calls[-1][0]
    assert shifted_segments[0]["start"] == pytest.approx(1.2)
    assert first_result["metrics"]["whisper_model"] == "medium"
    assert first_result["metrics"]["diarization_mode"] == "fake_diarization"
    assert first_result["metrics"]["embedding_mode"] == "fallback_spectral"
    assert first_result["metrics"]["client"]["chunk_id"] == "chunk-1"
    assert second_result["metrics"]["transcription_window_ms"] == 2800
    assert processor._audio_start_ms == 1000
