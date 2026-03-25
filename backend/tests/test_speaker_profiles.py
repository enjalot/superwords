import numpy as np

from superwords.services.speaker_profiles import build_speaker_profile, classify_speaker


def test_seeded_speaker_profiles_classify_distinct_signals():
    sample_rate = 16_000
    duration_s = 2
    timeline = np.linspace(0, duration_s, sample_rate * duration_s, endpoint=False)
    low_voice = np.sin(2 * np.pi * 180 * timeline).astype(np.float32)
    high_voice = np.sin(2 * np.pi * 420 * timeline).astype(np.float32)

    parent = build_speaker_profile(low_voice, "speaker_parent", "Parent")
    child = build_speaker_profile(high_voice, "speaker_child", "Child")

    match = classify_speaker(high_voice, [parent, child])

    assert match is not None
    assert match["speaker"] == "speaker_child"
