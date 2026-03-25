"""Seeded speaker profile extraction and matching."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional

import numpy as np


def _normalize(vector: np.ndarray) -> np.ndarray:
    norm = np.linalg.norm(vector)
    if norm == 0:
        return vector
    return vector / norm


def extract_speaker_features(audio: np.ndarray, sample_rate: int = 16000) -> np.ndarray:
    """Extract a compact speaker profile from audio."""
    if audio.size == 0:
        return np.zeros(35, dtype=np.float32)

    audio = audio.astype(np.float32)
    max_value = np.max(np.abs(audio))
    if max_value > 0:
        audio = audio / max_value

    frame_size = int(sample_rate * 0.032)
    hop_size = int(sample_rate * 0.016)
    if audio.size < frame_size:
        audio = np.pad(audio, (0, frame_size - audio.size))

    frames = []
    for start in range(0, max(audio.size - frame_size + 1, 1), hop_size):
        frame = audio[start:start + frame_size]
        if frame.size < frame_size:
            frame = np.pad(frame, (0, frame_size - frame.size))
        frames.append(frame)

    matrix = np.stack(frames)
    window = np.hanning(frame_size).astype(np.float32)
    windowed = matrix * window
    spectrum = np.abs(np.fft.rfft(windowed, axis=1))
    spectrum = spectrum[:, 1:]
    freqs = np.fft.rfftfreq(frame_size, d=1 / sample_rate)[1:]

    if spectrum.size == 0 or freqs.size == 0:
        return np.zeros(35, dtype=np.float32)

    log_spectrum = np.log1p(spectrum)
    bin_edges = np.linspace(freqs.min(), min(freqs.max(), 4000), 33)
    binned = []
    for left, right in zip(bin_edges[:-1], bin_edges[1:]):
        mask = (freqs >= left) & (freqs < right)
        if np.any(mask):
            binned.append(log_spectrum[:, mask].mean())
        else:
            binned.append(0.0)

    zero_crossing = np.mean(np.abs(np.diff(np.signbit(matrix), axis=1)))
    energy = float(np.mean(matrix ** 2))
    centroid = float(np.mean((spectrum * freqs).sum(axis=1) / np.maximum(spectrum.sum(axis=1), 1e-6)))

    features = np.array(
        binned + [zero_crossing, energy, centroid / 4000.0],
        dtype=np.float32,
    )
    return _normalize(features)


@dataclass
class SpeakerProfile:
    """Serializable speaker seed profile."""

    speaker_id: str
    label: str
    embedding: List[float]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "speaker_id": self.speaker_id,
            "label": self.label,
            "embedding": self.embedding,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "SpeakerProfile":
        return cls(
            speaker_id=data["speaker_id"],
            label=data.get("label", data["speaker_id"]),
            embedding=[float(value) for value in data["embedding"]],
        )


def build_speaker_profile(audio: np.ndarray, speaker_id: str, label: str) -> SpeakerProfile:
    """Create a speaker profile from enrolled audio."""
    features = extract_speaker_features(audio)
    return build_speaker_profile_from_embedding(features, speaker_id, label)


def build_speaker_profile_from_embedding(
    embedding: np.ndarray,
    speaker_id: str,
    label: str,
) -> SpeakerProfile:
    """Create a speaker profile from a precomputed embedding."""
    features = _normalize(embedding.astype(np.float32))
    return SpeakerProfile(
        speaker_id=speaker_id,
        label=label,
        embedding=features.tolist(),
    )


def classify_speaker(audio: np.ndarray, profiles: List[SpeakerProfile]) -> Optional[Dict[str, Any]]:
    """Match audio against known profiles using cosine similarity."""
    if not profiles:
        return None

    features = extract_speaker_features(audio)
    return classify_embedding(features, profiles)


def classify_embedding(embedding: np.ndarray, profiles: List[SpeakerProfile]) -> Optional[Dict[str, Any]]:
    """Match a precomputed embedding against known profiles."""
    if not profiles:
        return None

    features = _normalize(embedding.astype(np.float32))
    best_profile: Optional[SpeakerProfile] = None
    best_score = -1.0

    for profile in profiles:
        embedding = np.asarray(profile.embedding, dtype=np.float32)
        score = float(np.dot(features, _normalize(embedding)))
        if score > best_score:
            best_score = score
            best_profile = profile

    if best_profile is None:
        return None

    return {
        "speaker": best_profile.speaker_id,
        "label": best_profile.label,
        "similarity": best_score,
    }
