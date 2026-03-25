"use client";

import { useCallback, useState, useMemo, useEffect } from "react";
import { AudioRecorder } from "@/components/AudioRecorder";
import { ConfigPanel } from "@/components/ConfigPanel";
import { SpeakerSeedingPanel } from "@/components/SpeakerSeedingPanel";
import { VisualizationSwitcher } from "@/components/visualizations";
import {
  useWebSocket,
  PipelineMetrics,
  PlayerProfile,
  TranscriptItem,
  PhraseConfig,
} from "@/hooks/useWebSocket";
import { useGameEngine } from "@/hooks/useGameEngine";
import { GameEvent } from "@/lib/game-engine";
import { Button } from "@/components/ui/button";
import { Trash2, Zap } from "lucide-react";

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/transcribe";
const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function Home() {
  const [error, setError] = useState<string | null>(null);
  const [highlightedPhrases, setHighlightedPhrases] = useState<Set<string>>(new Set());
  const [showGameEvents, setShowGameEvents] = useState(false);
  const [metrics, setMetrics] = useState<PipelineMetrics[]>([]);
  const [players, setPlayers] = useState<PlayerProfile[]>([]);

  // Game engine for processing rules
  const handleGameEvent = useCallback((event: GameEvent) => {
    // Handle highlight effects
    if (event.type === "rule_triggered" && event.data.effects) {
      for (const effect of event.data.effects) {
        if (effect.type === "highlight" && event.data.phrase) {
          setHighlightedPhrases((prev) => {
            const next = new Set(prev);
            next.add(event.data.phrase!.id);
            return next;
          });

          // Remove highlight after 3 seconds
          setTimeout(() => {
            setHighlightedPhrases((prev) => {
              const next = new Set(prev);
              next.delete(event.data.phrase!.id);
              return next;
            });
          }, 3000);
        }
      }
    }
  }, []);

  const {
    phrases,
    events: gameEvents,
    processPhrase,
    reset: resetGameEngine,
  } = useGameEngine({
    onEvent: handleGameEvent,
  });

  // Handle incoming transcripts from WebSocket
  const handleTranscript = useCallback(
    (item: TranscriptItem) => {
      // Process through game engine
      processPhrase(item);
    },
    [processPhrase]
  );

  const handleConfig = useCallback((newConfig: PhraseConfig) => {
    // Config updated - could store or react to this
  }, []);

  const handleMetrics = useCallback((sample: PipelineMetrics) => {
    setMetrics((prev) => [sample, ...prev].slice(0, 120));
  }, []);

  const handleError = useCallback((errorMsg: string) => {
    setError(errorMsg);
    setTimeout(() => setError(null), 5000);
  }, []);

  const {
    isConnected,
    isConnecting,
    config: serverConfig,
    connect,
    disconnect,
    sendAudio,
    sendSpeakerProfiles,
    updateConfig,
  } = useWebSocket({
    url: WS_URL,
    onTranscript: handleTranscript,
    onConfig: handleConfig,
    onMetrics: handleMetrics,
    onError: handleError,
  });

  const clearAll = useCallback(() => {
    resetGameEngine();
    setHighlightedPhrases(new Set());
    setMetrics([]);
  }, [resetGameEngine]);

  useEffect(() => {
    if (isConnected) {
      sendSpeakerProfiles(
        players
          .filter((player) => player.embedding.length > 0)
          .map(({ speaker_id, label, embedding }) => ({
            speaker_id,
            label,
            embedding,
          }))
      );
    }
  }, [isConnected, sendSpeakerProfiles, players]);

  // Stats
  const stats = useMemo(() => {
    const finalCount = phrases.filter((t) => t.status === "final").length;
    const interimCount = phrases.filter((t) => t.status === "interim").length;
    const totalWords = phrases.reduce((sum, t) => sum + (t.word_count || 0), 0);
    const speakers = new Set(phrases.map((t) => t.speaker)).size;
    const rulesTriggered = gameEvents.filter((e) => e.type === "rule_triggered").length;
    const recentMetrics = metrics.slice(0, 20);
    const avgProcessingMs =
      recentMetrics.length > 0
        ? recentMetrics.reduce((sum, item) => sum + item.server.total_processing_ms, 0) /
          recentMetrics.length
        : 0;
    const avgEndToEndMs =
      recentMetrics.length > 0
        ? recentMetrics.reduce((sum, item) => sum + (item.end_to_end_ms || 0), 0) /
          recentMetrics.length
        : 0;

    return {
      finalCount,
      interimCount,
      totalWords,
      speakers,
      rulesTriggered,
      avgProcessingMs,
      avgEndToEndMs,
    };
  }, [phrases, gameEvents, metrics]);

  const speakerLabels = useMemo(
    () =>
      Object.fromEntries(
        players.map((player) => [player.speaker_id, player.label])
      ),
    [players]
  );

  const speakerOrder = useMemo(
    () => players.map((player) => player.speaker_id),
    [players]
  );

  return (
    <main className="flex min-h-screen flex-col p-4 md:p-6">
      <header className="mb-4 text-center">
        <h1 className="text-2xl font-bold tracking-tight">Superwords</h1>
        <p className="text-sm text-muted-foreground">
          Real-time audio captioning with speaker diarization
        </p>
      </header>

      <div className="mx-auto w-full max-w-5xl flex-1 flex flex-col gap-3">
        {/* Top controls row */}
        <div className="flex items-center justify-between gap-4">
          {/* Recording controls */}
          <AudioRecorder
            isConnected={isConnected}
            isConnecting={isConnecting}
            onConnect={connect}
            onDisconnect={disconnect}
            onAudioData={sendAudio}
          />

          {/* Action buttons */}
          <div className="flex items-center gap-2">
            <Button
              variant={showGameEvents ? "default" : "outline"}
              size="sm"
              onClick={() => setShowGameEvents(!showGameEvents)}
              className="gap-2"
            >
              <Zap size={14} />
              <span className="hidden sm:inline">Rules</span>
              {stats.rulesTriggered > 0 && (
                <span className="ml-1 bg-primary-foreground text-primary px-1.5 py-0.5 rounded text-xs">
                  {stats.rulesTriggered}
                </span>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={clearAll}
              disabled={phrases.length === 0}
            >
              <Trash2 size={14} className="mr-2" />
              Clear
            </Button>
          </div>
        </div>

        {/* Configuration panel */}
        <ConfigPanel
          config={serverConfig}
          onConfigChange={updateConfig}
          isConnected={isConnected}
        />

        <SpeakerSeedingPanel
          apiUrl={API_URL}
          onPlayersChange={setPlayers}
        />

        {/* Error display */}
        {error && (
          <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {/* Game events panel (collapsible) */}
        {showGameEvents && gameEvents.length > 0 && (
          <div className="rounded-lg border border-border bg-muted/30 p-3 max-h-32 overflow-y-auto">
            <div className="text-xs font-semibold text-muted-foreground mb-2">
              Recent Rule Triggers
            </div>
            <div className="space-y-1">
              {gameEvents
                .filter((e) => e.type === "rule_triggered")
                .slice(0, 5)
                .map((event, i) => (
                  <div
                    key={i}
                    className="text-xs flex items-center gap-2 text-muted-foreground"
                  >
                    <Zap size={12} className="text-yellow-500" />
                    <span className="font-medium">{event.data.rule?.name}</span>
                    <span className="text-muted-foreground/50">|</span>
                    <span className="truncate max-w-[200px]">
                      {event.data.result?.message}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Main visualization area */}
        <section className="flex-1 min-h-[500px] rounded-lg border border-border bg-card overflow-hidden">
          <VisualizationSwitcher
            phrases={phrases}
            metrics={metrics}
            highlightedPhrases={highlightedPhrases}
            speakerLabels={speakerLabels}
            speakerOrder={speakerOrder}
          />
        </section>

        {/* Stats footer */}
        <footer className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
          <span>{stats.finalCount} final</span>
          <span className="text-muted-foreground/50">|</span>
          <span>{stats.interimCount} interim</span>
          <span className="text-muted-foreground/50">|</span>
          <span>{stats.totalWords} words</span>
          <span className="text-muted-foreground/50">|</span>
          <span>
            {stats.speakers} speaker{stats.speakers !== 1 ? "s" : ""}
          </span>
          {metrics.length > 0 && (
            <>
              <span className="text-muted-foreground/50">|</span>
              <span>{Math.round(stats.avgProcessingMs)}ms proc</span>
              <span className="text-muted-foreground/50">|</span>
              <span>{Math.round(stats.avgEndToEndMs)}ms end-to-end</span>
            </>
          )}
          {stats.rulesTriggered > 0 && (
            <>
              <span className="text-muted-foreground/50">|</span>
              <span className="text-yellow-600 dark:text-yellow-400">
                {stats.rulesTriggered} rules triggered
              </span>
            </>
          )}
        </footer>
      </div>
    </main>
  );
}
