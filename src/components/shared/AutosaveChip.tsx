import * as React from "react";
import { Check, Loader2, CloudOff } from "lucide-react";
import { cn } from "@/lib/utils";

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

/**
 * Save state of the open document, from hooks/useDocumentAutosave.
 */
export function AutosaveChip({
  status,
  className,
  savedLabel = "Saved",
}: {
  status: AutosaveStatus;
  className?: string;
  savedLabel?: string;
}) {
  if (status === "idle") return null;

  const map: Record<Exclude<AutosaveStatus, "idle">, { icon: React.ReactNode; text: string; cls: string }> = {
    pending: {
      icon: <Loader2 className="h-3 w-3 animate-spin" />,
      text: "Saving…",
      cls: "text-muted-foreground",
    },
    saving: {
      icon: <Loader2 className="h-3 w-3 animate-spin" />,
      text: "Saving…",
      cls: "text-muted-foreground",
    },
    saved: {
      icon: <Check className="h-3 w-3" />,
      text: savedLabel,
      cls: "text-qbs-green-700",
    },
    error: {
      icon: <CloudOff className="h-3 w-3" />,
      text: "Not saved, retrying",
      cls: "text-destructive",
    },
    conflict: {
      icon: <CloudOff className="h-3 w-3" />,
      text: "Not saved: changed elsewhere",
      cls: "text-destructive",
    },
  };

  const s = map[status];
  return (
    <span role="status" className={cn("inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap leading-[1.6]", s.cls, className)}>
      {s.icon}
      {s.text}
    </span>
  );
}

export default AutosaveChip;
