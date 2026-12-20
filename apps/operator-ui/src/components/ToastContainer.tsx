import React from "react";
import { IconCheck, IconSparkles, IconX } from "./Icons";

export interface ToastMessage {
  id: number;
  text: string;
  tone: "default" | "success" | "accent" | "error";
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 items-center pointer-events-none px-4 w-full max-w-md">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-btn-primary text-btn-primary-text px-4 py-2 text-xs font-medium shadow-modal animate-fade-up border border-white/10"
        >
          {toast.tone === "success" && (
            <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <IconCheck className="w-2.5 h-2.5" />
            </span>
          )}
          {toast.tone === "accent" && (
            <IconSparkles className="w-3.5 h-3.5 text-[#D1B274] shrink-0" />
          )}
          {toast.tone === "error" && (
            <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
          )}
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="ml-1 opacity-60 hover:opacity-100 transition"
            aria-label="ปิดการแจ้งเตือน"
          >
            <IconX className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
};
