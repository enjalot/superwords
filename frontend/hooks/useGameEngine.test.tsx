import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useGameEngine } from "@/hooks/useGameEngine";
import type { Phrase } from "@/lib/game-engine";

describe("useGameEngine", () => {
  it("replaces an interim phrase with its final revision", () => {
    const { result } = renderHook(() => useGameEngine());

    const interim: Phrase = {
      id: "phrase-1",
      text: "hello",
      speaker: "SPEAKER_0",
      start: 1_000,
      end: 1_400,
      status: "interim",
      word_count: 1,
      words: [
        { text: "hello", start: 1_000, end: 1_400, confidence: 0.9 },
      ],
    };

    const final: Phrase = {
      ...interim,
      text: "hello world",
      end: 2_000,
      status: "final",
      word_count: 2,
      words: [
        { text: "hello", start: 1_000, end: 1_400, confidence: 0.9 },
        { text: "world", start: 1_450, end: 2_000, confidence: 0.95 },
      ],
    };

    act(() => {
      result.current.processPhrase(interim);
      result.current.processPhrase(final);
    });

    expect(result.current.phrases).toHaveLength(1);
    expect(result.current.phrases[0]).toMatchObject({
      id: "phrase-1",
      status: "final",
      text: "hello world",
      word_count: 2,
    });
  });
});
