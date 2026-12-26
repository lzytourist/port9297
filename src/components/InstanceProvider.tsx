"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import useSWR, { mutate as mutateCache, type SWRConfiguration } from "swr";
import { api, setApiTarget } from "@/lib/api";
import { DEFAULT_REGION, REGIONS } from "@/lib/regions";

export interface EmulatorInstance {
  port: number;
  endpoint: string;
  status: "running" | "stale";
  managed: boolean;
  startedAt?: string;
}

interface InstanceContextValue {
  instances: EmulatorInstance[];
  instancesLoading: boolean;
  /** The emulator every page talks to, or null when none is running. */
  port: number | null;
  selectPort: (port: number) => void;
  region: string;
  selectRegion: (region: string) => void;
  refreshInstances: () => Promise<unknown>;
}

const InstanceContext = createContext<InstanceContextValue | null>(null);

const PORT_KEY = "port9297.port";
const REGION_KEY = "port9297.region";
const LOCAL_CHANGE = "port9297:storage";

function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange); // other tabs
  window.addEventListener(LOCAL_CHANGE, onChange); // this tab
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(LOCAL_CHANGE, onChange);
  };
}

/** A localStorage value as React state. Null during server rendering. */
export function useStoredValue(key: string): string | null {
  return useSyncExternalStore(
    subscribeStorage,
    () => localStorage.getItem(key),
    () => null,
  );
}

export function storeValue(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new Event(LOCAL_CHANGE));
}

export function InstanceProvider({ children }: { children: React.ReactNode }) {
  const { data, isLoading, mutate } = useSWR(
    "/api/instances",
    (path: string) => api<{ instances: EmulatorInstance[] }>(path),
    { refreshInterval: 5000 },
  );
  const instances = useMemo(() => data?.instances ?? [], [data]);

  // The last choices are kept in localStorage, so they survive reloads.
  const preferredPort = Number(useStoredValue(PORT_KEY)) || null;
  const savedRegion = useStoredValue(REGION_KEY);
  const region = REGIONS.some((r) => r.id === savedRegion) ? savedRegion! : DEFAULT_REGION;

  // Use the preferred emulator while it runs; otherwise fall back to the first running one.
  const running = instances.filter((i) => i.status === "running");
  const port =
    running.find((i) => i.port === preferredPort)?.port ?? running[0]?.port ?? null;

  // Set before children render, so their first requests already carry the right target.
  setApiTarget(port, region);

  const selectPort = useCallback((next: number) => storeValue(PORT_KEY, String(next)), []);
  const selectRegion = useCallback((next: string) => storeValue(REGION_KEY, next), []);

  const value = useMemo(
    () => ({
      instances,
      instancesLoading: isLoading,
      port,
      selectPort,
      region,
      selectRegion,
      refreshInstances: () => mutate(),
    }),
    [instances, isLoading, port, selectPort, region, selectRegion, mutate],
  );

  return <InstanceContext.Provider value={value}>{children}</InstanceContext.Provider>;
}

export function useInstance(): InstanceContextValue {
  const value = useContext(InstanceContext);
  if (!value) throw new Error("useInstance must be used inside InstanceProvider");
  return value;
}

/**
 * Fetches a console API route for the selected emulator and region.
 * The cache key includes both, so switching either refetches. Does nothing without an emulator.
 */
export function useApi<T>(path: string | null, config?: SWRConfiguration<T>) {
  const { port, region } = useInstance();
  return useSWR<T>(
    path && port ? [path, port, region] : null,
    ([p]: [string]) => api<T>(p),
    config,
  );
}

/**
 * Marks cached API data for `path` as stale after a change made elsewhere (for example after
 * creating a bucket on another page), so lists refetch instead of showing old data.
 * Matches the path exactly, with or without a query string, so pages below it
 * (like a deleted function's own page) aren't refetched.
 */
export function invalidate(path: string): Promise<unknown> {
  return mutateCache(
    (key) => Array.isArray(key) && typeof key[0] === "string" && (key[0] === path || key[0].startsWith(`${path}?`)),
  );
}
