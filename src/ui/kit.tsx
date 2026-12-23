import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { ContextMenu as C, Dialog as D, DropdownMenu as M, Popover as P, Select as S, Switch as W, Tooltip as T } from "radix-ui";
import { useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { cn } from "./cn";

// The whole component set. Dark only, one look; anything shown twice in the app lives here.

const BUTTON = {
  primary: "bg-paper text-ground hover:bg-white font-semibold",
  secondary: "bg-raised text-ink border border-line2 hover:bg-active",
  ghost: "text-dim hover:bg-active hover:text-ink",
  accent: "bg-accent text-ground hover:bg-[#629bff] font-semibold",
  danger: "bg-bad-bg text-bad border border-[#4a2422] hover:bg-[#361b1b]",
} as const;
const SIZE = { sm: "h-8 px-3 text-[13px] gap-1.5", md: "h-9 px-4 text-[13.5px] gap-2", lg: "h-10 px-[18px] text-sm gap-2" } as const;

type ButtonProps = ComponentProps<"button"> & { variant?: keyof typeof BUTTON; size?: keyof typeof SIZE; loading?: boolean };
export function Button({ variant = "secondary", size = "md", loading, className, children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "press inline-flex shrink-0 items-center justify-center rounded-full font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
        BUTTON[variant],
        SIZE[size],
        className,
      )}
      {...props}
    >
      {loading && <LoaderCircle className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

type IconButtonProps = Omit<ComponentProps<"button">, "title"> & { label: string; keys?: string; active?: boolean; side?: "top" | "right" | "bottom" | "left" };
export function IconButton({ label, keys, active, side, className, ...props }: IconButtonProps) {
  return (
    <Tip label={label} keys={keys} side={side}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "press inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-dim hover:bg-active hover:text-ink disabled:pointer-events-none disabled:opacity-40 data-[state=open]:bg-active data-[state=open]:text-ink [&_svg]:size-4",
          active && "bg-active text-ink",
          className,
        )}
        {...props}
      />
    </Tip>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded-[5px] bg-line px-1.5 py-px font-sans text-[11px] text-muted">{children}</kbd>;

export const TipProvider = ({ children }: { children: ReactNode }) => (
  <T.Provider delayDuration={450} skipDelayDuration={250}>
    {children}
  </T.Provider>
);

export function Tip({ label, keys, side = "bottom", children }: { label: ReactNode; keys?: string; side?: "top" | "right" | "bottom" | "left"; children: ReactNode }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-[80] flex max-w-72 origin-(--radix-tooltip-content-transform-origin) items-center gap-2 rounded-lg bg-[#2b2b31] px-2.5 py-1.5 text-[12.5px] text-ink shadow-float data-[state=delayed-open]:animate-pop-in"
        >
          {label}
          {keys && <span className="text-[11px] text-dim">{keys}</span>}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

const FIELD =
  "w-full rounded-[10px] border border-line2 bg-well px-3 text-[13.5px] text-ink transition-[border-color,box-shadow] duration-150 hover:border-[#36363d] focus:border-accent focus:shadow-[0_0_0_3px_rgb(76_141_255/0.18)] focus:outline-none disabled:opacity-50 aria-invalid:border-bad";
export const Input = ({ className, ...props }: ComponentProps<"input">) => <input className={cn(FIELD, "h-9", className)} {...props} />;
export const Textarea = ({ className, ...props }: ComponentProps<"textarea">) => <textarea className={cn(FIELD, "scroll min-h-24 py-2.5", className)} {...props} />;

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-[13px] font-medium text-soft">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="text-[12.5px] text-bad">
          {error}
        </span>
      ) : (
        hint && <span className="text-[12.5px] text-muted">{hint}</span>
      )}
    </label>
  );
}

export type Option<V extends string = string> = { value: V; label: ReactNode; hint?: ReactNode; disabled?: boolean; style?: CSSProperties };
export function Select<V extends string>({ value, onChange, options, label, className, placeholder }: { value: V; onChange: (value: V) => void; options: readonly Option<V>[]; label: string; className?: string; placeholder?: string }) {
  return (
    <S.Root value={value} onValueChange={(v) => onChange(v as V)}>
      <S.Trigger aria-label={label} className={cn(FIELD, "flex h-9 items-center justify-between gap-2 text-left data-[state=open]:border-accent", className)}>
        <span className="truncate">
          <S.Value placeholder={placeholder} />
        </span>
        <S.Icon>
          <ChevronDown className="size-3.5 shrink-0 text-muted" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={6}
          collisionPadding={8}
          className="z-[70] max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-hidden rounded-xl border border-line2 bg-raised shadow-float data-[state=open]:animate-pop-in"
        >
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className="relative flex min-h-8 items-center gap-3 rounded-lg py-1.5 pr-8 pl-2.5 text-[13.5px] outline-none select-none data-[disabled]:opacity-40 data-[highlighted]:bg-press"
              >
                <S.ItemText>
                  <span style={o.style}>{o.label}</span>
                </S.ItemText>
                {o.hint && <span className="ml-auto text-xs text-muted">{o.hint}</span>}
                <S.ItemIndicator className="absolute right-2.5">
                  <Check className="size-3.5 text-accent-ink" />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

export function Segmented<V extends string>({ value, onChange, options, label, className }: { value: V; onChange: (value: V) => void; options: readonly { value: V; label: ReactNode; title?: string; disabled?: boolean }[]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex gap-0.5 rounded-[10px] border border-line bg-ground p-[3px]", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.title}
          title={o.title}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className="press flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium whitespace-nowrap text-muted hover:text-ink disabled:pointer-events-none disabled:opacity-35 aria-checked:bg-active aria-checked:text-ink [&_svg]:size-4"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <W.Root
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      disabled={disabled}
      className="relative h-5 w-9 shrink-0 rounded-full bg-press transition-colors duration-150 disabled:opacity-40 data-[state=checked]:bg-accent"
    >
      <W.Thumb className="block size-4 translate-x-0.5 rounded-full bg-paper shadow-sm transition-transform duration-150 ease-out data-[state=checked]:translate-x-[18px]" />
    </W.Root>
  );
}

type SliderProps = { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; onCommit?: () => void; format?: (value: number) => string };
/** Label, value and range in one. `onCommit` fires when the drag ends, so a drag is one undo step. */
export function Slider({ label, value, min, max, step, onChange, onCommit, format = String }: SliderProps) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex justify-between text-[13px]">
        <span className="text-dim">{label}</span>
        <span className="text-muted">{format(value)}</span>
      </span>
      <input
        type="range"
        className="slider"
        {...{ min, max, step, value }}
        aria-valuetext={format(value)}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </label>
  );
}

export function Progress({ value, className, label = "Voortgang" }: { value: number; className?: string; label?: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} className={cn("h-1 overflow-hidden rounded-full bg-press", className)}>
      <div className="h-full origin-left rounded-full bg-accent transition-transform duration-300 ease-out" style={{ transform: `scaleX(${Math.min(1, Math.max(0, value))})` }} />
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("animate-shimmer rounded-xl bg-raised", className)} />;
export const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-label="Laden" className={cn("size-4 animate-spin text-muted", className)} />;

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="enter flex flex-col items-center gap-3 px-6 py-16 text-center">
      {icon && <span className="mb-1 flex size-12 items-center justify-center rounded-2xl border border-line bg-raised text-muted [&_svg]:size-5">{icon}</span>}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children && <p className="max-w-sm text-[13.5px] text-balance text-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Badge({ name, color, size = 20, className }: { name: string; color: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center font-extrabold text-ground", className)}
      style={{ width: size, height: size, borderRadius: size * 0.28, background: color, fontSize: size * 0.48 }}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full bg-press font-semibold" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/* ---------------------------------------------------------------- floating */

const FLOAT = "z-[70] rounded-xl border border-line2 bg-raised shadow-float data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out";
const ITEM =
  "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-press [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted";

export type MenuItem = { label: ReactNode; icon?: ReactNode; keys?: string; onSelect: () => void; danger?: boolean; disabled?: boolean; checked?: boolean } | "-" | { heading: string } | false | null | undefined;

function items(list: readonly MenuItem[], kit: typeof M | typeof C) {
  return list.map((item, i) => {
    if (!item) return null;
    if (item === "-") return <kit.Separator key={i} className="my-1 h-px bg-line2" />;
    if ("heading" in item)
      return (
        <kit.Label key={i} className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-faint">
          {item.heading}
        </kit.Label>
      );
    return (
      <kit.Item key={i} disabled={item.disabled} onSelect={item.onSelect} className={cn(ITEM, item.danger && "text-bad [&_svg]:text-bad")}>
        {item.icon}
        <span className="flex-1 truncate">{item.label}</span>
        {item.checked && <Check className="text-accent-ink!" />}
        {item.keys && <span className="pl-4 text-xs text-faint">{item.keys}</span>}
      </kit.Item>
    );
  });
}

export function Menu({ trigger, items: list, align = "end", side, className }: { trigger: ReactNode; items: readonly MenuItem[]; align?: "start" | "center" | "end"; side?: "top" | "right" | "bottom" | "left"; className?: string }) {
  return (
    <M.Root modal={false}>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          onClick={(e) => e.stopPropagation()}
          className={cn(FLOAT, "scroll max-h-(--radix-dropdown-menu-content-available-height) min-w-52 origin-(--radix-dropdown-menu-content-transform-origin) p-1", className)}
        >
          {items(list, M)}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

/** Right-click menu. `items` is a function so it reflects what is selected at the moment of the click. */
export function ContextMenu({ children, items: list, onOpen }: { children: ReactNode; items: () => readonly MenuItem[]; onOpen?: () => void }) {
  return (
    <C.Root modal={false} onOpenChange={(open) => open && onOpen?.()}>
      <C.Trigger asChild>{children}</C.Trigger>
      <C.Portal>
        <C.Content collisionPadding={8} className={cn(FLOAT, "min-w-56 origin-(--radix-context-menu-content-transform-origin) p-1")}>
          <LazyItems list={list} />
        </C.Content>
      </C.Portal>
    </C.Root>
  );
}
const LazyItems = ({ list }: { list: () => readonly MenuItem[] }) => items(list(), C);

export function Popover({ trigger, children, align = "center", side, className, open, onOpenChange, keepFocus }: { trigger: ReactNode; children: ReactNode; /** Leaves the focus on the trigger, for when the first button inside is one you should not press by accident. */ keepFocus?: boolean; align?: "start" | "center" | "end"; side?: "top" | "right" | "bottom" | "left"; className?: string; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content onOpenAutoFocus={keepFocus ? (e) => e.preventDefault() : undefined} align={align} side={side} sideOffset={8} collisionPadding={12} className={cn(FLOAT, "origin-(--radix-popover-content-transform-origin) p-3 focus-visible:outline-none", className)}>
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

type DialogProps = { open: boolean; onClose: () => void; title: string; description?: ReactNode; children?: ReactNode; footer?: ReactNode; className?: string; hideTitle?: boolean };
export function Dialog({ open, onClose, title, description, children, footer, className, hideTitle }: DialogProps) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        {/* The wrapper centres, so the panel's own transform is free for the animation. */}
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-6">
          <D.Content
            {...(description ? {} : { "aria-describedby": undefined })}
            // Only fires when no field asked for the focus; the first button would light up and show its tooltip.
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              (e.currentTarget as HTMLElement).focus();
            }}
            className={cn(
              "pointer-events-auto flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl border border-line2 bg-surface shadow-float focus:outline-none data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in",
              className,
            )}
          >
            <div className={cn("flex flex-col gap-1 px-6 pt-5", hideTitle && "sr-only")}>
              <D.Title className="text-base font-semibold">{title}</D.Title>
              {description && <D.Description className="text-[13.5px] text-muted">{description}</D.Description>}
            </div>
            <div className="scroll flex min-h-0 flex-col gap-4 px-6 py-5 empty:hidden">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
          </D.Content>
        </div>
      </D.Portal>
    </D.Root>
  );
}

/** A dialog with a form: Enter submits, errors show inline, the button spins while saving. */
export function FormDialog({ open, onClose, title, description, submit, onSubmit, children, danger, disabled }: Omit<DialogProps, "footer"> & { submit: string; onSubmit: () => Promise<unknown>; danger?: boolean; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setError(null);
    onClose();
  };
  return (
    <Dialog open={open} onClose={() => !busy && close()} title={title} description={description}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await onSubmit();
            close();
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={close} disabled={busy}>
            Annuleren
          </Button>
          <Button type="submit" variant={danger ? "danger" : "primary"} loading={busy} disabled={disabled}>
            {submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
