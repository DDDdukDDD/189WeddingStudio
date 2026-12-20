import { useEffect, useRef, type ReactNode } from "react";

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-label={props.title}
      onClose={props.onClose}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div className="row" style={{ marginBottom: 14 }}>
        <h2>{props.title}</h2>
        <button type="button" className="txt" onClick={close}>ปิด</button>
      </div>
      {props.children}
    </dialog>
  );
}
