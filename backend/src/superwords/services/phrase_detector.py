"""Phrase detection and chunking service for real-time transcription streaming."""

import logging
import time
from dataclasses import dataclass, field
from typing import Optional, List, Dict, Any
from enum import Enum

logger = logging.getLogger(__name__)


class PhraseStatus(str, Enum):
    """Status of a phrase/chunk."""
    INTERIM = "interim"  # Speculative, may change
    FINAL = "final"      # Complete, won't change


@dataclass
class PhraseConfig:
    """Configuration for phrase detection - all parameters are tunable."""

    # Silence detection
    silence_threshold_ms: int = 500  # ms of silence to consider end of phrase

    # Punctuation-based detection
    end_punctuation_marks: List[str] = field(default_factory=lambda: [".", "?", "!"])
    pause_punctuation_marks: List[str] = field(default_factory=lambda: [",", ";", ":"])

    # Word count thresholds
    min_words_for_phrase: int = 1  # Minimum words before considering a phrase complete
    max_words_before_force: int = 50  # Force emit after this many words

    # Time-based thresholds
    max_phrase_duration_ms: int = 10000  # Force emit after this duration
    min_phrase_duration_ms: int = 200  # Don't emit phrases shorter than this

    # Confidence thresholds (Whisper word-level confidence)
    low_confidence_threshold: float = 0.5  # Below this, word might change

    # Interim updates
    emit_interim: bool = True  # Send speculative text that might change
    interim_update_interval_ms: int = 300  # How often to send interim updates

    # Speaker change handling
    emit_on_speaker_change: bool = True  # Force emit when speaker changes

    def to_dict(self) -> Dict[str, Any]:
        """Convert config to dictionary for serialization."""
        return {
            "silence_threshold_ms": self.silence_threshold_ms,
            "end_punctuation_marks": self.end_punctuation_marks,
            "pause_punctuation_marks": self.pause_punctuation_marks,
            "min_words_for_phrase": self.min_words_for_phrase,
            "max_words_before_force": self.max_words_before_force,
            "max_phrase_duration_ms": self.max_phrase_duration_ms,
            "min_phrase_duration_ms": self.min_phrase_duration_ms,
            "low_confidence_threshold": self.low_confidence_threshold,
            "emit_interim": self.emit_interim,
            "interim_update_interval_ms": self.interim_update_interval_ms,
            "emit_on_speaker_change": self.emit_on_speaker_change,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "PhraseConfig":
        """Create config from dictionary."""
        return cls(
            silence_threshold_ms=data.get("silence_threshold_ms", 500),
            end_punctuation_marks=data.get("end_punctuation_marks", [".", "?", "!"]),
            pause_punctuation_marks=data.get("pause_punctuation_marks", [",", ";", ":"]),
            min_words_for_phrase=data.get("min_words_for_phrase", 1),
            max_words_before_force=data.get("max_words_before_force", 50),
            max_phrase_duration_ms=data.get("max_phrase_duration_ms", 10000),
            min_phrase_duration_ms=data.get("min_phrase_duration_ms", 200),
            low_confidence_threshold=data.get("low_confidence_threshold", 0.5),
            emit_interim=data.get("emit_interim", True),
            interim_update_interval_ms=data.get("interim_update_interval_ms", 300),
            emit_on_speaker_change=data.get("emit_on_speaker_change", True),
        )


@dataclass
class Word:
    """A single word with timing and confidence."""
    text: str
    start_ms: int  # Unix timestamp in ms
    end_ms: int    # Unix timestamp in ms
    confidence: float = 1.0

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for JSON serialization."""
        return {
            "text": self.text,
            "start": self.start_ms,
            "end": self.end_ms,
            "confidence": self.confidence,
        }


@dataclass
class Phrase:
    """A detected phrase/chunk."""
    id: str
    text: str
    words: List[Word]
    speaker: str
    start_ms: int  # Unix timestamp in ms
    end_ms: int    # Unix timestamp in ms
    status: PhraseStatus

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for JSON serialization."""
        return {
            "id": self.id,
            "text": self.text,
            "speaker": self.speaker,
            "start": self.start_ms,
            "end": self.end_ms,
            "status": self.status.value,
            "word_count": len(self.words),
            "words": [word.to_dict() for word in self.words],
        }


class PhraseDetector:
    """
    Detects phrase boundaries in streaming transcription.

    This class maintains state across audio chunks and determines when
    to emit phrases based on configurable heuristics.
    """

    def __init__(self, config: Optional[PhraseConfig] = None):
        self.config = config or PhraseConfig()

        # Session state
        self._session_start_ms: Optional[int] = None
        self._current_words: List[Word] = []
        self._current_speaker: str = "SPEAKER_0"
        self._last_word_end_ms: Optional[int] = None
        self._last_interim_emit_ms: int = 0
        self._phrase_counter: int = 0
        self._emitted_word_count: int = 0  # Track how many words we've already emitted as final
        self._active_phrase_id: Optional[str] = None

    def update_config(self, config: PhraseConfig):
        """Update configuration (can be done mid-session)."""
        self.config = config
        logger.info(f"PhraseDetector config updated: {config.to_dict()}")

    def start_session(self):
        """Start a new transcription session."""
        self._session_start_ms = int(time.time() * 1000)
        self._current_words = []
        self._current_speaker = "SPEAKER_0"
        self._last_word_end_ms = None
        self._last_interim_emit_ms = 0
        self._phrase_counter = 0
        self._emitted_word_count = 0
        self._active_phrase_id = None
        logger.info("PhraseDetector session started")

    def reset(self):
        """Reset detector state."""
        self._session_start_ms = None
        self._current_words = []
        self._current_speaker = "SPEAKER_0"
        self._last_word_end_ms = None
        self._last_interim_emit_ms = 0
        self._phrase_counter = 0
        self._emitted_word_count = 0
        self._active_phrase_id = None
        logger.info("PhraseDetector reset")

    def process_transcription(
        self,
        segments: List[Dict],
        speaker: str,
        audio_start_ms: int,
    ) -> List[Phrase]:
        """
        Process transcription segments and detect phrases.

        Args:
            segments: Whisper segments with word-level timestamps
            speaker: Current speaker label from diarization
            audio_start_ms: Unix timestamp (ms) when audio recording started

        Returns:
            List of phrases to emit (may be empty, one, or multiple)
        """
        if self._session_start_ms is None:
            self.start_session()

        now_ms = int(time.time() * 1000)
        phrases_to_emit: List[Phrase] = []

        # Extract words from segments
        new_words = self._extract_words(segments, audio_start_ms)

        if not new_words:
            # No new words - check if we should finalize based on silence
            if self._current_words and self._last_word_end_ms:
                silence_duration = now_ms - self._last_word_end_ms
                if silence_duration >= self.config.silence_threshold_ms:
                    # Silence threshold exceeded - finalize current phrase
                    phrase = self._create_phrase(PhraseStatus.FINAL)
                    if phrase:
                        phrases_to_emit.append(phrase)
                        self._finalize_phrase()
            return phrases_to_emit

        # Check for speaker change
        speaker_changed = speaker != self._current_speaker
        if speaker_changed and self.config.emit_on_speaker_change and self._current_words:
            # Emit current phrase before speaker change
            phrase = self._create_phrase(PhraseStatus.FINAL)
            if phrase:
                phrases_to_emit.append(phrase)
                self._finalize_phrase()
            self._current_speaker = speaker

        self._current_speaker = speaker

        # Add new words (only words we haven't seen before)
        for word in new_words:
            # Skip words we've already processed based on position
            if len(self._current_words) == 0 or word.start_ms > self._current_words[-1].start_ms:
                self._current_words.append(word)
                self._last_word_end_ms = word.end_ms

        # Check phrase boundaries
        phrases_to_emit.extend(self._check_phrase_boundaries(now_ms))

        return phrases_to_emit

    def _extract_words(self, segments: List[Dict], audio_start_ms: int) -> List[Word]:
        """Extract words with timing from Whisper segments."""
        words = []

        for segment in segments:
            segment_words = segment.get("words", [])
            for w in segment_words:
                # Convert relative time to absolute unix ms
                word_start_ms = audio_start_ms + int(w.get("start", 0) * 1000)
                word_end_ms = audio_start_ms + int(w.get("end", 0) * 1000)

                word = Word(
                    text=w.get("word", "").strip(),
                    start_ms=word_start_ms,
                    end_ms=word_end_ms,
                    confidence=w.get("probability", 1.0),
                )
                if word.text:  # Only add non-empty words
                    words.append(word)

        return words

    def _check_phrase_boundaries(self, now_ms: int) -> List[Phrase]:
        """Check if any phrase boundaries are reached."""
        phrases = []

        if not self._current_words:
            return phrases

        # Get unemitted words (words after what we've already finalized)
        unemitted_words = self._current_words[self._emitted_word_count:]

        if not unemitted_words:
            return phrases

        # Check various conditions for phrase completion
        should_finalize = False
        finalize_reason = ""

        # 1. Check for end punctuation
        last_word = unemitted_words[-1]
        if any(last_word.text.endswith(p) for p in self.config.end_punctuation_marks):
            if len(unemitted_words) >= self.config.min_words_for_phrase:
                should_finalize = True
                finalize_reason = "end_punctuation"

        # 2. Check word count threshold
        if len(unemitted_words) >= self.config.max_words_before_force:
            should_finalize = True
            finalize_reason = "max_words"

        # 3. Check duration threshold
        if unemitted_words:
            phrase_duration = unemitted_words[-1].end_ms - unemitted_words[0].start_ms
            if phrase_duration >= self.config.max_phrase_duration_ms:
                should_finalize = True
                finalize_reason = "max_duration"

        if should_finalize:
            logger.debug(f"Finalizing phrase: reason={finalize_reason}")
            phrase = self._create_phrase(PhraseStatus.FINAL)
            if phrase:
                phrases.append(phrase)
                self._finalize_phrase()
        elif self.config.emit_interim:
            # Check if we should emit an interim update
            if now_ms - self._last_interim_emit_ms >= self.config.interim_update_interval_ms:
                phrase = self._create_phrase(PhraseStatus.INTERIM)
                if phrase:
                    phrases.append(phrase)
                    self._last_interim_emit_ms = now_ms

        return phrases

    def _create_phrase(self, status: PhraseStatus, *, force: bool = False) -> Optional[Phrase]:
        """Create a phrase from current unemitted words."""
        unemitted_words = self._current_words[self._emitted_word_count:]

        if not unemitted_words:
            return None

        # Check minimum duration
        duration = unemitted_words[-1].end_ms - unemitted_words[0].start_ms
        if duration < self.config.min_phrase_duration_ms and status == PhraseStatus.FINAL and not force:
            # Too short, wait for more
            return None

        if self._active_phrase_id is None:
            self._phrase_counter += 1
            self._active_phrase_id = f"phrase_{self._phrase_counter}"

        text = " ".join(w.text for w in unemitted_words)

        return Phrase(
            id=self._active_phrase_id,
            text=text,
            words=unemitted_words.copy(),
            speaker=self._current_speaker,
            start_ms=unemitted_words[0].start_ms,
            end_ms=unemitted_words[-1].end_ms,
            status=status,
        )

    def _finalize_phrase(self):
        """Mark current words as emitted."""
        self._emitted_word_count = len(self._current_words)
        self._active_phrase_id = None

    def force_finalize(self) -> Optional[Phrase]:
        """Force finalize any remaining words (e.g., on session end)."""
        if self._current_words and self._emitted_word_count < len(self._current_words):
            phrase = self._create_phrase(PhraseStatus.FINAL, force=True)
            if phrase:
                self._finalize_phrase()
                return phrase
        return None
