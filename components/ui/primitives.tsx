"use client";

import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import type { PageStatus, TabColor } from "@/lib/constants";
import { PAGE_STATUS_META, TAB_COLOR_META } from "@/lib/constants";

export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ */
/* Button                                                              */
/* ------------------------------------------------------------------ */

export type ButtonVariant =
  | "neutral"
  | "primary"
  | "danger"
  | "success"
  | "info"
  | "dark"
  | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  neutral: "bg-surface",
  primary: "bg-nb-yellow",
  danger: "bg-nb-pink",
  success: "bg-nb-green",
  info: "bg-nb-blue",
  dark: "bg-ink text-white",
  ghost:
    "!border-transparent !shadow-none bg-transparent hover:!border-ink hover:bg-surface",
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: "h-8 px-2.5 text-[13px]",
  md: "h-10 px-3.5 text-[14px]",
  lg: "h-12 px-5 text-[15px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Renders as a pressed/selected toggle. */
  pressed?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { variant = "neutral", size = "md", pressed, className, type, ...rest },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type ?? "button"}
        aria-pressed={pressed}
        className={cn(
          "nb-btn",
          VARIANT_CLASS[variant],
          SIZE_CLASS[size],
          pressed &&
            "!translate-x-[2px] !translate-y-[2px] !shadow-none !bg-nb-yellow",
          className
        )}
        {...rest}
      />
    );
  }
);

export interface IconButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: ButtonVariant;
  size?: "sm" | "md";
  pressed?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    { label, variant = "neutral", size = "md", pressed, className, type, ...rest },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type ?? "button"}
        aria-label={label}
        title={label}
        aria-pressed={pressed}
        className={cn(
          "nb-btn !px-0",
          VARIANT_CLASS[variant],
          size === "sm" ? "h-8 w-8" : "h-10 w-10",
          pressed &&
            "!translate-x-[2px] !translate-y-[2px] !shadow-none !bg-nb-yellow",
          className
        )}
        {...rest}
      />
    );
  }
);

/* ------------------------------------------------------------------ */
/* Segmented control                                                   */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  label,
  className,
}: {
  value: T;
  options: { id: T; label: ReactNode; title?: string }[];
  onChange: (id: T) => void;
  size?: "sm" | "md";
  label: string;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "inline-flex border-2 border-ink bg-surface shadow-nb-sm",
        className
      )}
    >
      {options.map((opt, i) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={opt.title}
            onClick={() => onChange(opt.id)}
            className={cn(
              "inline-flex items-center gap-1.5 font-bold transition-colors",
              size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-9 px-3 text-[13px]",
              i > 0 && "border-l-2 border-ink",
              active ? "bg-ink text-white" : "hover:bg-nb-yellow-soft"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Chips / badges                                                      */
/* ------------------------------------------------------------------ */

export function Chip({
  active,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 border-2 border-ink px-2.5 text-[13px] font-bold transition-all",
        active
          ? "bg-ink text-white"
          : "bg-surface shadow-nb-xs hover:-translate-x-px hover:-translate-y-px hover:shadow-nb-sm",
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Badge({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 border-2 border-ink bg-surface px-1.5 font-mono text-[11px] font-bold uppercase leading-none tracking-wide",
        className
      )}
    >
      {children}
    </span>
  );
}

export function StatusDot({
  status,
  className,
}: {
  status: PageStatus;
  className?: string;
}) {
  const meta = PAGE_STATUS_META[status];
  return (
    <span
      title={`${meta.label} — ${meta.description}`}
      className={cn(
        "inline-block h-3 w-3 shrink-0 border-2 border-ink",
        meta.dotClass,
        className
      )}
    />
  );
}

export function StatusBadge({ status }: { status: PageStatus }) {
  const meta = PAGE_STATUS_META[status];
  return (
    <Badge className={meta.badgeClass}>
      <span className="sr-only">Status: </span>
      {meta.label}
    </Badge>
  );
}

export function FlagBadge({ tab }: { tab: TabColor }) {
  if (tab === "none") return null;
  const meta = TAB_COLOR_META[tab];
  return <Badge className={meta.flagBgClass}>{meta.shortLabel}</Badge>;
}

/* ------------------------------------------------------------------ */
/* Sheet — the white working surface for editors and documents        */
/* ------------------------------------------------------------------ */

export function Sheet({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "print-paper-sheet relative border-[3px] border-ink bg-surface shadow-nb-lg",
        className
      )}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Empty state                                                         */
/* ------------------------------------------------------------------ */

export function EmptyState({
  icon,
  title,
  body,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-md flex-col items-center gap-4 border-[3px] border-dashed border-ink bg-surface/60 px-8 py-10 text-center",
        className
      )}
    >
      {icon && (
        <div className="flex h-14 w-14 items-center justify-center border-[3px] border-ink bg-nb-yellow shadow-nb-sm">
          {icon}
        </div>
      )}
      <h2 className="text-xl font-bold uppercase tracking-tight">{title}</h2>
      {body && <p className="text-[14px] leading-relaxed text-muted">{body}</p>}
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Colour swatches                                                     */
/* ------------------------------------------------------------------ */

export function ColorSwatches({
  colors,
  value,
  onChange,
  label,
}: {
  colors: readonly { name: string; hex: string }[];
  value: string;
  onChange: (hex: string) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {colors.map((c) => {
        const active = c.hex.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={c.hex}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={c.name}
            title={c.name}
            onClick={() => onChange(c.hex)}
            className={cn(
              "h-8 w-8 border-2 border-ink transition-transform",
              active
                ? "translate-x-[2px] translate-y-[2px] outline-2 outline-offset-2 outline-ink"
                : "shadow-nb-xs hover:-translate-x-px hover:-translate-y-px"
            )}
            style={{ backgroundColor: c.hex }}
          />
        );
      })}
    </div>
  );
}
