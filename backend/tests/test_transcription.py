from superwords.services.transcription import TranscriptionService


def test_transcription_service_uses_whisper_model_env(monkeypatch):
    monkeypatch.setenv("WHISPER_MODEL", "small")
    service = TranscriptionService()
    assert service.model_name == "small"


def test_transcription_service_defaults_to_medium(monkeypatch):
    monkeypatch.delenv("WHISPER_MODEL", raising=False)
    service = TranscriptionService()
    assert service.model_name == "medium"
