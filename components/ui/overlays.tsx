"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn, IconButton } from "./primitives";

/* ------------------------------------------------------------------ */
/* Menu / popover                                                      */
/* ------------------------------------------------------------------ */

const MenuContext = createContext<{ close: () => void }>({ close: () => {} });

export interface MenuTriggerProps {
  onClick: () => void;
  "aria-expanded": boolean;
  "aria-haspopup": "menu" | "dialog";
  "aria-controls": string;
}

export function Menu({
  renderTrigger,
  children,
  align = "start",
  width = "w-60",
  kind = "menu",
  side = "bottom",
  className,
}: {
  renderTrigger: (props: MenuTriggerProps & { open: boolean }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: "start" | "end";
  width?: string;
  /** "dialog" for popovers containing form controls (no arrow-key roving). */
  kind?: "menu" | "dialog";
  /** Open below the trigger (default) or above it, e.g. in a footer. */
  side?: "bottom" | "top";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        rootRef.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    const first = panelRef.current?.querySelector<HTMLElement>(
      kind === "menu"
        ? '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])'
        : "input, select, textarea, button",
    );
    first?.focus();
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, kind]);

  function onPanelKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (kind !== "menu") return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])',
      ) ?? [],
    );
    const idx = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "ArrowDown"
        ? items[(idx + 1) % items.length]
        : items[(idx - 1 + items.length) % items.length];
    next?.focus();
  }

  return (
    <MenuContext.Provider value={{ close }}>
      <div ref={rootRef} className={cn("relative", className)}>
        {renderTrigger({
          open,
          onClick: () => setOpen((v) => !v),
          "aria-expanded": open,
          "aria-haspopup": kind,
          "aria-controls": id,
        })}
        {open && (
          <div
            ref={panelRef}
            id={id}
            role={kind}
            onKeyDown={onPanelKeyDown}
            className={cn(
              "nb-anim-pop absolute z-50 border-[3px] border-ink bg-surface p-1.5 shadow-nb",
              side === "top"
                ? "bottom-[calc(100%+8px)]"
                : "top-[calc(100%+8px)]",
              align === "end" ? "right-0" : "left-0",
              width,
            )}
          >
            {typeof children === "function" ? children(close) : children}
          </div>
        )}
      </div>
    </MenuContext.Provider>
  );
}

export function MenuItem({
  onSelect,
  icon,
  children,
  danger,
  disabled,
  checked,
  hint,
  keepOpen,
}: {
  onSelect: () => void;
  icon?: ReactNode;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** When defined, renders as a radio item. */
  checked?: boolean;
  hint?: ReactNode;
  keepOpen?: boolean;
}) {
  const { close } = useContext(MenuContext);
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        onSelect();
        if (!keepOpen) close();
      }}
      className={cn(
        "flex w-full items-center gap-2.5 border-2 border-transparent px-2.5 py-2 text-left text-[14px] font-medium outline-none",
        "hover:border-ink focus-visible:border-ink disabled:cursor-not-allowed disabled:opacity-40",
        danger
          ? "hover:bg-nb-pink focus-visible:bg-nb-pink"
          : "hover:bg-nb-yellow focus-visible:bg-nb-yellow",
        checked && "bg-nb-yellow-soft font-bold",
      )}
    >
      {icon && (
        <span className="flex h-4 w-4 shrink-0 items-center">{icon}</span>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {checked && (
        <span aria-hidden className="text-[12px] font-bold">
          ●
        </span>
      )}
      {hint && <span className="font-mono text-[11px] text-muted">{hint}</span>}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <div className="nb-label px-2.5 pb-1 pt-2 text-[11px] text-muted">
      {children}
    </div>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1.5 border-t-2 border-ink" />;
}

/* ------------------------------------------------------------------ */
/* Shared overlay behaviour                                            */
/* ------------------------------------------------------------------ */

function useOverlay(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    function onKey(e: KeyboardEvent) {
      const panel = panelRef.current;
      if (
        !panel ||
        Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1) !==
          panel
      )
        return;
      if (e.key === "Tab") {
        const controls = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select,textarea,a[href],[tabindex="0"]',
          ),
        ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (
          first &&
          last &&
          (e.shiftKey
            ? document.activeElement === first
            : document.activeElement === last)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    }
    document.addEventListener("keydown", onKey);
    // In priority order (not document order), so the close button in the
    // header does not win over the first field.
    const panel = panelRef.current;
    const focusable =
      panel?.querySelector<HTMLElement>("[data-autofocus]") ??
      panel?.querySelector<HTMLElement>(
        "textarea:not([readonly]), input:not([type=hidden]):not([hidden])",
      ) ??
      panel?.querySelector<HTMLElement>("button");
    focusable?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  return panelRef;
}

/* ------------------------------------------------------------------ */
/* Drawer (right slide-over)                                           */
/* ------------------------------------------------------------------ */

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  width = "w-[380px]",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  const panelRef = useOverlay(open, onClose);
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="no-print fixed inset-0 z-40 flex justify-end">
      <button
        type="button"
        aria-label="Close panel"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/25"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        className={cn(
          "nb-anim-slide relative flex h-full max-w-[92vw] flex-col border-l-[3px] border-ink bg-paper shadow-[-8px_0_0_0_#111]",
          width,
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b-[3px] border-ink bg-surface px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold uppercase tracking-tight">
              {title}
            </h2>
            {subtitle && (
              <p className="truncate font-mono text-[12px] text-muted">
                {subtitle}
              </p>
            )}
          </div>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X className="h-4 w-4" strokeWidth={2.5} />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

export function Modal({
  open,
  onClose,
  title,
  children,
  width = "max-w-md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  const panelRef = useOverlay(open, onClose);
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/40"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        className={cn(
          "nb-anim-pop relative w-full border-[3px] border-ink bg-surface shadow-nb-lg",
          width,
        )}
      >
        <div className="flex items-center justify-between border-b-[3px] border-ink bg-nb-yellow px-5 py-3">
          <h2 className="text-lg font-bold uppercase tracking-tight">
            {title}
          </h2>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X className="h-4 w-4" strokeWidth={2.5} />
          </IconButton>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Confirm dialog                                                      */
/* ------------------------------------------------------------------ */

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Delete",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <div className="space-y-5">
        <div className="text-[14px] leading-relaxed">{body}</div>
        <div className="flex justify-end gap-3">
          <button type="button" className="nb-btn h-10 px-4" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            data-autofocus
            className="nb-btn h-10 bg-nb-pink px-4"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
