"use client";

import { TranscriptItem } from "@/hooks/useWebSocket";
import { useMemo } from "react";

interface TranscriptListProps {
  items: TranscriptItem[];
  showRaw?: boolean;
}

// Speaker color mapping
const SPEAKER_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  SPEAKER_0: {
    bg: "bg-blue-500/10",
    border: "border-blue-500/30",
    text: "text-blue-600 dark:text-blue-400",
  },
  SPEAKER_1: {
    bg: "bg-green-500/10",
    border: "border-green-500/30",
    text: "text-green-600 dark:text-green-400",
  },
  SPEAKER_2: {
    bg: "bg-purple-500/10",
    border: "border-purple-500/30",
    text: "text-purple-600 dark:text-purple-400",
  },
  SPEAKER_3: {
    bg: "bg-orange-500/10",
    border: "border-orange-500/30",
    text: "text-orange-600 dark:text-orange-400",
  },
};

function getSpeakerColors(speaker: string) {
  return (
    SPEAKER_COLORS[speaker] || {
      bg: "bg-gray-500/10",
      border: "border-gray-500/30",
      text: "text-gray-600 dark:text-gray-400",
    }
  );
}

function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDuration(startMs: number, endMs: number): string {
  const durationMs = endMs - startMs;
  if (durationMs < 1000) {
    return `${durationMs}ms`;
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
}

export function TranscriptList({ items, showRaw = false }: TranscriptListProps) {
  // Group consecutive items by speaker for a cleaner display
  const groupedItems = useMemo(() => {
    if (showRaw) return null;

    const groups: Array<{
      speaker: string;
      items: TranscriptItem[];
      startMs: number;
      endMs: number;
    }> = [];

    for (const item of items) {
      const lastGroup = groups[groups.length - 1];

      // Start new group if speaker changed or if this is a final after interim
      if (
        !lastGroup ||
        lastGroup.speaker !== item.speaker ||
        (lastGroup.items[0].status === "interim" && item.status === "final")
      ) {
        groups.push({
          speaker: item.speaker,
          items: [item],
          startMs: item.start,
          endMs: item.end,
        });
      } else {
        lastGroup.items.push(item);
        lastGroup.endMs = Math.max(lastGroup.endMs, item.end);
      }
    }

    return groups;
  }, [items, showRaw]);

  if (items.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <p>Transcripts will appear here...</p>
      </div>
    );
  }

  // Raw JSON view
  if (showRaw) {
    return (
      <div className="flex flex-col gap-2 overflow-y-auto max-h-[600px]">
        {items.map((item) => (
          <div
            key={item.id}
            className={`rounded-lg border p-3 font-mono text-xs ${
              item.status === "interim"
                ? "border-yellow-500/30 bg-yellow-500/5"
                : "border-border bg-muted/50"
            }`}
          >
            <pre className="whitespace-pre-wrap overflow-x-auto">
              {JSON.stringify(item, null, 2)}
            </pre>
          </div>
        ))}
      </div>
    );
  }

  // Formatted view
  return (
    <div className="flex flex-col gap-3 overflow-y-auto max-h-[600px]">
      {groupedItems?.map((group, groupIndex) => {
        const colors = getSpeakerColors(group.speaker);
        const latestItem = group.items[0]; // Items are in reverse chronological order
        const isInterim = latestItem.status === "interim";

        return (
          <div
            key={`group-${groupIndex}-${latestItem.id}`}
            className={`rounded-lg border p-3 transition-all ${colors.bg} ${colors.border} ${
              isInterim ? "opacity-70" : ""
            }`}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold ${colors.text}`}>
                  {group.speaker.replace("_", " ")}
                </span>
                {isInterim && (
                  <span className="text-xs bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 px-1.5 py-0.5 rounded">
                    typing...
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{formatTimestamp(latestItem.start)}</span>
                <span className="text-muted-foreground/50">|</span>
                <span>{formatDuration(group.startMs, group.endMs)}</span>
              </div>
            </div>

            {/* Text content */}
            <p className={`text-sm ${isInterim ? "italic" : ""}`}>
              {group.items.map((item) => item.text).join(" ")}
            </p>

            {/* Word count */}
            <div className="mt-2 text-xs text-muted-foreground">
              {group.items.reduce((sum, item) => sum + item.word_count, 0)} words
            </div>
          </div>
        );
      })}
    </div>
  );
}
