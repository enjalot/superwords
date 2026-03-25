"use client";

import { useState, useCallback } from "react";
import { Phrase } from "@/lib/game-engine";
import { Timeline } from "./Timeline";
import { RawJson } from "./RawJson";
import { WordWaterfall } from "./WordWaterfall";
import { WordsFade } from "./WordsFade";
import { PerformanceTrace } from "./PerformanceTrace";
import { Button } from "@/components/ui/button";
import { PipelineMetrics } from "@/hooks/useWebSocket";
import {
  Activity,
  Clock,
  Code,
  Droplets,
  Sparkles,
} from "lucide-react";

export type VisualizationType = "timeline" | "raw" | "waterfall" | "fade" | "performance";

interface VisualizationConfig {
  id: VisualizationType;
  name: string;
  description: string;
  icon: React.ReactNode;
}

const VISUALIZATIONS: VisualizationConfig[] = [
  {
    id: "timeline",
    name: "Timeline",
    description: "Scrolling timeline with phrases by speaker",
    icon: <Clock size={16} />,
  },
  {
    id: "waterfall",
    name: "Waterfall",
    description: "Words falling down the screen",
    icon: <Droplets size={16} />,
  },
  {
    id: "fade",
    name: "Fade",
    description: "Words fading in and out",
    icon: <Sparkles size={16} />,
  },
  {
    id: "performance",
    name: "Performance",
    description: "Pipeline timing by chunk",
    icon: <Activity size={16} />,
  },
  {
    id: "raw",
    name: "Raw JSON",
    description: "Raw phrase data",
    icon: <Code size={16} />,
  },
];

interface VisualizationSwitcherProps {
  phrases: Phrase[];
  metrics?: PipelineMetrics[];
  highlightedPhrases?: Set<string>;
  speakerLabels?: Record<string, string>;
  speakerOrder?: string[];
  defaultVisualization?: VisualizationType;
  onVisualizationChange?: (type: VisualizationType) => void;
}

export function VisualizationSwitcher({
  phrases,
  metrics = [],
  highlightedPhrases,
  speakerLabels,
  speakerOrder,
  defaultVisualization = "timeline",
  onVisualizationChange,
}: VisualizationSwitcherProps) {
  const [activeVis, setActiveVis] = useState<VisualizationType>(defaultVisualization);

  const handleVisChange = useCallback(
    (type: VisualizationType) => {
      setActiveVis(type);
      onVisualizationChange?.(type);
    },
    [onVisualizationChange]
  );

  const renderVisualization = () => {
    switch (activeVis) {
      case "timeline":
        return (
          <Timeline
            phrases={phrases}
            highlightedPhrases={highlightedPhrases}
            speakerLabels={speakerLabels}
            speakerOrder={speakerOrder}
          />
        );
      case "waterfall":
        return <WordWaterfall phrases={phrases} speakerLabels={speakerLabels} speakerOrder={speakerOrder} />;
      case "fade":
        return <WordsFade phrases={phrases} speakerLabels={speakerLabels} speakerOrder={speakerOrder} />;
      case "performance":
        return <PerformanceTrace metrics={metrics} />;
      case "raw":
        return <RawJson phrases={phrases} metrics={metrics} />;
      default:
        return <Timeline phrases={phrases} highlightedPhrases={highlightedPhrases} />;
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Tabs */}
      <div className="flex items-center gap-1 p-2 border-b border-border bg-muted/30 rounded-t-lg">
        {VISUALIZATIONS.map((vis) => (
          <Button
            key={vis.id}
            variant={activeVis === vis.id ? "default" : "ghost"}
            size="sm"
            onClick={() => handleVisChange(vis.id)}
            className="gap-2"
            title={vis.description}
          >
            {vis.icon}
            <span className="hidden sm:inline">{vis.name}</span>
          </Button>
        ))}
      </div>

      {/* Visualization content */}
      <div className="flex-1 min-h-0 p-4 overflow-hidden">
        {renderVisualization()}
      </div>
    </div>
  );
}

// Re-export individual visualizations
export { Timeline } from "./Timeline";
export { RawJson } from "./RawJson";
export { WordWaterfall } from "./WordWaterfall";
export { WordsFade } from "./WordsFade";
export { PerformanceTrace } from "./PerformanceTrace";
