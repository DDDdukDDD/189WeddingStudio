const SHAPES = {
  plus: <path d="M12 5v14M5 12h14" />,
  camera: <><path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.5" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  move: <><path d="M3 6h6l2 2h10v11H3z" /><path d="M9 13.5h6M12.5 11l2.5 2.5-2.5 2.5" /></>,
  qr: <><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" /><path d="M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 20v-2" /></>,
  latest: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
};

/** Thin line icons, drawn to match the main menu. */
export const Icon = ({ name }: { name: keyof typeof SHAPES }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{SHAPES[name]}</svg>
);
