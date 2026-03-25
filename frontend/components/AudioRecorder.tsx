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
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const isFirstChunkRef = useRef(true);
  const recordingStartedAtRef = useRef<number>(0);
  const lastChunkEndedAtRef = useRef<number>(0);
  const chunkIndexRef = useRef(0);
  const timesliceMs = 2000;

  const startRecording = useCallback(async () => {
    try {
      setError(null);
      chunksRef.current = [];
      isFirstChunkRef.current = true;
      chunkIndexRef.current = 0;
      recordingStartedAtRef.current = Date.now();
      lastChunkEndedAtRef.current = recordingStartedAtRef.current;

      // Check if any audio input devices exist
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = devices.filter(d => d.kind === 'audioinput');

      if (audioInputs.length === 0) {
        throw new Error("No microphone found. Please connect a microphone and try again.");
      }

      // Request microphone access with simple constraints
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;

      // Create MediaRecorder with WebM/Opus
      const mimeType = "audio/webm;codecs=opus";
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        throw new Error("WebM/Opus not supported in this browser");
      }

      const mediaRecorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 64000,
      });

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          // Accumulate all chunks
          chunksRef.current.push(event.data);
          chunkIndexRef.current += 1;
          const chunkEndedAt = Date.now();
          const chunkStartedAt = lastChunkEndedAtRef.current || recordingStartedAtRef.current;
          lastChunkEndedAtRef.current = chunkEndedAt;

          // Log the first chunk to debug
          if (isFirstChunkRef.current) {
            const reader = new FileReader();
            reader.onloadend = () => {
              const arr = new Uint8Array(reader.result as ArrayBuffer);
              const hex = Array.from(arr.slice(0, 20)).map(b => b.toString(16).padStart(2, '0')).join('');
              console.log(`First chunk header (hex): ${hex}`);
            };
            reader.readAsArrayBuffer(event.data);
            isFirstChunkRef.current = false;
          }

          // Create a complete WebM blob from all accumulated chunks
          // This ensures the WebM header is always included
          const completeBlob = new Blob(chunksRef.current, { type: mimeType });
          const meta: AudioChunkMeta = {
            chunk_id: `chunk-${chunkIndexRef.current}-${chunkEndedAt}`,
            chunk_index: chunkIndexRef.current,
            chunk_started_at: chunkStartedAt,
            chunk_ended_at: chunkEndedAt,
            chunk_duration_ms: chunkEndedAt - chunkStartedAt,
            snapshot_started_at: recordingStartedAtRef.current,
            snapshot_duration_ms: chunkEndedAt - recordingStartedAtRef.current,
            delta_bytes: event.data.size,
            blob_bytes: completeBlob.size,
            mime_type: mimeType,
            timeslice_ms: timesliceMs,
          };

          console.log(`Sending complete blob: ${completeBlob.size} bytes (${chunksRef.current.length} chunks)`);
          onAudioData(completeBlob, meta);
        }
      };

      mediaRecorder.onerror = (event) => {
        console.error("MediaRecorder error:", event);
        setError("Recording error occurred");
        stopRecording();
      };

      // Connect to WebSocket first
      onConnect();

      // Start recording with 2-second chunks (gives more audio per chunk)
      mediaRecorder.start(timesliceMs);
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
    } catch (err) {
      console.error("Failed to start recording:", err);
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
  }, [onConnect, onAudioData]);

  const stopRecording = useCallback(() => {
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
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const handleClick = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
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
