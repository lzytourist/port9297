"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import BreadcrumbGroup, { type BreadcrumbGroupProps } from "@cloudscape-design/components/breadcrumb-group";
import Button from "@cloudscape-design/components/button";
import type { FlashbarProps } from "@cloudscape-design/components/flashbar";
import { useCallLog } from "@/components/CallLog";
import { ApiRequestError } from "@/lib/api";

/**
 * Page-level parts of the console frame that pages fill in: breadcrumbs and flash
 * notifications (with a "View API call" button, so every action can show its code).
 */
interface PageChromeValue {
  breadcrumbs: BreadcrumbGroupProps.Item[];
  setBreadcrumbs: (items: BreadcrumbGroupProps.Item[]) => void;
  /** Flash messages for the current page. */
  flashes: FlashbarProps.MessageDefinition[];
  /**
   * Shows a flash message on the current page, or on `options.path` when the action
   * navigates elsewhere afterwards (like "Create bucket" returning to the list).
   */
  flash: (
    message: Omit<FlashbarProps.MessageDefinition, "id" | "dismissible" | "onDismiss">,
    options?: { path?: string },
  ) => void;
  clearFlashes: () => void;
}

const PageChromeContext = createContext<PageChromeValue | null>(null);

const MAX_FLASHES = 3;

export function PageChromeProvider({ children }: { children: React.ReactNode }) {
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbGroupProps.Item[]>([]);
  const [allFlashes, setFlashes] = useState<(FlashbarProps.MessageDefinition & { path: string })[]>([]);
  const nextId = useRef(0);
  const pathname = usePathname();

  const flash = useCallback<PageChromeValue["flash"]>(
    (message, options) => {
      const id = `flash-${nextId.current++}`;
      const dismiss = () => setFlashes((all) => all.filter((f) => f.id !== id));
      // Flashes belong to a page, not its query string (secret pages are /secretsmanager/secret?name=...).
      const path = (options?.path ?? pathname).split("?")[0];
      setFlashes((all) =>
        [{ ...message, id, path, dismissible: true, onDismiss: dismiss }, ...all.filter((f) => f.path === path)].slice(
          0,
          MAX_FLASHES,
        ),
      );
    },
    [pathname],
  );
  const clearFlashes = useCallback(() => setFlashes([]), []);
  // Like the console, messages belong to the page they were shown on.
  const flashes = useMemo(() => allFlashes.filter((f) => f.path === pathname), [allFlashes, pathname]);

  const value = useMemo(
    () => ({ breadcrumbs, setBreadcrumbs, flashes, flash, clearFlashes }),
    [breadcrumbs, flashes, flash, clearFlashes],
  );
  return <PageChromeContext.Provider value={value}>{children}</PageChromeContext.Provider>;
}

export function usePageChrome(): PageChromeValue {
  const value = useContext(PageChromeContext);
  if (!value) throw new Error("usePageChrome must be used inside PageChromeProvider");
  return value;
}

/** Sets the page's breadcrumbs. Pass a stable value (e.g. from useMemo) or plain literals. */
export function useBreadcrumbs(items: BreadcrumbGroupProps.Item[]) {
  const { setBreadcrumbs } = usePageChrome();
  const key = JSON.stringify(items);
  useEffect(() => {
    setBreadcrumbs(JSON.parse(key));
  }, [key, setBreadcrumbs]);
}

/** Breadcrumbs for the AppLayout slot, routed client-side. */
export function Breadcrumbs() {
  const { breadcrumbs } = usePageChrome();
  const router = useRouter();
  if (breadcrumbs.length === 0) return null;
  return (
    <BreadcrumbGroup
      items={breadcrumbs}
      ariaLabel="Breadcrumbs"
      expandAriaLabel="Show path"
      onFollow={(event) => {
        event.preventDefault();
        router.push(event.detail.href);
      }}
    />
  );
}

/** What went wrong, for showing inside a dialog. */
export interface ActionError {
  title: string;
  message: string;
  notImplemented: boolean;
}

/** The outcome of useAction: the action's value when it succeeded, or the error. */
export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: ActionError };

/**
 * Runs a console action and reports the outcome as a flash message with a
 * "View API call" button. Check `ok` rather than the value: many actions succeed with no body.
 */
export function useAction() {
  const { flash } = usePageChrome();
  const { showCall, getLastActionCallIds, beginAction } = useCallLog();

  return useCallback(
    async <T,>(
      action: () => Promise<T>,
      success?: string | ((result: T) => string),
      /**
       * successPath: show the success message on another page (when the action navigates).
       * inlineError: don't flash errors; the caller shows `error` itself (in a dialog, where
       * a flash message would be hidden behind it).
       */
      options?: { successPath?: string; inlineError?: boolean },
    ): Promise<ActionResult<T>> => {
      // Each message keeps the calls its own action made, even after later actions.
      const viewCall = () => {
        const id = getLastActionCallIds().at(-1);
        return id ? (
          <Button onClick={() => showCall(id)} iconName="script">
            View API call
          </Button>
        ) : undefined;
      };
      beginAction();
      try {
        const result = await action();
        if (success) {
          flash(
            {
              type: "success",
              content: typeof success === "function" ? success(result) : success,
              action: viewCall(),
            },
            { path: options?.successPath },
          );
        }
        return { ok: true, value: result };
      } catch (error) {
        const e = error instanceof ApiRequestError ? error : null;
        const details: ActionError = {
          title: e?.notImplemented ? "Not supported by AWS Emulator yet" : (e?.code ?? "Error"),
          message: e?.message ?? String(error),
          notImplemented: Boolean(e?.notImplemented),
        };
        if (!options?.inlineError) {
          flash({
            type: details.notImplemented ? "warning" : "error",
            header: details.title,
            content: details.message,
            action: viewCall(),
          });
        }
        return { ok: false, error: details };
      }
    },
    [flash, showCall, getLastActionCallIds, beginAction],
  );
}

/** Shows an action's error inside a dialog, with a button to open the failed API call. */
export function ActionErrorAlert({ error }: { error: ActionError | null }) {
  const { showLastAction } = useCallLog();
  if (!error) return null;
  return (
    <Alert
      type={error.notImplemented ? "warning" : "error"}
      header={error.title}
      action={
        <Button iconName="script" onClick={showLastAction}>
          View API call
        </Button>
      }
    >
      {error.message}
    </Alert>
  );
}
