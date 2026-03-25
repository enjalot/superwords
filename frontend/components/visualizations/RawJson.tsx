"use client";

import { Phrase } from "@/lib/game-engine";
import { PipelineMetrics } from "@/hooks/useWebSocket";

interface RawJsonProps {
  phrases: Phrase[];
  metrics?: PipelineMetrics[];
}

export function RawJson({ phrases, metrics = [] }: RawJsonProps) {
  if (phrases.length === 0 && metrics.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <p>Phrases and timing samples will appear here...</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 overflow-y-auto h-full">
      {metrics.length > 0 && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 font-mono text-xs">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
            Recent Metrics
          </div>
          <pre className="whitespace-pre-wrap overflow-x-auto">
            {JSON.stringify(metrics.slice(0, 10), null, 2)}
          </pre>
        </div>
      )}
      {phrases.map((phrase) => (
        <div
          key={phrase.id}
          className={`rounded-lg border p-3 font-mono text-xs ${
            phrase.status === "interim"
              ? "border-yellow-500/30 bg-yellow-500/5"
              : "border-border bg-muted/50"
          }`}
        >
          <pre className="whitespace-pre-wrap overflow-x-auto">
            {JSON.stringify(phrase, null, 2)}
          </pre>
        </div>
      ))}
    </div>
  );
}
