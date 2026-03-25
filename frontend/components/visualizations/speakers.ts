const SPEAKER_PALETTE = [
  {
    bg: "bg-blue-500/20",
    text: "text-blue-600 dark:text-blue-400",
    line: "#3b82f6",
  },
  {
    bg: "bg-green-500/20",
    text: "text-green-600 dark:text-green-400",
    line: "#22c55e",
  },
  {
    bg: "bg-orange-500/20",
    text: "text-orange-600 dark:text-orange-400",
    line: "#f97316",
  },
  {
    bg: "bg-rose-500/20",
    text: "text-rose-600 dark:text-rose-400",
    line: "#f43f5e",
  },
  {
    bg: "bg-violet-500/20",
    text: "text-violet-600 dark:text-violet-400",
    line: "#8b5cf6",
  },
  {
    bg: "bg-cyan-500/20",
    text: "text-cyan-600 dark:text-cyan-400",
    line: "#06b6d4",
  },
];

function speakerIndex(id: string) {
  return Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % SPEAKER_PALETTE.length;
}

export function getSpeakerStyle(id: string) {
  return SPEAKER_PALETTE[speakerIndex(id)];
}

export function getSpeakerColor(id: string) {
  return getSpeakerStyle(id).line;
}

export function getSpeakerLabel(id: string, labels?: Record<string, string>) {
  if (labels?.[id]) return labels[id];
  return id.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}
