import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AutosaveQueue, localDrafts, type Draft, type SaveStatus } from "@/lib/autosaveQueue";

const AUTOSAVE_DELAY = 1500;

/** Documents saved per unit ("installation:<unit>") or per custom document. */
const splitKey = (key: string) => {
  const i = key.indexOf(":");
  return i < 0 ? { type: key, part: undefined } : { type: key.slice(0, i), part: key.slice(i + 1) };
};

export const documentKey = (type: string, part?: string) => (part ? `${type}:${part}` : type);

/**
 * Saves every document of one deal. See lib/autosaveQueue for the guarantees.
 * Changing deal flushes the previous deal's work under its own id first.
 */
export function useDocumentAutosave(portalId: string | null | undefined, dealId: string | undefined) {
  const [status, setStatus] = useState<Record<string, SaveStatus>>({});

  const session = useMemo(() => {
    if (!portalId || !dealId) return null;
    const drafts = localDrafts(`${portalId}|${dealId}`, window.localStorage);
    const queue = new AutosaveQueue({
      delay: AUTOSAVE_DELAY,
      drafts,
      onStatus: (key, next) => setStatus((prev) => (prev[key] === next ? prev : { ...prev, [key]: next })),
      save: async (key, configuration) => {
        const { type, part } = splitKey(key);
        const { data, error } = await supabase.functions.invoke("save-configuration", {
          body: {
            portalId,
            dealId,
            configType: type,
            configuration,
            ...(part && type === "custom_document" ? { customDocumentId: part } : {}),
            ...(part && type !== "custom_document" ? { lineItemId: part } : {}),
          },
        });
        if (error || data?.error) {
          console.error(`Could not save ${key}:`, error || data.error);
          return false;
        }
        return true;
      },
    });
    return { queue, drafts };
  }, [portalId, dealId]);

  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    if (!session) return;
    const { queue } = session;
    const flush = () => void queue.flushAll();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!queue.hasUnsaved()) return;
      flush();
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
      void queue.flushAll().finally(() => queue.dispose());
      setStatus({});
    };
  }, [session]);

  const schedule = useCallback((key: string, payload: unknown) => sessionRef.current?.queue.schedule(key, payload), []);
  const baseline = useCallback((key: string, payload: unknown) => sessionRef.current?.queue.baseline(key, payload), []);
  const saveNow = useCallback(
    async (key: string, payload: unknown) => (await sessionRef.current?.queue.saveNow(key, payload)) ?? false,
    [],
  );
  const readDrafts = useCallback((): Draft[] => sessionRef.current?.drafts.read() ?? [], []);
  const dropDraft = useCallback((key: string) => sessionRef.current?.drafts.clear(key), []);

  const isBehind = useCallback((server: Record<string, unknown>) => sessionRef.current?.queue.isBehind(server) ?? false, []);

  return { status, isBehind, schedule, baseline, saveNow, readDrafts, dropDraft };
}
