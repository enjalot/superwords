"use client";

import { useEffect, useMemo, useState } from "react";
import { Phrase } from "@/lib/game-engine";
import { getSpeakerColor, getSpeakerLabel } from "./speakers";

interface Word {
  id: string;
  text: string;
  speaker: string;
  timestamp: number;
  lane: number;
  y: number;
  opacity: number;
  fontSize: number;
}

interface WordWaterfallProps {
  phrases: Phrase[];
  maxWords?: number;
  fallSpeed?: number; // pixels per second
  speakerLabels?: Record<string, string>;
  speakerOrder?: string[];
}

export function WordWaterfall({
  phrases,
  maxWords = 50,
  fallSpeed = 30,
  speakerLabels,
  speakerOrder,
}: WordWaterfallProps) {
  const [now, setNow] = useState(Date.now());

  // Animation loop
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 100);
    return () => window.clearInterval(interval);
  }, []);

  // Extract words from phrases
  const words = useMemo(() => {
    const allWords: Word[] = [];
    const seenWords = new Set<string>();

    for (const phrase of phrases) {
      const phraseWords =
        phrase.words?.length > 0
          ? phrase.words.map((word, wordIndex) => ({
              id: `${phrase.id}-${wordIndex}-${word.start}`,
              text: word.text,
              timestamp: word.start,
            }))
          : phrase.text.split(/\s+/).filter((w) => w.length > 0).map((wordText, wordIndex, items) => {
              const phraseDuration = phrase.end - phrase.start;
              const wordFraction = items.length > 1 ? wordIndex / (items.length - 1) : 0;
              return {
                id: `${phrase.id}-${wordIndex}`,
                text: wordText,
                timestamp: phrase.start + phraseDuration * wordFraction,
              };
            });

      phraseWords.forEach((word, wordIndex) => {
        const wordId = word.id;

        if (seenWords.has(wordId)) return;
        seenWords.add(wordId);

        const laneSeed = Array.from(wordId).reduce((sum, char) => sum + char.charCodeAt(0), 0);

        allWords.push({
          id: wordId,
          text: word.text,
          speaker: phrase.speaker,
          timestamp: word.timestamp,
          lane: laneSeed % 4,
          y: 0, // Will be calculated based on time
          opacity: 1,
          fontSize: 15 + (laneSeed % 8),
        });
      });

      if (allWords.length >= maxWords) break;
    }

    return allWords;
  }, [phrases, maxWords]);

  const speakers = useMemo(() => {
    if (speakerOrder && speakerOrder.length > 0) return speakerOrder;
    const values = new Set(words.map((word) => word.speaker));
    return [...values].sort();
  }, [words, speakerOrder]);

  // Calculate current positions
  const latestTimestamp = useMemo(
    () => words.reduce((max, word) => Math.max(max, word.timestamp), now),
    [words, now]
  );
  const displayNow = Math.max(now, latestTimestamp);
  const anchoredNow = words.length > 0 ? Math.min(displayNow, latestTimestamp + 5000) : displayNow;

  const renderedWords = useMemo(() => {
    return words
      .map((word) => {
        const age = anchoredNow - word.timestamp;
        const y = 48 + (Math.max(age, 0) / 1000) * fallSpeed;

        const fadeStart = 320;
        const opacity =
          y > fadeStart
            ? Math.max(0, 1 - (y - fadeStart) / 260)
            : 1;

        return {
          ...word,
          y,
          opacity,
        };
      })
      .filter((word) => word.y < 620 && word.opacity > 0);
  }, [words, anchoredNow, fallSpeed]);

  const wordsBySpeaker = useMemo(() => {
    const grouped: Record<string, Word[]> = {};
    for (const word of renderedWords) {
      if (!grouped[word.speaker]) {
        grouped[word.speaker] = [];
      }
      grouped[word.speaker].push(word);
    }
    return grouped;
  }, [renderedWords]);

  return (
    <div
      className="grid h-full gap-3 overflow-hidden bg-background"
      style={{
        gridTemplateColumns: `repeat(${Math.max(speakers.length, 1)}, minmax(0, 1fr))`,
      }}
    >
      {speakers.length === 0 && (
        <div className="col-span-full flex items-center justify-center text-muted-foreground">
          <p>Words will fall here...</p>
        </div>
      )}

      {speakers.map((speaker) => (
        <div
          key={speaker}
          className="relative overflow-hidden rounded-xl border border-border/60 bg-muted/20 px-3 pt-10"
        >
          <div
            className="absolute left-3 top-3 text-xs font-semibold uppercase tracking-[0.18em]"
            style={{ color: getSpeakerColor(speaker, speakerOrder) }}
          >
            {getSpeakerLabel(speaker, speakerLabels)}
          </div>
          <div className="absolute inset-y-0 left-1/2 w-px bg-border/40" />
          {(wordsBySpeaker[speaker] || []).length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Waiting for words...
            </div>
          ) : (
            (wordsBySpeaker[speaker] || []).map((word) => {
            const laneWidth = 22;
            const laneOffset = 16 + word.lane * laneWidth;
            return (
              <div
                key={word.id}
                className="absolute max-w-[9rem] whitespace-normal break-words pointer-events-none transition-opacity duration-200"
                style={{
                  left: `${laneOffset}%`,
                  top: word.y,
                  opacity: word.opacity,
                  color: getSpeakerColor(word.speaker, speakerOrder),
                  fontSize: word.fontSize,
                  fontWeight: 600,
                  lineHeight: 1.1,
                }}
              >
                {word.text}
              </div>
            );
            })
          )}
        </div>
      ))}
    </div>
  );
}
