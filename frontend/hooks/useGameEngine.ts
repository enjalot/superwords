"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  GameEngine,
  GameEvent,
  Rule,
  Phrase,
  GameEngineConfig,
  EXAMPLE_RULES,
} from "@/lib/game-engine";

interface UseGameEngineOptions {
  config?: Partial<GameEngineConfig>;
  initialRules?: Rule[];
  onEvent?: (event: GameEvent) => void;
}

export function useGameEngine(options: UseGameEngineOptions = {}) {
  const { config, initialRules = EXAMPLE_RULES, onEvent } = options;

  const engineRef = useRef<GameEngine | null>(null);
  const [phrases, setPhrases] = useState<Phrase[]>([]);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  // Initialize engine
  useEffect(() => {
    const engine = new GameEngine(config);

    // Add initial rules
    for (const rule of initialRules) {
      engine.addRule(rule);
    }

    // Subscribe to events
    const unsubscribe = engine.subscribe((event) => {
      setEvents((prev) => [event, ...prev].slice(0, 100)); // Keep last 100 events

      if (event.type === "phrase_added" && event.data.phrase) {
        setPhrases((prev) => {
          const next = [...prev];
          const phrase = event.data.phrase!;
          const existingIndex = next.findIndex((item) => item.id === phrase.id);
          if (existingIndex >= 0) {
            next[existingIndex] = phrase;
          } else {
            next.push(phrase);
          }
          next.sort((a, b) => b.end - a.end);
          return next;
        });
      }

      if (event.type === "session_start") {
        setIsRunning(true);
        setPhrases([]);
        setEvents([]);
      }

      if (event.type === "session_end") {
        setIsRunning(false);
      }

      onEvent?.(event);
    });

    engineRef.current = engine;

    return () => {
      unsubscribe();
      engineRef.current = null;
    };
  }, [config, initialRules, onEvent]);

  const processPhrase = useCallback((phrase: Phrase) => {
    if (engineRef.current) {
      return engineRef.current.processPhrase(phrase);
    }
    return [];
  }, []);

  const start = useCallback(() => {
    engineRef.current?.start();
  }, []);

  const stop = useCallback(() => {
    engineRef.current?.stop();
  }, []);

  const reset = useCallback(() => {
    engineRef.current?.stop();
    setPhrases([]);
    setEvents([]);
  }, []);

  const addRule = useCallback((rule: Rule) => {
    engineRef.current?.addRule(rule);
  }, []);

  const removeRule = useCallback((ruleId: string) => {
    engineRef.current?.removeRule(ruleId);
  }, []);

  const setRuleEnabled = useCallback((ruleId: string, enabled: boolean) => {
    engineRef.current?.setRuleEnabled(ruleId, enabled);
  }, []);

  const getRules = useCallback((): Rule[] => {
    return engineRef.current?.getRules() || [];
  }, []);

  const getRecentPhrases = useCallback((windowMs?: number): Phrase[] => {
    return engineRef.current?.getRecentPhrases(windowMs) || [];
  }, []);

  return {
    // State
    phrases,
    events,
    isRunning,

    // Actions
    processPhrase,
    start,
    stop,
    reset,

    // Rule management
    addRule,
    removeRule,
    setRuleEnabled,
    getRules,

    // Queries
    getRecentPhrases,

    // Direct engine access for advanced use
    engine: engineRef.current,
  };
}
