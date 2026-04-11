"use client";

import { useCallback, useRef, useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Mic, MicOff, Loader2 } from "lucide-react";
import { AudioChunkMeta } from "@/hooks/useWebSocket";

interface AudioRecorderProps {
  isConnected: boolean;
  isConnecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onAudioData: (data: Blob, meta: AudioChunkMeta) => void;
}

export function AudioRecorder({
  isConnected,
  isConnecting,
  onConnect,
  onDisconnect,
  onAudioData,
}: AudioRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wantRecording, setWantRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const chunkTimerRef = useRef<number | null>(null);
  const isRecordingRef = useRef(false);
  const recordingStartedAtRef = useRef<number>(0);
  const lastChunkEndedAtRef = useRef<number>(0);
  const chunkIndexRef = useRef(0);
  const onAudioDataRef = useRef(onAudioData);
  onAudioDataRef.current = onAudioData;
  const timesliceMs = 2000;
  const mimeType = "audio/webm;codecs=opus";

  const scheduleStop = useCallback(() => {
    if (chunkTimerRef.current !== null) {
      window.clearTimeout(chunkTimerRef.current);
    }
    chunkTimerRef.current = window.setTimeout(() => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state === "recording") {
        recorder.stop();
      }
    }, timesliceMs);
  }, []);

  const startMediaRecorder = useCallback(async () => {
    try {
      setError(null);
      chunksRef.current = [];
      chunkIndexRef.current = 0;
      recordingStartedAtRef.current = Date.now();
      lastChunkEndedAtRef.current = recordingStartedAtRef.current;

      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = devices.filter(d => d.kind === "audioinput");

      if (audioInputs.length === 0) {
        throw new Error("No microphone found. Please connect a microphone and try again.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;

      if (!MediaRecorder.isTypeSupported(mimeType)) {
        throw new Error("WebM/Opus not supported in this browser");
      }

      const mediaRecorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 64000,
      });

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        if (chunksRef.current.length > 0) {
          // Each stop produces a standalone WebM file
          const blob = new Blob(chunksRef.current, { type: mimeType });
          chunksRef.current = [];

          chunkIndexRef.current += 1;
          const chunkEndedAt = Date.now();
          const chunkStartedAt = lastChunkEndedAtRef.current;
          lastChunkEndedAtRef.current = chunkEndedAt;

          const meta: AudioChunkMeta = {
            chunk_id: `chunk-${chunkIndexRef.current}-${chunkEndedAt}`,
            chunk_index: chunkIndexRef.current,
            chunk_started_at: chunkStartedAt,
            chunk_ended_at: chunkEndedAt,
            chunk_duration_ms: chunkEndedAt - chunkStartedAt,
            snapshot_started_at: recordingStartedAtRef.current,
            snapshot_duration_ms: chunkEndedAt - recordingStartedAtRef.current,
            delta_bytes: blob.size,
            blob_bytes: blob.size,
            mime_type: mimeType,
            timeslice_ms: timesliceMs,
          };

          onAudioDataRef.current(blob, meta);
        }

        // Restart if still recording
        if (isRecordingRef.current && streamRef.current) {
          try {
            mediaRecorder.start();
            scheduleStop();
          } catch (e) {
            console.error("Failed to restart recorder:", e);
            isRecordingRef.current = false;
            setIsRecording(false);
          }
        }
      };

      mediaRecorder.onerror = (event) => {
        console.error("MediaRecorder error:", event);
        setError("Recording error occurred");
        stopRecording();
      };

      mediaRecorderRef.current = mediaRecorder;
      isRecordingRef.current = true;
      setIsRecording(true);

      // Start first recording cycle
      mediaRecorder.start();
      scheduleStop();
    } catch (err) {
      console.error("Failed to start recording:", err);
      setWantRecording(false);
      if (err instanceof Error) {
        if (err.name === "NotAllowedError") {
          setError("Microphone access denied. Please allow microphone access in your browser settings.");
        } else if (err.name === "NotFoundError") {
          setError("No microphone found. Please connect a microphone and refresh the page.");
        } else if (err.name === "NotReadableError") {
          setError("Microphone is in use by another application. Please close other apps using the mic.");
        } else {
          setError(err.message);
        }
      }
    }
  }, [scheduleStop]);

  // Wait for WebSocket connection before starting recorder
  useEffect(() => {
    if (wantRecording && isConnected && !isRecording) {
      startMediaRecorder();
    }
  }, [wantRecording, isConnected, isRecording, startMediaRecorder]);

  const stopRecording = useCallback(() => {
    isRecordingRef.current = false;
    setWantRecording(false);

    if (chunkTimerRef.current !== null) {
      window.clearTimeout(chunkTimerRef.current);
      chunkTimerRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    mediaRecorderRef.current = null;
    chunksRef.current = [];
    setIsRecording(false);
    onDisconnect();
  }, [onDisconnect]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      isRecordingRef.current = false;
      if (chunkTimerRef.current !== null) {
        window.clearTimeout(chunkTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const handleClick = () => {
    if (isRecording || wantRecording) {
      stopRecording();
    } else {
      setWantRecording(true);
      onConnect();
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <Button
        onClick={handleClick}
        disabled={isConnecting}
        variant={isRecording ? "destructive" : "default"}
        size="lg"
        className="h-16 w-16 rounded-full"
      >
        {isConnecting ? (
          <Loader2 className="h-8 w-8 animate-spin" />
        ) : isRecording ? (
          <MicOff className="h-8 w-8" />
        ) : (
          <Mic className="h-8 w-8" />
        )}
      </Button>

      <div className="text-sm text-muted-foreground">
        {isConnecting
          ? "Connecting..."
          : wantRecording && !isRecording
          ? "Waiting for connection..."
          : isRecording
          ? "Recording... Click to stop"
          : "Click to start recording"}
      </div>

      {isConnected && (
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
          <span className="text-xs text-muted-foreground">Connected</span>
        </div>
      )}

      {error && (
        <div className="text-sm text-destructive">{error}</div>
      )}
    </div>
  );
}
