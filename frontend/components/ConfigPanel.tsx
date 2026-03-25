"use client";

import { useState, useCallback, useEffect } from "react";
import { PhraseConfig, DEFAULT_PHRASE_CONFIG } from "@/hooks/useWebSocket";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp, RotateCcw } from "lucide-react";

const STORAGE_KEY = "superwords-phrase-config";

interface ConfigPanelProps {
  config: PhraseConfig;
  onConfigChange: (config: Partial<PhraseConfig>) => void;
  isConnected?: boolean;
}

// Config parameter metadata for UI
const CONFIG_PARAMS = {
  silence_threshold_ms: {
    label: "Silence Threshold",
    description: "Milliseconds of silence before considering phrase complete",
    min: 100,
    max: 2000,
    step: 50,
    unit: "ms",
    category: "timing",
  },
  min_words_for_phrase: {
    label: "Min Words",
    description: "Minimum words before a phrase can be finalized",
    min: 1,
    max: 10,
    step: 1,
    unit: "words",
    category: "words",
  },
  max_words_before_force: {
    label: "Max Words",
    description: "Force emit phrase after this many words",
    min: 10,
    max: 100,
    step: 5,
    unit: "words",
    category: "words",
  },
  max_phrase_duration_ms: {
    label: "Max Duration",
    description: "Force emit after this duration regardless of content",
    min: 2000,
    max: 30000,
    step: 1000,
    unit: "ms",
    category: "timing",
  },
  min_phrase_duration_ms: {
    label: "Min Duration",
    description: "Don't emit phrases shorter than this",
    min: 0,
    max: 1000,
    step: 50,
    unit: "ms",
    category: "timing",
  },
  interim_update_interval_ms: {
    label: "Interim Update Rate",
    description: "How often to send interim (speculative) updates",
    min: 100,
    max: 1000,
    step: 50,
    unit: "ms",
    category: "interim",
  },
  low_confidence_threshold: {
    label: "Confidence Threshold",
    description: "Words below this confidence may change",
    min: 0,
    max: 1,
    step: 0.05,
    unit: "",
    category: "confidence",
  },
} as const;

const BOOLEAN_PARAMS = {
  emit_interim: {
    label: "Emit Interim Updates",
    description: "Send speculative text that might change",
    category: "interim",
  },
  emit_on_speaker_change: {
    label: "Emit on Speaker Change",
    description: "Force emit when speaker changes",
    category: "speaker",
  },
} as const;

// Load config from localStorage
function loadStoredConfig(): PhraseConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored) as PhraseConfig;
    }
  } catch (e) {
    console.error("Failed to load config from localStorage:", e);
  }
  return null;
}

// Save config to localStorage
function saveConfig(config: PhraseConfig) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (e) {
    console.error("Failed to save config to localStorage:", e);
  }
}

export function ConfigPanel({ config, onConfigChange, isConnected = false }: ConfigPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [localConfig, setLocalConfig] = useState<PhraseConfig>(() => {
    // Initialize from localStorage or prop
    return loadStoredConfig() || config;
  });
  const [pendingChanges, setPendingChanges] = useState(false);
  const [initialized, setInitialized] = useState(false);

  // On mount, check if we have stored config and mark as pending if different from server
  useEffect(() => {
    const stored = loadStoredConfig();
    if (stored) {
      setLocalConfig(stored);
      // If connected and stored config differs from server, mark as pending
      if (isConnected && JSON.stringify(stored) !== JSON.stringify(config)) {
        setPendingChanges(true);
      }
    }
    setInitialized(true);
  }, []);

  // When connected, auto-apply stored config to server
  useEffect(() => {
    if (isConnected && initialized) {
      const stored = loadStoredConfig();
      if (stored && JSON.stringify(stored) !== JSON.stringify(config)) {
        // Auto-apply stored config when we connect
        onConfigChange(stored);
      }
    }
  }, [isConnected, initialized]);

  // Sync from server config only if we don't have local changes
  useEffect(() => {
    if (!pendingChanges && initialized) {
      setLocalConfig(config);
    }
  }, [config, pendingChanges, initialized]);

  const handleSliderChange = useCallback((key: keyof typeof CONFIG_PARAMS, value: number[]) => {
    setLocalConfig((prev) => {
      const updated = { ...prev, [key]: value[0] };
      saveConfig(updated);
      return updated;
    });
    setPendingChanges(true);
  }, []);

  const handleSwitchChange = useCallback((key: keyof typeof BOOLEAN_PARAMS, value: boolean) => {
    setLocalConfig((prev) => {
      const updated = { ...prev, [key]: value };
      saveConfig(updated);
      return updated;
    });
    setPendingChanges(true);
  }, []);

  const applyChanges = useCallback(() => {
    onConfigChange(localConfig);
    setPendingChanges(false);
  }, [localConfig, onConfigChange]);

  const resetToDefaults = useCallback(() => {
    setLocalConfig(DEFAULT_PHRASE_CONFIG);
    saveConfig(DEFAULT_PHRASE_CONFIG);
    if (isConnected) {
      onConfigChange(DEFAULT_PHRASE_CONFIG);
    }
    setPendingChanges(!isConnected);
  }, [onConfigChange, isConnected]);

  const formatValue = (value: number, unit: string) => {
    if (unit === "ms") {
      return value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${value}ms`;
    }
    return `${value}${unit}`;
  };

  return (
    <div className="rounded-lg border border-border bg-card">
      {/* Header - always clickable */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex w-full items-center justify-between p-4 hover:bg-accent/50 transition-colors"
        type="button"
      >
        <div className="flex items-center gap-2">
          <span className="font-medium">Phrase Detection Settings</span>
          {pendingChanges && !isConnected && (
            <span className="text-xs bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 px-2 py-0.5 rounded">
              Will apply on connect
            </span>
          )}
          {pendingChanges && isConnected && (
            <span className="text-xs bg-primary/20 text-primary px-2 py-0.5 rounded">
              Unsaved changes
            </span>
          )}
        </div>
        {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
      </button>

      {/* Expanded content */}
      {isExpanded && (
        <div className="border-t border-border p-4 space-y-6">
          {/* Timing Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Timing
            </h3>
            {(Object.entries(CONFIG_PARAMS) as [keyof typeof CONFIG_PARAMS, typeof CONFIG_PARAMS[keyof typeof CONFIG_PARAMS]][])
              .filter(([, meta]) => meta.category === "timing")
              .map(([key, meta]) => (
                <div key={key} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor={key} className="text-sm">
                      {meta.label}
                    </Label>
                    <span className="text-sm font-mono text-muted-foreground">
                      {formatValue(localConfig[key] as number, meta.unit)}
                    </span>
                  </div>
                  <Slider
                    id={key}
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    value={[localConfig[key] as number]}
                    onValueChange={(v) => handleSliderChange(key, v)}
                  />
                  <p className="text-xs text-muted-foreground">{meta.description}</p>
                </div>
              ))}
          </div>

          {/* Words Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Word Counts
            </h3>
            {(Object.entries(CONFIG_PARAMS) as [keyof typeof CONFIG_PARAMS, typeof CONFIG_PARAMS[keyof typeof CONFIG_PARAMS]][])
              .filter(([, meta]) => meta.category === "words")
              .map(([key, meta]) => (
                <div key={key} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor={key} className="text-sm">
                      {meta.label}
                    </Label>
                    <span className="text-sm font-mono text-muted-foreground">
                      {formatValue(localConfig[key] as number, meta.unit)}
                    </span>
                  </div>
                  <Slider
                    id={key}
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    value={[localConfig[key] as number]}
                    onValueChange={(v) => handleSliderChange(key, v)}
                  />
                  <p className="text-xs text-muted-foreground">{meta.description}</p>
                </div>
              ))}
          </div>

          {/* Interim Updates Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Interim Updates
            </h3>
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="emit_interim" className="text-sm">
                  {BOOLEAN_PARAMS.emit_interim.label}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {BOOLEAN_PARAMS.emit_interim.description}
                </p>
              </div>
              <Switch
                id="emit_interim"
                checked={localConfig.emit_interim}
                onCheckedChange={(v) => handleSwitchChange("emit_interim", v)}
              />
            </div>
            {localConfig.emit_interim && (
              <div className="space-y-2 pl-4 border-l-2 border-border">
                <div className="flex items-center justify-between">
                  <Label htmlFor="interim_update_interval_ms" className="text-sm">
                    {CONFIG_PARAMS.interim_update_interval_ms.label}
                  </Label>
                  <span className="text-sm font-mono text-muted-foreground">
                    {formatValue(localConfig.interim_update_interval_ms, "ms")}
                  </span>
                </div>
                <Slider
                  id="interim_update_interval_ms"
                  min={CONFIG_PARAMS.interim_update_interval_ms.min}
                  max={CONFIG_PARAMS.interim_update_interval_ms.max}
                  step={CONFIG_PARAMS.interim_update_interval_ms.step}
                  value={[localConfig.interim_update_interval_ms]}
                  onValueChange={(v) => handleSliderChange("interim_update_interval_ms", v)}
                />
                <p className="text-xs text-muted-foreground">
                  {CONFIG_PARAMS.interim_update_interval_ms.description}
                </p>
              </div>
            )}
          </div>

          {/* Speaker Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Speaker Detection
            </h3>
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="emit_on_speaker_change" className="text-sm">
                  {BOOLEAN_PARAMS.emit_on_speaker_change.label}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {BOOLEAN_PARAMS.emit_on_speaker_change.description}
                </p>
              </div>
              <Switch
                id="emit_on_speaker_change"
                checked={localConfig.emit_on_speaker_change}
                onCheckedChange={(v) => handleSwitchChange("emit_on_speaker_change", v)}
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between pt-4 border-t border-border">
            <Button
              variant="outline"
              size="sm"
              onClick={resetToDefaults}
            >
              <RotateCcw size={14} className="mr-2" />
              Reset to Defaults
            </Button>
            {isConnected ? (
              <Button
                size="sm"
                onClick={applyChanges}
                disabled={!pendingChanges}
              >
                Apply Changes
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Connect to apply changes
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
