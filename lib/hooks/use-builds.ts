"use client";

import { useEffect, useState } from "react";
import { documentId, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { col } from "@/lib/firebase/refs";
import { BUILDS_SHOWN } from "@/lib/constants";
import { useLiveQuery } from "./use-live";
import { chunk, errorMessage } from "@/lib/utils";
import type { Build, Task } from "@/types";

/** The newest builds of one app in one environment (needs the builds composite index). */
export function useLatestBuilds(appTypeId: string, environment: Build["environment"]) {
  return useLiveQuery<Build>(`builds:${appTypeId}:${environment}`, () =>
    query(col.builds(), where("appTypeId", "==", appTypeId), where("environment", "==", environment), orderBy("createdAt", "desc"), limit(BUILDS_SHOWN)),
  );
}

/** The tasks of one build, read once when its card is opened (one read per task, 30 per query). */
export function useBuildTasks(taskIds: string[], enabled: boolean) {
  const [state, setState] = useState<{ key: string; tasks: Task[]; loading: boolean; error: string | null }>({ key: "", tasks: [], loading: false, error: null });
  const key = enabled ? taskIds.join(",") : "";
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    setState({ key, tasks: [], loading: true, error: null });
    const ids = key.split(",");
    Promise.all(chunk(ids, 30).map((part) => getDocs(query(col.tasks(), where(documentId(), "in", part)))))
      .then((snaps) => {
        if (cancelled) return;
        const byId = new Map(snaps.flatMap((s) => s.docs.map((d) => [d.id, d.data()] as const)));
        setState({ key, tasks: ids.map((id) => byId.get(id)).filter((t): t is Task => !!t), loading: false, error: null });
      })
      .catch((err: unknown) => !cancelled && setState({ key, tasks: [], loading: false, error: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [key]);
  return state.key === key ? state : { key, tasks: [], loading: !!key, error: null };
}
