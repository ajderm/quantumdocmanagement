import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AutosaveQueue, canonical, localDrafts, type Draft, type SaveStatus } from "@/lib/autosaveQueue";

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
    // Version of each stored document this window knows: null when there is
    // none yet, undefined when unknown (then the server does not check).
    const versions = new Map<string, string | null | undefined>();
    const loaded = { current: false };
    const versionOf = (key: string) => (versions.has(key) ? versions.get(key) : loaded.current ? null : undefined);
    const drafts = localDrafts(`${portalId}|${dealId}`, window.localStorage, versionOf);
    const queue: AutosaveQueue = new AutosaveQueue({
      delay: AUTOSAVE_DELAY,
      drafts,
      onStatus: (key, next) => setStatus((prev) => (prev[key] === next ? prev : { ...prev, [key]: next })),
      save: async (key, configuration) => {
        const { type, part } = splitKey(key);
        for (let attempt = 0; attempt < 3; attempt++) {
          const baseUpdatedAt = versionOf(key);
          const { data, error } = await supabase.functions.invoke("save-configuration", {
            body: {
              portalId,
              dealId,
              configType: type,
              configuration,
              ...(baseUpdatedAt === undefined ? {} : { baseUpdatedAt }),
              ...(part && type === "custom_document" ? { customDocumentId: part } : {}),
              ...(part && type !== "custom_document" ? { lineItemId: part } : {}),
            },
          });
          if (error || data?.error) {
            console.error(`Could not save ${key}:`, error || data.error);
            return false;
          }
          if (!data?.conflict) {
            versions.set(key, data?.updatedAt);
            return true;
          }
          // The stored document is newer than the one this window knows. That
          // is only a conflict if its content is news to us: a reply lost on
          // the way back, or a version label, changes the date and no more.
          versions.set(key, data.updatedAt);
          const stored = canonical(data.configuration);
          if (stored === canonical(configuration)) return true;
          if (stored !== queue.savedCopy(key)) return "conflict";
        }
        return false;
      },
    });
    return { queue, drafts, versions, loaded };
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
  /** Versions of everything the server returned when the deal was opened. */
  const setVersions = useCallback((updatedAt: Record<string, string> | undefined) => {
    const s = sessionRef.current;
    if (!s || !updatedAt) return;
    Object.entries(updatedAt).forEach(([key, at]) => s.versions.set(key, at));
    s.loaded.current = true;
  }, []);
  /** Saving a recovered draft must be checked against the copy it started from. */
  const setDraftBase = useCallback((key: string, base: string | null) => {
    sessionRef.current?.versions.set(key, base);
    sessionRef.current?.queue.forget(key);
  }, []);
  const keepMine = useCallback(async (key: string) => (await sessionRef.current?.queue.keepMine(key)) ?? false, []);
  /** Drop this window's version of one document, after saving all the others. */
  const takeOther = useCallback(async (key: string) => {
    sessionRef.current?.queue.discard(key);
    await sessionRef.current?.queue.flushAll();
  }, []);
  const hasConflict = useCallback((key: string) => sessionRef.current?.queue.hasConflict(key) ?? false, []);
  const readDrafts = useCallback((): Draft[] => sessionRef.current?.drafts.read() ?? [], []);
  const dropDraft = useCallback((key: string) => sessionRef.current?.drafts.clear(key), []);

  const isBehind = useCallback((server: Record<string, unknown>) => sessionRef.current?.queue.isBehind(server) ?? false, []);

  return { status, isBehind, setVersions, setDraftBase, keepMine, takeOther, hasConflict, schedule, baseline, saveNow, readDrafts, dropDraft };
}
