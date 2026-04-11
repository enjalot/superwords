"use client";

import { useEffect, useState, useMemo } from "react";
import { Phrase } from "@/lib/game-engine";
import { getSpeakerLabel, getSpeakerStyle } from "./speakers";

interface DisplayWord {
  id: string;
  text: string;
  speaker: string;
  timestamp: number;
  age: number;
  opacity: number;
  scale: number;
}

interface WordsFadeProps {
  phrases: Phrase[];
  fadeAfterMs?: number; // Start fading after this many ms
  fadeDurationMs?: number; // How long the fade takes
  maxWords?: number;
  speakerLabels?: Record<string, string>;
  speakerOrder?: string[];
}

export function WordsFade({
  phrases,
  fadeAfterMs = 3000,
  fadeDurationMs = 2000,
  maxWords = 100,
  speakerLabels,
  speakerOrder,
}: WordsFadeProps) {
  const [now, setNow] = useState(Date.now());

  // Update time for animations
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 50);

    return () => clearInterval(interval);
  }, []);

  // Extract and process words
  const words = useMemo(() => {
    const allWords: DisplayWord[] = [];
    const seenWords = new Set<string>();

    for (const phrase of phrases) {
      const phraseWords = phrase.text.split(/\s+/).filter((w) => w.length > 0);

      phraseWords.forEach((wordText, wordIndex) => {
        const wordId = `${phrase.id}-${wordIndex}`;

        if (seenWords.has(wordId)) return;
        seenWords.add(wordId);

        // Calculate word timestamp
        const phraseDuration = phrase.end - phrase.start;
        const wordFraction = phraseWords.length > 1 ? wordIndex / (phraseWords.length - 1) : 0;
        const wordTimestamp = phrase.start + phraseDuration * wordFraction;

        const age = now - wordTimestamp;

        // Calculate opacity based on age
        let opacity = 1;
        if (age > fadeAfterMs) {
          const fadeProgress = (age - fadeAfterMs) / fadeDurationMs;
          opacity = Math.max(0, 1 - fadeProgress);
        }

        // Scale effect - words grow slightly when new, then shrink as they fade
        let scale = 1;
        if (age < 300) {
          scale = 0.8 + (age / 300) * 0.2; // Grow from 0.8 to 1
        } else if (age > fadeAfterMs) {
          scale = 1 - ((age - fadeAfterMs) / fadeDurationMs) * 0.2; // Shrink slightly
        }

        allWords.push({
          id: wordId,
          text: wordText,
          speaker: phrase.speaker,
          timestamp: wordTimestamp,
          age,
          opacity,
          scale,
        });
      });

      if (allWords.length >= maxWords) break;
    }

    // Filter out fully faded words and sort by timestamp (newest first)
    return allWords
      .filter((w) => w.opacity > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [phrases, now, fadeAfterMs, fadeDurationMs, maxWords]);

  // Group by speaker
  const speakerWords = useMemo(() => {
    const grouped: Record<string, DisplayWord[]> = {};
    for (const speaker of speakerOrder || []) {
      grouped[speaker] = [];
    }

    for (const word of words) {
      if (!grouped[word.speaker] && (!speakerOrder || speakerOrder.length === 0)) {
        grouped[word.speaker] = [];
      }
      if (grouped[word.speaker]) {
        grouped[word.speaker].push(word);
      }
    }

    return grouped;
  }, [words, speakerOrder]);

  const speakers = useMemo(() => {
    if (speakerOrder && speakerOrder.length > 0) return speakerOrder;
    return Object.keys(speakerWords).sort();
  }, [speakerOrder, speakerWords]);

  return (
    <div className="w-full h-full flex flex-col gap-4 p-4">
        {speakers.map((speaker) => {
        const colors = getSpeakerStyle(speaker, speakerOrder);
        const speakerWordsList = speakerWords[speaker] || [];

        return (
          <div key={speaker} className="flex-1 flex flex-col">
            {/* Speaker label */}
              <div className={`text-xs font-semibold mb-2 ${colors.text}`}>
              {getSpeakerLabel(speaker, speakerLabels)}
              </div>

            {/* Words container */}
            <div
              className={`flex-1 rounded-lg p-4 ${colors.bg} flex flex-wrap content-start gap-2 overflow-hidden`}
            >
              {speakerWordsList.length === 0 ? (
                <span className="text-muted-foreground text-sm">Waiting for speech...</span>
              ) : (
                speakerWordsList.map((word) => (
                  <span
                    key={word.id}
                    className={`inline-block transition-all duration-200 ${colors.text}`}
                    style={{
                      opacity: word.opacity,
                      transform: `scale(${word.scale})`,
                      fontSize: `${1 + (1 - word.age / (fadeAfterMs + fadeDurationMs)) * 0.3}rem`,
                    }}
                  >
                    {word.text}
                  </span>
                ))
              )}
            </div>
          </div>
        );
      })}

      {/* Info */}
      <div className="text-xs text-center text-muted-foreground">
        Words fade after {fadeAfterMs / 1000}s and disappear after {(fadeAfterMs + fadeDurationMs) / 1000}s
      </div>
    </div>
  );
}
