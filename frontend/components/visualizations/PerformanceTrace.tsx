"use client";

import { PipelineMetrics } from "@/hooks/useWebSocket";

interface PerformanceTraceProps {
  metrics: PipelineMetrics[];
}

function formatMs(value?: number) {
  if (value === undefined || Number.isNaN(value)) return "--";
  return `${Math.round(value)}ms`;
}

export function PerformanceTrace({ metrics }: PerformanceTraceProps) {
  if (metrics.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <p>Performance samples will appear here...</p>
      </div>
    );
  }

  const recent = metrics.slice(0, 24);
  const maxTotal = Math.max(...recent.map((item) => item.server.total_processing_ms), 1);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto">
      <div className="grid gap-3 md:grid-cols-5">
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Whisper</div>
          <div className="mt-1 text-lg font-semibold">{recent[0]?.whisper_model}</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Diarization</div>
          <div className="mt-1 text-lg font-semibold">{recent[0]?.diarization_mode}</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Embedding</div>
          <div className="mt-1 text-lg font-semibold">{recent[0]?.embedding_mode ?? "--"}</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Avg Processing</div>
          <div className="mt-1 text-lg font-semibold">
            {formatMs(
              recent.reduce((sum, item) => sum + item.server.total_processing_ms, 0) / recent.length
            )}
          </div>
        </div>
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Avg End-to-End</div>
          <div className="mt-1 text-lg font-semibold">
            {formatMs(
              recent.reduce((sum, item) => sum + (item.end_to_end_ms || 0), 0) / recent.length
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {recent.map((item) => {
          // ML tasks run in parallel, so individual times overlap.
          // Show decode + max(transcription, diarization, embedding) + phrase as the bar.
          const mlMax = Math.max(
            item.server.transcription_ms,
            item.server.diarization_ms,
            item.server.embedding_ms ?? 0,
          );
          const totalWidth = `${(item.server.total_processing_ms / maxTotal) * 100}%`;
          const decodeWidth = `${(item.server.audio_decode_ms / maxTotal) * 100}%`;
          const mlWidth = `${(mlMax / maxTotal) * 100}%`;
          const phraseWidth = `${(item.server.phrase_detection_ms / maxTotal) * 100}%`;

          return (
            <div key={item.chunk_id} className="rounded-xl border border-border/60 bg-card p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-semibold">Chunk {item.chunk_index ?? "?"}</span>
                <span className="text-muted-foreground">{item.chunk_audio_ms ?? item.audio_duration_ms}ms chunk</span>
                <span className="text-muted-foreground">{item.audio_duration_ms}ms total</span>
                <span className="text-muted-foreground">{item.speaker}</span>
                <span className="text-muted-foreground">{item.speaker_source ?? "diarization"}</span>
                <span className="text-muted-foreground">{formatMs(item.end_to_end_ms)}</span>
                <span className="text-muted-foreground">{item.phrases_emitted} phrases</span>
              </div>
              <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-muted">
                <div className="flex h-full" style={{ width: totalWidth }}>
                  <div className="h-full bg-slate-400" style={{ width: decodeWidth }} title="decode" />
                  <div
                    className="h-full bg-blue-500"
                    style={{ width: mlWidth }}
                    title="ML (parallel)"
                  />
                  <div
                    className="h-full bg-amber-500"
                    style={{ width: phraseWidth }}
                    title="phrase detection"
                  />
                </div>
              </div>
              <div className="mt-3 grid gap-2 text-xs text-muted-foreground md:grid-cols-5">
                <span>decode {formatMs(item.server.audio_decode_ms)}</span>
                <span>transcribe {formatMs(item.server.transcription_ms)}</span>
                <span>diarize {formatMs(item.server.diarization_ms)}</span>
                <span>embed {formatMs(item.server.embedding_ms)}</span>
                <span>phrase {formatMs(item.server.phrase_detection_ms)}</span>
              </div>
              <div className="mt-2 grid gap-2 text-xs text-muted-foreground md:grid-cols-3">
                <span>client encode {formatMs(item.client.base64_encode_ms)}</span>
                <span>server total {formatMs(item.server.total_processing_ms)}</span>
                <span>server→UI {formatMs(item.server_to_client_ms)}</span>
              </div>
              {item.seed_label && (
                <div className="mt-2 text-xs text-muted-foreground">
                  matched {item.seed_label} at {item.seed_similarity?.toFixed(3)}
                </div>
              )}
              {item.transcript_preview && (
                <div className="mt-2 text-sm text-muted-foreground">{item.transcript_preview}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
