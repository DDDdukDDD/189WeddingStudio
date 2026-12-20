import React from "react";

export interface ToastMessage {
  id: number;
  text: string;
  tone: "default" | "success" | "accent" | "error";
}

/** Shows the latest message only. Tap to dismiss. */
export const ToastContainer: React.FC<{ toasts: ToastMessage[]; onDismiss: (id: number) => void }> = ({
  toasts,
  onDismiss,
}) => {
  const last = toasts[toasts.length - 1];
  if (!last) return null;
  return (
    <div className="toast" role={last.tone === "error" ? "alert" : "status"} onClick={() => onDismiss(last.id)}>
      {last.text}
    </div>
  );
};
