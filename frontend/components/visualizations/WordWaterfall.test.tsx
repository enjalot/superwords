import React from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WordWaterfall } from "@/components/visualizations/WordWaterfall";
import type { Phrase } from "@/lib/game-engine";

describe("WordWaterfall", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders dynamic speaker columns from word payloads", () => {
    const now = Date.now();
    const phrases: Phrase[] = [
      {
        id: "p1",
        text: "alpha",
        speaker: "speaker_a",
        start: now - 500,
        end: now - 100,
        status: "final",
        word_count: 1,
        words: [{ text: "alpha", start: now - 500, end: now - 100, confidence: 0.9 }],
      },
      {
        id: "p2",
        text: "beta",
        speaker: "speaker_b",
        start: now - 700,
        end: now - 300,
        status: "final",
        word_count: 1,
        words: [{ text: "beta", start: now - 700, end: now - 300, confidence: 0.9 }],
      },
      {
        id: "p3",
        text: "gamma",
        speaker: "speaker_c",
        start: now - 900,
        end: now - 200,
        status: "final",
        word_count: 1,
        words: [{ text: "gamma", start: now - 900, end: now - 200, confidence: 0.9 }],
      },
    ];

    render(
      <WordWaterfall
        phrases={phrases}
        speakerOrder={["speaker_a", "speaker_b", "speaker_c"]}
        speakerLabels={{
          speaker_a: "Speaker A",
          speaker_b: "Speaker B",
          speaker_c: "Speaker C",
        }}
      />
    );

    expect(screen.getByText("Speaker A")).toBeInTheDocument();
    expect(screen.getByText("Speaker B")).toBeInTheDocument();
    expect(screen.getByText("Speaker C")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.getByText("beta")).toBeInTheDocument();
    expect(screen.getByText("gamma")).toBeInTheDocument();
  });
});
