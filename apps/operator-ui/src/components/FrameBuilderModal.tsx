import React, { useRef, useState } from "react";
import type { SlotRect, TemplateSummary } from "@backdrop/shared";
import { IconCheck, IconPlus, IconTrash, IconUpload, IconX } from "./Icons";
import { apiFetch } from "../lib/auth";

interface FrameBuilderModalProps {
  engineUrl: string;
  onCreated: (tpl: TemplateSummary) => void;
  onClose: () => void;
}

type DrawTool = "photo" | "qr" | "text";

export const FrameBuilderModal: React.FC<FrameBuilderModalProps> = ({
  engineUrl,
  onCreated,
  onClose,
}) => {
  const [name, setName] = useState("");
  const [layoutMode, setLayoutMode] = useState<"dual-strip" | "postcard">("dual-strip");
  const [dataUrl, setDataUrl] = useState<string>("");
  const [imgW, setImgW] = useState(1200);
  const [imgH, setImgH] = useState(1800);

  const [tool, setTool] = useState<DrawTool>("photo");
  const [photoSlots, setPhotoSlots] = useState<SlotRect[]>([
    { x: 45, y: 55, width: 510, height: 420 },
    { x: 45, y: 510, width: 510, height: 420 },
    { x: 45, y: 965, width: 510, height: 420 },
  ]);
  const [qrSlot, setQrSlot] = useState<SlotRect>({
    x: 425,
    y: 1560,
    width: 130,
    height: 130,
  });
  const [textArea, setTextArea] = useState<SlotRect | null>({
    x: 42,
    y: 1480,
    width: 370,
    height: 240,
  });

  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurr, setDragCurr] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!/image\/png/i.test(file.type) && !file.name.toLowerCase().endsWith(".png")) {
      setErrMsg("กรุณาอัปโหลดไฟล์ .png ที่มีช่องพื้นหลังโปร่งใส");
      return;
    }
    setErrMsg("");
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      const img = new Image();
      img.onload = () => {
        setDataUrl(url);
        setImgW(img.naturalWidth);
        setImgH(img.naturalHeight);
        if (!name) setName(file.name.replace(/\.png$/i, "").replace(/[_-]+/g, " "));
        if (img.naturalWidth > img.naturalHeight) {
          setLayoutMode("postcard");
          setPhotoSlots([{ x: 64, y: 54, width: img.naturalWidth - 128, height: Math.round(img.naturalHeight * 0.75) }]);
          setQrSlot({ x: img.naturalWidth - 224, y: img.naturalHeight - 216, width: 160, height: 160 });
          setTextArea({ x: 64, y: img.naturalHeight - 224, width: img.naturalWidth - 340, height: 176 });
        }
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };

  const applyPreset = (preset: "strip3" | "strip4" | "post1" | "land1") => {
    if (preset === "strip3") {
      setLayoutMode("dual-strip");
      setPhotoSlots([
        { x: Math.round(imgW * 0.0375), y: Math.round(imgH * 0.031), width: Math.round(imgW * 0.425), height: Math.round(imgH * 0.233) },
        { x: Math.round(imgW * 0.0375), y: Math.round(imgH * 0.283), width: Math.round(imgW * 0.425), height: Math.round(imgH * 0.233) },
        { x: Math.round(imgW * 0.0375), y: Math.round(imgH * 0.536), width: Math.round(imgW * 0.425), height: Math.round(imgH * 0.233) },
      ]);
      setQrSlot({ x: Math.round(imgW * 0.354), y: Math.round(imgH * 0.867), width: Math.round(imgW * 0.108), height: Math.round(imgW * 0.108) });
      setTextArea({ x: Math.round(imgW * 0.035), y: Math.round(imgH * 0.822), width: Math.round(imgW * 0.308), height: Math.round(imgH * 0.133) });
    } else if (preset === "strip4") {
      setLayoutMode("dual-strip");
      const ys = [0.026, 0.218, 0.41, 0.602];
      setPhotoSlots(
        ys.map((yf) => ({
          x: Math.round(imgW * 0.035),
          y: Math.round(imgH * yf),
          width: Math.round(imgW * 0.43),
          height: Math.round(imgH * 0.179),
        }))
      );
      setQrSlot({ x: Math.round(imgW * 0.357), y: Math.round(imgH * 0.864), width: Math.round(imgW * 0.108), height: Math.round(imgW * 0.108) });
      setTextArea({ x: Math.round(imgW * 0.035), y: Math.round(imgH * 0.822), width: Math.round(imgW * 0.307), height: Math.round(imgH * 0.133) });
    } else if (preset === "post1") {
      setLayoutMode("postcard");
      setPhotoSlots([{ x: Math.round(imgW * 0.058), y: Math.round(imgH * 0.039), width: Math.round(imgW * 0.884), height: Math.round(imgH * 0.728) }]);
      setQrSlot({ x: Math.round(imgW * 0.8), y: Math.round(imgH * 0.831), width: Math.round(imgW * 0.142), height: Math.round(imgW * 0.142) });
      setTextArea({ x: Math.round(imgW * 0.058), y: Math.round(imgH * 0.808), width: Math.round(imgW * 0.7), height: Math.round(imgH * 0.147) });
    } else {
      setLayoutMode("postcard");
      setPhotoSlots([{ x: Math.round(imgW * 0.036), y: Math.round(imgH * 0.045), width: Math.round(imgW * 0.928), height: Math.round(imgH * 0.75) }]);
      setQrSlot({ x: Math.round(imgW * 0.876), y: Math.round(imgH * 0.82), width: Math.round(imgH * 0.133), height: Math.round(imgH * 0.133) });
      setTextArea({ x: Math.round(imgW * 0.036), y: Math.round(imgH * 0.813), width: Math.round(imgW * 0.81), height: Math.round(imgH * 0.146) });
    }
  };

  const getStageCoords = (e: React.PointerEvent) => {
    const rect = stageRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(imgW, ((e.clientX - rect.left) / rect.width) * imgW));
    const y = Math.max(0, Math.min(imgH, ((e.clientY - rect.top) / rect.height) * imgH));
    return { x, y };
  };

  const finishDrag = () => {
    if (!dragStart || !dragCurr) {
      setDragStart(null);
      setDragCurr(null);
      return;
    }
    const x = Math.round(Math.min(dragStart.x, dragCurr.x));
    const y = Math.round(Math.min(dragStart.y, dragCurr.y));
    const width = Math.round(Math.abs(dragCurr.x - dragStart.x));
    const height = Math.round(Math.abs(dragCurr.y - dragStart.y));

    if (width >= 30 && height >= 30) {
      if (tool === "photo") {
        setPhotoSlots((prev) => [...prev, { x, y, width, height }]);
      } else if (tool === "qr") {
        const size = Math.max(width, height);
        setQrSlot({ x, y, width: size, height: size });
      } else {
        setTextArea({ x, y, width, height });
      }
    }
    setDragStart(null);
    setDragCurr(null);
  };

  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  const handleSave = async () => {
    if (!name.trim()) {
      setErrMsg("กรุณาตั้งชื่อกรอบ");
      return;
    }
    if (!dataUrl) {
      setErrMsg("กรุณาอัปโหลดไฟล์ PNG ก่อน");
      return;
    }
    if (photoSlots.length === 0) {
      setErrMsg("กรุณาวาดช่องรูปอย่างน้อย 1 ช่อง");
      return;
    }
    setSaving(true);
    setErrMsg("");
    try {
      const res = await apiFetch(`${engineUrl}/api/templates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          layoutMode,
          frameDataUrl: dataUrl,
          photoSlots,
          qrSlot,
          textArea: textArea || undefined,
          activate: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "บันทึกกรอบไม่สำเร็จ");
      onCreated(data as TemplateSummary);
      onClose();
    } catch (err: any) {
      setErrMsg(err?.message || "บันทึกกรอบไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const draftRect =
    dragStart && dragCurr
      ? {
          x: Math.min(dragStart.x, dragCurr.x),
          y: Math.min(dragStart.y, dragCurr.y),
          width: Math.abs(dragCurr.x - dragStart.x),
          height: Math.abs(dragCurr.y - dragStart.y),
        }
      : null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-backdrop-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl rounded-3xl bg-surface border border-line shadow-modal overflow-hidden flex flex-col max-h-[92vh] animate-modal-in"
      >
        <div className="px-5 py-4 border-b border-line flex items-center justify-between">
          <div>
            <h2 className="font-sans text-lg font-semibold text-ink">
              Visual Frame Builder
            </h2>
            <p className="text-xs text-ink-muted">
              อัปโหลดไฟล์กรอบ PNG จาก Canva / Photoshop แล้วคลิกลากตีช่องรูป &amp; QR ได้ทันที
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-surface-subtle hover:bg-line flex items-center justify-center text-ink-muted"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-y-auto min-h-0">
          {/* Interactive Canvas */}
          <div className="md:col-span-7 bg-surface-subtle p-5 flex items-center justify-center border-b md:border-b-0 md:border-r border-line">
            {!dataUrl ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full max-w-sm aspect-[2/3] rounded-2xl border-2 border-dashed border-line-strong bg-surface hover:border-accent flex flex-col items-center justify-center gap-3 p-6 text-center transition"
              >
                <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
                  <IconUpload className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold text-ink">เลือกไฟล์กรอบ PNG</div>
                <div className="text-xs text-ink-muted">
                  ขนาดแนะนำ 1200×1800 px (แนวตั้ง) หรือ 1800×1200 px (แนวนอน)
                  <br />
                  พื้นหลังช่องใส่รูปควรเจาะโปร่งใส (Transparent)
                </div>
              </button>
            ) : (
              <div
                ref={stageRef}
                onPointerDown={(e) => {
                  const pt = getStageCoords(e);
                  setDragStart(pt);
                  setDragCurr(pt);
                }}
                onPointerMove={(e) => {
                  if (!dragStart) return;
                  setDragCurr(getStageCoords(e));
                }}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
                style={{ aspectRatio: `${imgW} / ${imgH}` }}
                className="relative w-full max-w-[420px] max-h-[65vh] bg-[repeating-conic-gradient(#e5e2dc_0%_25%,#f6f4ef_0%_50%)_50%/18px_18px] rounded-[6px] shadow-strip cursor-crosshair touch-none select-none overflow-hidden"
              >
                <img
                  src={dataUrl}
                  alt="Custom frame"
                  draggable={false}
                  className="w-full h-full object-fill pointer-events-none"
                />

                {/* Photo slots */}
                {photoSlots.map((r, i) => (
                  <React.Fragment key={`ps-${i}`}>
                    <div
                      style={{
                        left: pct(r.x, imgW),
                        top: pct(r.y, imgH),
                        width: pct(r.width, imgW),
                        height: pct(r.height, imgH),
                      }}
                      className="pointer-events-none absolute border-2 border-sky-500 bg-sky-500/20 flex items-center justify-center text-sky-900 font-bold text-xs"
                    >
                      <span className="bg-sky-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px]">
                        {i + 1}
                      </span>
                    </div>
                    {layoutMode === "dual-strip" && (
                      <div
                        style={{
                          left: pct(r.x + imgW / 2, imgW),
                          top: pct(r.y, imgH),
                          width: pct(r.width, imgW),
                          height: pct(r.height, imgH),
                        }}
                        className="pointer-events-none absolute border border-dashed border-sky-400/80 bg-sky-400/10"
                      />
                    )}
                  </React.Fragment>
                ))}

                {/* QR slot */}
                <div
                  style={{
                    left: pct(qrSlot.x, imgW),
                    top: pct(qrSlot.y, imgH),
                    width: pct(qrSlot.width, imgW),
                    height: pct(qrSlot.height, imgH),
                  }}
                  className="pointer-events-none absolute border-2 border-emerald-500 bg-emerald-500/20 flex items-center justify-center text-[9px] font-bold text-emerald-900"
                >
                  QR
                </div>

                {/* Text slot */}
                {textArea && (
                  <div
                    style={{
                      left: pct(textArea.x, imgW),
                      top: pct(textArea.y, imgH),
                      width: pct(textArea.width, imgW),
                      height: pct(textArea.height, imgH),
                    }}
                    className="pointer-events-none absolute border-2 border-amber-500 bg-amber-500/15 flex items-center justify-center text-[9px] font-bold text-amber-900"
                  >
                    TEXT
                  </div>
                )}

                {/* Active drawing preview */}
                {draftRect && (
                  <div
                    style={{
                      left: pct(draftRect.x, imgW),
                      top: pct(draftRect.y, imgH),
                      width: pct(draftRect.width, imgW),
                      height: pct(draftRect.height, imgH),
                    }}
                    className="pointer-events-none absolute border-2 border-dashed border-accent bg-accent/25"
                  />
                )}
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="md:col-span-5 p-5 space-y-4 overflow-y-auto">
            <input
              ref={fileRef}
              type="file"
              accept="image/png"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />

            <label className="block">
              <span className="text-xs font-semibold text-ink">ชื่อกรอบ</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="เช่น Minimal Cream 2026"
                className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
              />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-subtle hover:bg-line px-3 py-2 text-xs font-medium text-ink"
              >
                <IconUpload className="w-3.5 h-3.5" />
                {dataUrl ? `เปลี่ยน PNG (${imgW}×${imgH})` : "อัปโหลด PNG"}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-ink">รูปแบบการตัดพิมพ์</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setLayoutMode("dual-strip")}
                  className={`rounded-xl py-2 text-xs font-medium border ${
                    layoutMode === "dual-strip"
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-muted"
                  }`}
                >
                  Dual Strip 2×6
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("postcard")}
                  className={`rounded-xl py-2 text-xs font-medium border ${
                    layoutMode === "postcard"
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-muted"
                  }`}
                >
                  Postcard 4×6 / 6×4
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-ink">เครื่องมือลากวางบนกรอบ</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ["photo", "ช่องรูป", "border-sky-500 text-sky-600 bg-sky-500/10"],
                    ["qr", "ตำแหน่ง QR", "border-emerald-500 text-emerald-600 bg-emerald-500/10"],
                    ["text", "ข้อความ", "border-amber-500 text-amber-600 bg-amber-500/10"],
                  ] as const
                ).map(([k, label, activeCls]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTool(k)}
                    className={`rounded-xl py-2 text-[11px] font-semibold border transition ${
                      tool === k ? activeCls : "border-line bg-surface text-ink-muted"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-ink">วางพิกัดเร็ว (Presets)</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPreset("strip3")}
                  className="rounded-lg border border-line bg-surface hover:bg-surface-subtle py-1.5 text-[11px] text-ink"
                >
                  3 รูปคู่ 2×6
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("strip4")}
                  className="rounded-lg border border-line bg-surface hover:bg-surface-subtle py-1.5 text-[11px] text-ink"
                >
                  4 รูปคู่ 2×6
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("post1")}
                  className="rounded-lg border border-line bg-surface hover:bg-surface-subtle py-1.5 text-[11px] text-ink"
                >
                  1 รูป 4×6 ตั้ง
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("land1")}
                  className="rounded-lg border border-line bg-surface hover:bg-surface-subtle py-1.5 text-[11px] text-ink"
                >
                  1 รูป 6×4 นอน
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-line text-xs">
              <span className="text-ink-muted">
                ช่องรูปที่วาดไว้: <strong className="text-ink">{photoSlots.length}</strong> ช่อง
              </span>
              <div className="flex items-center gap-2">
                {photoSlots.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPhotoSlots((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
                  >
                    <IconTrash className="w-3 h-3" />
                    ลบช่องท้าย
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPhotoSlots([])}
                  className="text-rose-600 hover:underline"
                >
                  ล้างช่อง
                </button>
              </div>
            </div>

            {errMsg && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600">
                {errMsg}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-line bg-surface-subtle/40 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-xs font-medium text-ink"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-btn-primary hover:bg-btn-primary-hover text-btn-primary-text px-5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {saving ? (
              "กำลังบันทึก..."
            ) : (
              <>
                <IconCheck className="w-3.5 h-3.5" />
                บันทึกและใช้งานกรอบนี้
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
