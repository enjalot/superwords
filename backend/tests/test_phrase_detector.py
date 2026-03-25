from superwords.services.phrase_detector import PhraseConfig, PhraseDetector, PhraseStatus


def test_phrase_detector_reuses_id_across_interim_and_final_updates():
    detector = PhraseDetector(
        PhraseConfig(
            emit_interim=True,
            interim_update_interval_ms=0,
        )
    )

    interim = detector.process_transcription(
        segments=[
            {
                "words": [
                    {"word": "hello", "start": 0.0, "end": 0.3, "probability": 0.9},
                ]
            }
        ],
        speaker="SPEAKER_0",
        audio_start_ms=1_000,
    )[0]

    final = detector.process_transcription(
        segments=[
            {
                "words": [
                    {"word": "hello", "start": 0.0, "end": 0.3, "probability": 0.9},
                    {"word": "world.", "start": 0.3, "end": 0.8, "probability": 0.95},
                ]
            }
        ],
        speaker="SPEAKER_0",
        audio_start_ms=1_000,
    )[0]

    assert interim.status == PhraseStatus.INTERIM
    assert final.status == PhraseStatus.FINAL
    assert interim.id == final.id
    assert final.to_dict()["words"] == [
        {"text": "hello", "start": 1_000, "end": 1_300, "confidence": 0.9},
        {"text": "world.", "start": 1_300, "end": 1_800, "confidence": 0.95},
    ]


def test_force_finalize_ignores_min_duration_threshold():
    detector = PhraseDetector(
        PhraseConfig(
            emit_interim=False,
            min_phrase_duration_ms=2_000,
        )
    )

    emitted = detector.process_transcription(
        segments=[
            {
                "words": [
                    {"word": "short", "start": 0.0, "end": 0.2, "probability": 0.8},
                ]
            }
        ],
        speaker="SPEAKER_0",
        audio_start_ms=2_000,
    )

    assert emitted == []

    final = detector.force_finalize()
    assert final is not None
    assert final.status == PhraseStatus.FINAL
    assert final.text == "short"
