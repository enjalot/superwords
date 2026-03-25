"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlayerProfile } from "@/hooks/useWebSocket";
import {
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";

const STORAGE_KEY = "superwords-players";
const PASSAGE = "Red balloons drift over quiet water every Tuesday morning.";

interface SpeakerSeedingPanelProps {
  apiUrl: string;
  onPlayersChange: (players: PlayerProfile[]) => void;
}

function makeDefaultPlayers(): PlayerProfile[] {
  const now = Date.now();
  return [
    {
      speaker_id: "speaker_a",
      label: "Speaker A",
      embedding: [],
      created_at: now,
      updated_at: now,
    },
    {
      speaker_id: "speaker_b",
      label: "Speaker B",
      embedding: [],
      created_at: now,
      updated_at: now,
    },
  ];
}

function normalizePlayers(players: PlayerProfile[]): PlayerProfile[] {
  if (players.length === 0) {
    return makeDefaultPlayers();
  }

  return players.map((player) => ({
    ...player,
    embedding: player.embedding || [],
  }));
}

function loadStoredPlayers(): PlayerProfile[] {
  if (typeof window === "undefined") return makeDefaultPlayers();

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return makeDefaultPlayers();

  try {
    return normalizePlayers(JSON.parse(raw) as PlayerProfile[]);
  } catch {
    return makeDefaultPlayers();
  }
}

function saveStoredPlayers(players: PlayerProfile[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(players));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function createPlayer(): PlayerProfile {
  const now = Date.now();
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  return {
    speaker_id: `player_${suffix}`,
    label: "New Player",
    embedding: [],
    created_at: now,
    updated_at: now,
  };
}

export function SpeakerSeedingPanel({ apiUrl, onPlayersChange }: SpeakerSeedingPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [recordingSpeakerId, setRecordingSpeakerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});

  useEffect(() => {
    const stored = loadStoredPlayers();
    setPlayers(stored);
    onPlayersChange(stored);
  }, [onPlayersChange]);

  const persistPlayers = useCallback(
    (updater: (current: PlayerProfile[]) => PlayerProfile[]) => {
      setPlayers((current) => {
        const next = normalizePlayers(updater(current));
        saveStoredPlayers(next);
        onPlayersChange(next);
        return next;
      });
    },
    [onPlayersChange]
  );

  const stopRecorder = useCallback(async () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const enrollSpeaker = useCallback(
    async (player: PlayerProfile, blob: Blob) => {
      setIsSaving(true);
      setError(null);

      try {
        const dataUrl = await blobToDataUrl(blob);
        const audio = dataUrl.split(",")[1];
        const response = await fetch(`${apiUrl}/speaker-profile`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            speaker_id: player.speaker_id,
            label: player.label,
            audio,
          }),
        });
        const payload = await response.json();
        if (!payload.ok) {
          throw new Error(payload.message || "Failed to enroll speaker");
        }

        persistPlayers((current) =>
          current.map((entry) =>
            entry.speaker_id === player.speaker_id
              ? {
                  ...entry,
                  embedding: payload.profile.embedding,
                  sample_audio_data_url: dataUrl,
                  updated_at: Date.now(),
                }
              : entry
          )
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to enroll speaker");
      } finally {
        setIsSaving(false);
        setRecordingSpeakerId(null);
      }
    },
    [apiUrl, persistPlayers]
  );

  const handleToggleRecording = useCallback(
    async (player: PlayerProfile) => {
      if (recordingSpeakerId === player.speaker_id) {
        await stopRecorder();
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      setRecordingSpeakerId(player.speaker_id);
      setError(null);

      const recorder = new MediaRecorder(stream, {
        mimeType: "audio/webm;codecs=opus",
      });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        chunksRef.current = [];
        await enrollSpeaker(player, blob);
      };

      recorder.start();
    },
    [enrollSpeaker, recordingSpeakerId, stopRecorder]
  );

  const seededCount = useMemo(
    () => players.filter((player) => player.embedding.length > 0).length,
    [players]
  );

  const handleRename = useCallback(
    (speakerId: string, label: string) => {
      persistPlayers((current) =>
        current.map((player) =>
          player.speaker_id === speakerId
            ? {
                ...player,
                label,
                updated_at: Date.now(),
              }
            : player
        )
      );
    },
    [persistPlayers]
  );

  const handleAddPlayer = useCallback(() => {
    persistPlayers((current) => [...current, createPlayer()]);
  }, [persistPlayers]);

  const handleRemovePlayer = useCallback(
    (speakerId: string) => {
      persistPlayers((current) => current.filter((player) => player.speaker_id !== speakerId));
    },
    [persistPlayers]
  );

  const handleClearSeeds = useCallback(() => {
    persistPlayers((current) =>
      current.map((player) => ({
        ...player,
        embedding: [],
        sample_audio_data_url: undefined,
        updated_at: Date.now(),
      }))
    );
  }, [persistPlayers]);

  const handlePlaySample = useCallback((speakerId: string) => {
    audioRefs.current[speakerId]?.play().catch(() => undefined);
  }, []);

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => setIsExpanded((value) => !value)}
        className="flex w-full items-center justify-between p-4 hover:bg-accent/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="font-medium">Players & Speaker Seeds</span>
          <span
            className={`rounded px-2 py-0.5 text-xs ${
              seededCount > 0
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            }`}
          >
            {seededCount}/{players.length} seeded
          </span>
        </div>
        {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {isExpanded && (
        <div className="space-y-4 border-t border-border p-4">
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-sm text-muted-foreground">
            Ask each player to read this passage once:
            <div className="mt-2 font-medium text-foreground">"{PASSAGE}"</div>
          </div>

          <div className="space-y-3">
            {players.map((player) => {
              const isRecording = recordingSpeakerId === player.speaker_id;
              const isSeeded = player.embedding.length > 0;

              return (
                <div key={player.speaker_id} className="rounded-lg border border-border/60 bg-muted/20 p-3">
                  <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-start">
                    <div className="space-y-2">
                      <label className="block text-xs uppercase tracking-wide text-muted-foreground">
                        Display Name
                      </label>
                      <input
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        value={player.label}
                        onChange={(event) => handleRename(player.speaker_id, event.target.value)}
                      />
                      <div className="text-[11px] text-muted-foreground">
                        ID: <span className="font-mono">{player.speaker_id}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant={isRecording ? "destructive" : "outline"}
                        onClick={() => void handleToggleRecording(player)}
                        disabled={isSaving && !isRecording}
                      >
                        {isRecording ? <MicOff size={14} className="mr-2" /> : <Mic size={14} className="mr-2" />}
                        {isRecording ? "Stop" : isSeeded ? "Re-record" : "Record"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handlePlaySample(player.speaker_id)}
                        disabled={!player.sample_audio_data_url}
                      >
                        <Play size={14} className="mr-2" />
                        Play
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleRemovePlayer(player.speaker_id)}
                        disabled={players.length <= 1}
                      >
                        <Trash2 size={14} className="mr-2" />
                        Remove
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span>{isSeeded ? `Seeded as ${player.label}` : "No voice sample recorded yet"}</span>
                    {player.sample_audio_data_url && (
                      <audio
                        ref={(element) => {
                          audioRefs.current[player.speaker_id] = element;
                        }}
                        src={player.sample_audio_data_url}
                        preload="metadata"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground">
              Players live in browser local storage. Seeded players are used for labels, colors, and speaker matching.
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={handleAddPlayer}>
                <Plus size={14} className="mr-2" />
                Add Player
              </Button>
              <Button variant="outline" size="sm" onClick={handleClearSeeds}>
                <RotateCcw size={14} className="mr-2" />
                Clear Seeds
              </Button>
            </div>
          </div>

          {error && <div className="text-sm text-destructive">{error}</div>}
        </div>
      )}
    </div>
  );
}
