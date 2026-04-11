"use client";

import { useEffect, useMemo, useState } from "react";
import { Phrase } from "@/lib/game-engine";
import { getSpeakerLabel, getSpeakerStyle } from "./speakers";

interface TimelineProps {
  phrases: Phrase[];
  windowSeconds?: number;
  now?: number;
  highlightedPhrases?: Set<string>; // Set of phrase IDs to highlight
  speakerLabels?: Record<string, string>;
  speakerOrder?: string[];
}

export function Timeline({
  phrases,
  windowSeconds = 10,
  now: externalNow,
  highlightedPhrases,
  speakerLabels,
  speakerOrder,
}: TimelineProps) {
  const [now, setNow] = useState(externalNow || Date.now());

  useEffect(() => {
    if (externalNow !== undefined) {
      setNow(externalNow);
      return;
    }

    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 100);
    return () => {
      window.clearInterval(interval);
    };
  }, [externalNow]);

  // Get current time and window bounds
  const windowMs = windowSeconds * 1000;
  const latestPhraseEnd = useMemo(
    () => phrases.reduce((max, phrase) => Math.max(max, phrase.end), now),
    [phrases, now]
  );
  const displayNow = phrases.length > 0 ? Math.min(now, latestPhraseEnd + 4000) : now;
  const windowStart = displayNow - windowMs;

  // Filter and organize phrases by speaker
  const speakerPhrases = useMemo(() => {
    const result: Record<string, Phrase[]> = {};

    for (const speaker of speakerOrder || []) {
      result[speaker] = [];
    }

    for (const phrase of phrases) {
      const speaker = phrase.speaker;
      if (!result[speaker] && (!speakerOrder || speakerOrder.length === 0)) {
        result[speaker] = [];
      }

      // Include phrases that overlap with the window
      if (result[speaker] && phrase.end >= windowStart && phrase.start <= displayNow) {
        result[speaker].push(phrase);
      }
    }

    return result;
  }, [phrases, windowStart, displayNow, speakerOrder]);

  // Calculate position as percentage of window
  const getPosition = (timestampMs: number): number => {
    const elapsed = displayNow - timestampMs;
    const percentage = 100 - (elapsed / windowMs) * 100;
    return Math.max(0, Math.min(100, percentage));
  };

  // Generate time markers
  const timeMarkers = useMemo(() => {
    const markers = [];
    for (let i = 0; i <= windowSeconds; i += 2) {
      markers.push({
        label: i === 0 ? "now" : `-${i}s`,
        position: 100 - (i / windowSeconds) * 100,
      });
    }
    return markers;
  }, [windowSeconds]);

  const speakers = useMemo(() => {
    if (speakerOrder && speakerOrder.length > 0) return speakerOrder;
    return Object.keys(speakerPhrases).sort();
  }, [speakerOrder, speakerPhrases]);

  const layoutPhrases = (speakerItems: Phrase[]) => {
    const lanes: number[] = [];
    return [...speakerItems]
      .sort((a, b) => a.start - b.start)
      .map((phrase) => {
        const startPos = getPosition(phrase.start);
        const endPos = getPosition(phrase.end);
        const width = Math.max(endPos - startPos, 8);
        const clampedStart = Math.min(startPos, 100 - width);
        let laneIndex = 0;

        while (laneIndex < lanes.length && clampedStart < lanes[laneIndex] + 3) {
          laneIndex += 1;
        }

        lanes[laneIndex] = Math.min(endPos, 100);
        return {
          phrase,
          startPos: clampedStart,
          width,
          laneIndex,
        };
      });
  };

  return (
    <div className="w-full h-full flex flex-col">
      {/* Time markers */}
      <div className="relative h-6 border-b border-border mb-2">
        {timeMarkers.map((marker, i) => (
          <div
            key={i}
            className="absolute text-xs text-muted-foreground transform -translate-x-1/2"
            style={{ left: `${marker.position}%` }}
          >
            {marker.label}
          </div>
        ))}
      </div>

      {/* Speaker rows */}
      <div className="flex-1 overflow-y-auto pr-1">
        <div className="flex flex-col gap-4">
        {speakers.map((speaker) => {
          const colors = getSpeakerStyle(speaker, speakerOrder);
          const speakerPhrasesFiltered = speakerPhrases[speaker] || [];
          const laidOutPhrases = layoutPhrases(speakerPhrasesFiltered);
          const laneCount = Math.max(
            laidOutPhrases.reduce((max, item) => Math.max(max, item.laneIndex + 1), 1),
            1
          );

          return (
            <div
              key={speaker}
              className="relative rounded-xl border border-border/60 bg-muted/20 px-4 pb-4 pt-10"
              style={{ minHeight: `${laneCount * 72 + 56}px` }}
            >
              {/* Speaker label */}
              <div
                className={`absolute left-4 top-3 text-xs font-semibold px-2 py-1 rounded ${colors.text} ${colors.bg} z-10`}
              >
                {getSpeakerLabel(speaker, speakerLabels)}
              </div>

              {/* Timeline track */}
              <div className="absolute inset-x-4 bottom-5 h-px bg-border" />

              {/* Current time indicator */}
              <div
                className="absolute right-4 top-10 bottom-4 w-0.5 bg-primary/50"
              />

              {/* Phrases */}
              <div className="relative h-full overflow-hidden">
                {laidOutPhrases.length === 0 && (
                  <div className="absolute inset-x-0 top-2 text-xs text-muted-foreground">
                    Waiting for {getSpeakerLabel(speaker, speakerLabels)}...
                  </div>
                )}
                {laidOutPhrases.map(({ phrase, startPos, width, laneIndex }) => {
                  const isHighlighted = highlightedPhrases?.has(phrase.id);
                  const isInterim = phrase.status === "interim";
                  const top = laneIndex * 72;

                  return (
                    <div
                      key={phrase.id}
                      className={`absolute transition-all duration-150 ${
                        isInterim ? "opacity-60" : ""
                      }`}
                      style={{
                        left: `${startPos}%`,
                        width: `${width}%`,
                        top,
                      }}
                    >
                      <div
                        className={`rounded-xl border px-3 py-2 shadow-sm backdrop-blur-sm ${colors.bg} ${
                          isHighlighted
                            ? "ring-2 ring-yellow-400 ring-offset-2 ring-offset-background"
                            : ""
                        }`}
                        style={{
                          backgroundColor: `${colors.line}1a`,
                          borderColor: `${colors.line}55`,
                          minWidth: "9rem",
                        }}
                      />
                      <div className="absolute inset-0 flex flex-col justify-between px-3 py-2">
                        <div
                          className={`text-[11px] font-medium uppercase tracking-wide ${colors.text} ${
                            isInterim ? "opacity-70" : ""
                          }`}
                        >
                          {isInterim ? "Live" : "Phrase"}
                        </div>
                        <div
                          className={`text-sm leading-snug whitespace-normal break-words ${
                            isInterim ? "italic opacity-80" : ""
                          }`}
                          title={phrase.text}
                        >
                          {phrase.text}
                        </div>
                        <div className="mt-2 h-1 rounded-full bg-border/40">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: "100%",
                              backgroundColor: colors.line,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center justify-center gap-4 pt-4 text-xs text-muted-foreground border-t border-border mt-2">
        <span>← older</span>
        <span className="px-2 py-0.5 rounded bg-primary/10">
          {windowSeconds}s window
        </span>
        <span>newer →</span>
      </div>
    </div>
  );
}
