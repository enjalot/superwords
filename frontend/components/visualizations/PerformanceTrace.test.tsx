import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PerformanceTrace } from "@/components/visualizations/PerformanceTrace";
import type { PipelineMetrics } from "@/hooks/useWebSocket";

describe("PerformanceTrace", () => {
  it("renders timing samples and model metadata", () => {
    const metrics: PipelineMetrics[] = [
      {
        chunk_id: "chunk-1",
        chunk_index: 1,
        audio_bytes: 2048,
        audio_duration_ms: 2000,
        processed_audio_before_ms: 0,
        processed_audio_after_ms: 2000,
        transcription_window_ms: 2000,
        transcription_offset_ms: 0,
        diarization_window_ms: 2000,
        phrases_emitted: 1,
        speaker: "SPEAKER_0",
        whisper_model: "medium",
        diarization_mode: "fallback_no_hf_token",
        transcript_preview: "hello world",
        client: {
          chunk_id: "chunk-1",
          chunk_index: 1,
          chunk_started_at: 1000,
          chunk_ended_at: 3000,
          chunk_duration_ms: 2000,
          snapshot_started_at: 1000,
          snapshot_duration_ms: 2000,
          delta_bytes: 1024,
          blob_bytes: 2048,
          mime_type: "audio/webm",
          timeslice_ms: 2000,
          base64_encode_ms: 12,
          client_sent_at: 3012,
        },
        server: {
          received_at: 3020,
          audio_decode_ms: 18,
          transcription_ms: 140,
          diarization_ms: 60,
          phrase_detection_ms: 4,
          total_processing_ms: 230,
          sent_at: 3260,
        },
        client_receive_at: 3275,
        server_to_client_ms: 15,
        round_trip_ms: 263,
        end_to_end_ms: 275,
      },
    ];

    render(<PerformanceTrace metrics={metrics} />);

    expect(screen.getByText("medium")).toBeInTheDocument();
    expect(screen.getByText("fallback_no_hf_token")).toBeInTheDocument();
    expect(screen.getByText("Chunk 1")).toBeInTheDocument();
    expect(screen.getByText("hello world")).toBeInTheDocument();
  });
});
