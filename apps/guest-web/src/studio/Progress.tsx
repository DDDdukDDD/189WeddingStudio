/** How much has been sent, in numbers and as a bar. */
export function Progress(props: { label: string; done: number; total: number; failed?: number }) {
  const { label, done, total, failed = 0 } = props;
  return (
    <div className="progress">
      <span>{label}</span>
      <span className={failed ? "bad" : "mute"}>
        {done.toLocaleString("th-TH")} จาก {total.toLocaleString("th-TH")}
        {failed > 0 && ` ไม่สำเร็จ ${failed}`}
      </span>
      <progress aria-label={label} value={done} max={total || 1} />
    </div>
  );
}
