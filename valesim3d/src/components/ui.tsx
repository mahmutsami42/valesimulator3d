"use client";

import type { ReactNode } from "react";

export type ActFn = (
  type: string,
  payload?: Record<string, unknown>,
  opts?: { silent?: boolean },
) => Promise<{ ok: boolean; message?: string; data?: Record<string, unknown> }>;

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-900 text-slate-100 shadow-2xl ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-slate-800/80 px-5 py-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
            {subtitle && <p className="text-sm text-slate-400">{subtitle}</p>}
          </div>
          {onClose && (
            <button onClick={onClose} className="rounded-lg border border-white/15 px-3 py-1 text-sm hover:bg-white/10" aria-label="Kapat">
              Kapat ✕ <span className="text-xs text-slate-400">(Esc)</span>
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t border-white/10 bg-slate-800/60 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Btn({
  children,
  onClick,
  tone = "default",
  disabled,
  small,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: "default" | "primary" | "danger" | "good" | "ghost";
  disabled?: boolean;
  small?: boolean;
  title?: string;
}) {
  const tones = {
    default: "bg-slate-700 hover:bg-slate-600 border-white/10",
    primary: "bg-blue-600 hover:bg-blue-500 border-blue-300/30",
    danger: "bg-red-700 hover:bg-red-600 border-red-300/30",
    good: "bg-emerald-700 hover:bg-emerald-600 border-emerald-300/30",
    ghost: "bg-transparent hover:bg-white/10 border-white/20",
  };
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-lg border font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]} ${small ? "px-2.5 py-1 text-xs" : "px-4 py-2 text-sm"}`}
    >
      {children}
    </button>
  );
}

export function Stars({ n }: { n: number }) {
  return (
    <span aria-label={`${n} / 5 yıldız`} className="whitespace-nowrap text-amber-300">
      {"★".repeat(n)}
      <span className="text-slate-600">{"★".repeat(5 - n)}</span> <span className="text-xs text-slate-300">({n}/5)</span>
    </span>
  );
}

export function Chip({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "green" | "red" | "amber" | "blue" }) {
  const t = {
    slate: "bg-slate-700 text-slate-100",
    green: "bg-emerald-900 text-emerald-100 border-emerald-500/40",
    red: "bg-red-900 text-red-100 border-red-500/40",
    amber: "bg-amber-900 text-amber-100 border-amber-500/40",
    blue: "bg-blue-900 text-blue-100 border-blue-500/40",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-0.5 text-xs font-semibold ${t}`}>{children}</span>;
}

export function ReceiptPaper({ r }: { r: Record<string, unknown> }) {
  const row = (k: string, v: string | number | null | undefined) => (
    <div className="flex justify-between gap-4">
      <span>{k}</span>
      <span className="text-right font-bold">{v}</span>
    </div>
  );
  return (
    <div className="mx-auto w-full max-w-sm rounded-sm bg-[#f8f5ec] p-4 font-mono text-[13px] leading-6 text-slate-900 shadow-xl" style={{ backgroundImage: "repeating-linear-gradient(transparent, transparent 23px, rgba(0,0,0,.04) 24px)" }}>
      <div className="text-center font-bold">{String(r.business)}</div>
      <div className="text-center text-xs">VALE HİZMET FİŞİ</div>
      <div className="my-2 border-t border-dashed border-slate-500" />
      {row("Fiş No:", String(r.no))}
      {row("Tarih:", `${r.date} ${r.time}`)}
      {row("Müşteri:", String(r.customer))}
      {row("Araç:", String(r.vehicle))}
      {row("Plaka:", String(r.plate))}
      {row("Park Yeri:", `Park Yeri ${r.spaceNo}`)}
      <div className="my-2 border-t border-dashed border-slate-500" />
      {row("Giriş:", String(r.entry))}
      {row("Araç İsteği:", String(r.request))}
      {row("Süre:", String(r.duration))}
      <div className="my-2 border-t border-dashed border-slate-500" />
      <div className="flex justify-between text-base font-bold">
        <span>Tutar:</span>
        <span>{new Intl.NumberFormat("tr-TR").format(Number(r.total))} TL</span>
      </div>
      {row("Ödeme:", String(r.method))}
      {r.given != null && row("Alınan:", `${new Intl.NumberFormat("tr-TR").format(Number(r.given))} TL`)}
      {r.change != null && row("Para Üstü:", `${new Intl.NumberFormat("tr-TR").format(Number(r.change))} TL`)}
      <div className="my-2 border-t border-dashed border-slate-500" />
      <div className="text-center text-xs">Bizi tercih ettiğiniz için teşekkür ederiz.</div>
      <div className="text-center text-xs">İyi yolculuklar dileriz!</div>
    </div>
  );
}
