"use client";

import { useCallback, useRef, useState, useEffect } from "react";

// Phrase detection configuration - matches backend PhraseConfig
export interface PhraseConfig {
  silence_threshold_ms: number;
  end_punctuation_marks: string[];
  pause_punctuation_marks: string[];
  min_words_for_phrase: number;
  max_words_before_force: number;
  max_phrase_duration_ms: number;
  min_phrase_duration_ms: number;
  low_confidence_threshold: number;
  emit_interim: boolean;
  interim_update_interval_ms: number;
  emit_on_speaker_change: boolean;
}

// Default config values
export const DEFAULT_PHRASE_CONFIG: PhraseConfig = {
  silence_threshold_ms: 300,
  end_punctuation_marks: [".", "?", "!"],
  pause_punctuation_marks: [",", ";", ":"],
  min_words_for_phrase: 2,
  max_words_before_force: 15,
  max_phrase_duration_ms: 5000,
  min_phrase_duration_ms: 200,
  low_confidence_threshold: 0.5,
  emit_interim: true,
  interim_update_interval_ms: 300,
  emit_on_speaker_change: true,
};

export type PhraseStatus = "interim" | "final";

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
  confidence: number;
}

export interface AudioChunkMeta {
  chunk_id: string;
  chunk_index: number;
  chunk_started_at: number;
  chunk_ended_at: number;
  chunk_duration_ms: number;
  snapshot_started_at: number;
  snapshot_duration_ms: number;
  delta_bytes: number;
  blob_bytes: number;
  mime_type: string;
  timeslice_ms: number;
  base64_encode_ms?: number;
  client_sent_at?: number;
}

export interface PipelineMetrics {
  chunk_id: string;
  chunk_index: number | null;
  audio_bytes: number;
  chunk_audio_ms?: number;
  audio_duration_ms: number;
  processed_audio_before_ms: number;
  processed_audio_after_ms?: number;
  transcription_window_ms: number;
  transcription_offset_ms: number;
  diarization_window_ms: number;
  phrases_emitted: number;
  speaker: string;
  whisper_model: string;
  diarization_mode: string;
  embedding_mode?: string;
  speaker_source?: string;
  seed_label?: string;
  seed_similarity?: number;
  transcript_preview?: string;
  client: Partial<AudioChunkMeta>;
  server: {
    received_at: number;
    audio_decode_ms: number;
    transcription_ms: number;
    diarization_ms: number;
    embedding_ms?: number;
    phrase_detection_ms: number;
    total_processing_ms: number;
    sent_at?: number;
  };
  client_receive_at?: number;
  server_to_client_ms?: number;
  round_trip_ms?: number;
  end_to_end_ms?: number;
}

export interface SpeakerSeedProfile {
  speaker_id: string;
  label: string;
  embedding: number[];
}

export interface PlayerProfile extends SpeakerSeedProfile {
  sample_audio_data_url?: string;
  created_at?: number;
  updated_at?: number;
}

export interface SpeakerProfileStatus {
  seeded: boolean;
  count: number;
  profiles: SpeakerSeedProfile[];
}

export interface TranscriptItem {
  id: string;
  text: string;
  speaker: string;
  start: number;  // Unix timestamp in ms
  end: number;    // Unix timestamp in ms
  status: PhraseStatus;
  word_count: number;
  words: TranscriptWord[];
}

interface WebSocketMessage {
  type: "transcript" | "config" | "metrics" | "speaker_profiles" | "error" | "stopped";
  data?: TranscriptItem | PhraseConfig | PipelineMetrics | SpeakerProfileStatus;
  message?: string;
}

interface UseWebSocketOptions {
  url: string;
  onTranscript?: (item: TranscriptItem) => void;
  onConfig?: (config: PhraseConfig) => void;
  onMetrics?: (metrics: PipelineMetrics) => void;
  onSpeakerProfiles?: (status: SpeakerProfileStatus) => void;
  onError?: (error: string) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
}

export function useWebSocket({
  url,
  onTranscript,
  onConfig,
  onMetrics,
  onSpeakerProfiles,
  onError,
  onConnect,
  onDisconnect,
}: UseWebSocketOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [config, setConfig] = useState<PhraseConfig>(DEFAULT_PHRASE_CONFIG);
  const [speakerProfiles, setSpeakerProfiles] = useState<SpeakerProfileStatus>({
    seeded: false,
    count: 0,
    profiles: [],
  });
  const wsRef = useRef<WebSocket | null>(null);
  const stopTimeoutRef = useRef<number | null>(null);
  const closeAfterStopRef = useRef(false);
  const pendingChunksRef = useRef(0);
  const MAX_PENDING_CHUNKS = 2;

  const connect = useCallback(() => {
    if (
      wsRef.current?.readyState === WebSocket.OPEN ||
      wsRef.current?.readyState === WebSocket.CONNECTING
    ) {
      return;
    }

    setIsConnecting(true);

    const ws = new WebSocket(url);

    ws.onopen = () => {
      setIsConnected(true);
      setIsConnecting(false);
      pendingChunksRef.current = 0;
      onConnect?.();
    };

    ws.onclose = () => {
      setIsConnected(false);
      setIsConnecting(false);
      closeAfterStopRef.current = false;
      if (stopTimeoutRef.current !== null) {
        window.clearTimeout(stopTimeoutRef.current);
        stopTimeoutRef.current = null;
      }
      wsRef.current = null;
      onDisconnect?.();
    };

    ws.onerror = (event) => {
      console.error("WebSocket error:", event);
      onError?.("WebSocket connection error");
      setIsConnecting(false);
    };

    ws.onmessage = (event) => {
      try {
        const message: WebSocketMessage = JSON.parse(event.data);

        if (message.type === "transcript" && message.data) {
          onTranscript?.(message.data as TranscriptItem);
        } else if (message.type === "config" && message.data) {
          const newConfig = message.data as PhraseConfig;
          setConfig(newConfig);
          onConfig?.(newConfig);
        } else if (message.type === "metrics" && message.data) {
          pendingChunksRef.current = Math.max(0, pendingChunksRef.current - 1);
          const metrics = message.data as PipelineMetrics;
          const receivedAt = Date.now();
          const enrichedMetrics: PipelineMetrics = {
            ...metrics,
            client_receive_at: receivedAt,
            server_to_client_ms: metrics.server.sent_at
              ? receivedAt - metrics.server.sent_at
              : undefined,
            round_trip_ms: metrics.client.client_sent_at
              ? receivedAt - metrics.client.client_sent_at
              : undefined,
            end_to_end_ms: metrics.client.chunk_ended_at
              ? receivedAt - metrics.client.chunk_ended_at
              : undefined,
          };
          onMetrics?.(enrichedMetrics);
        } else if (message.type === "speaker_profiles" && message.data) {
          const status = message.data as SpeakerProfileStatus;
          setSpeakerProfiles(status);
          onSpeakerProfiles?.(status);
        } else if (message.type === "error" && message.message) {
          onError?.(message.message);
        } else if (message.type === "stopped" && closeAfterStopRef.current) {
          closeAfterStopRef.current = false;
          ws.close();
        }
      } catch (e) {
        console.error("Failed to parse WebSocket message:", e);
      }
    };

    wsRef.current = ws;
  }, [url, onConnect, onDisconnect, onError, onTranscript, onConfig, onMetrics, onSpeakerProfiles]);

  const disconnect = useCallback(() => {
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        closeAfterStopRef.current = true;
        wsRef.current.send(JSON.stringify({ type: "stop" }));
        stopTimeoutRef.current = window.setTimeout(() => {
          if (wsRef.current) {
            closeAfterStopRef.current = false;
            wsRef.current.close();
          }
        }, 1000);
        return;
      }
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const sendAudio = useCallback((audioData: Blob, meta: AudioChunkMeta) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    // Backpressure: drop chunk if server is behind
    if (pendingChunksRef.current >= MAX_PENDING_CHUNKS) {
      console.warn(`Dropping audio chunk: ${pendingChunksRef.current} chunks pending`);
      return;
    }

    // Convert Blob to base64
    const reader = new FileReader();
    const encodeStartedAt = performance.now();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.split(",")[1];
      const clientSentAt = Date.now();
      const enrichedMeta: AudioChunkMeta = {
        ...meta,
        base64_encode_ms: Math.round((performance.now() - encodeStartedAt) * 100) / 100,
        client_sent_at: clientSentAt,
      };

      pendingChunksRef.current += 1;
      wsRef.current?.send(
        JSON.stringify({
          type: "audio",
          data: base64,
          meta: enrichedMeta,
        })
      );
    };
    reader.readAsDataURL(audioData);
  }, []);

  const updateConfig = useCallback((newConfig: Partial<PhraseConfig>) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      console.warn("Cannot update config: WebSocket not connected");
      return;
    }

    const mergedConfig = { ...config, ...newConfig };
    wsRef.current.send(
      JSON.stringify({
        type: "config",
        data: mergedConfig,
      })
    );
  }, [config]);

  const requestConfig = useCallback(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    wsRef.current.send(JSON.stringify({ type: "get_config" }));
  }, []);

  const sendSpeakerProfiles = useCallback((profiles: SpeakerSeedProfile[]) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    wsRef.current.send(
      JSON.stringify({
        type: "speaker_profiles",
        data: { profiles },
      })
    );
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (stopTimeoutRef.current !== null) {
        window.clearTimeout(stopTimeoutRef.current);
      }
    };
  }, []);

  return {
    isConnected,
    isConnecting,
    config,
    speakerProfiles,
    connect,
    disconnect,
    sendAudio,
    sendSpeakerProfiles,
    updateConfig,
    requestConfig,
  };
}
