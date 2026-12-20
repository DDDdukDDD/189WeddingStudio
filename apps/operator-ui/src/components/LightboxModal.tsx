import React, { useEffect, useState } from "react";
import type { RawPhotoRecord } from "@backdrop/shared";
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconEye,
  IconEyeOff,
  IconPlus,
  IconX,
} from "./Icons";

interface LightboxModalProps {
  photo: RawPhotoRecord;
  engineUrl: string;
  slotPosition: number | null;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggleSelect: () => void;
  onToggleHidden: () => void;
  onClose: () => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  photo,
  engineUrl,
  slotPosition,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onToggleSelect,
  onToggleHidden,
  onClose,
}) => {
  const isSelected = slotPosition !== null;
  const [useThumbFallback, setUseThumbFallback] = useState(false);

  useEffect(() => {
    setUseThumbFallback(false);
  }, [photo.id]);

  const imgSrc =
    useThumbFallback || !photo.rawUrl
      ? `${engineUrl}${photo.thumbUrl}`
      : `${engineUrl}${photo.rawUrl}`;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-8 animate-backdrop-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-3 text-white/90 mb-3 px-1"
      >
        <div className="min-w-0">
          <div className="text-sm font-medium truncate">{photo.filename}</div>
          <div className="text-xs text-white/60">
            {new Date(photo.capturedAt).toLocaleTimeString("th-TH", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
            {!useThumbFallback && photo.rawUrl ? " • ภาพเต็มความละเอียด" : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleHidden}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white border border-white/15 transition"
          >
            {photo.hidden ? (
              <>
                <IconEye className="w-3.5 h-3.5" />
                แสดงคืน
              </>
            ) : (
              <>
                <IconEyeOff className="w-3.5 h-3.5" />
                ซ่อนรูปเสีย
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleSelect}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              isSelected
                ? "bg-[#CFAF72] text-[#141311] hover:bg-[#DEC28B]"
                : "bg-white/15 hover:bg-white/25 text-white border border-white/20"
            }`}
          >
            {isSelected ? (
              <>
                <IconCheck className="w-3.5 h-3.5" />
                อยู่ในช่องที่ {slotPosition + 1}
              </>
            ) : (
              <>
                <IconPlus className="w-3.5 h-3.5" />
                เลือกรูปนี้ลงเฟรม
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
            aria-label="ปิดตัวอย่างภาพ"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex items-center justify-center max-h-[78vh] w-full max-w-5xl animate-modal-in"
      >
        {hasPrev && (
          <button
            type="button"
            onClick={onPrev}
            className="absolute left-2 sm:-left-14 z-10 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white border border-white/15 flex items-center justify-center transition"
            aria-label="รูปก่อนหน้า"
          >
            <IconChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={imgSrc}
          alt={photo.filename}
          onError={() => setUseThumbFallback(true)}
          className="max-h-[76vh] max-w-full rounded-2xl shadow-modal object-contain bg-[#141311]"
        />

        {hasNext && (
          <button
            type="button"
            onClick={onNext}
            className="absolute right-2 sm:-right-14 z-10 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white border border-white/15 flex items-center justify-center transition"
            aria-label="รูปถัดไป"
          >
            <IconChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="mt-3 text-[11px] text-white/50">
        ใช้ลูกศร ← → เพื่อเลื่อนดูภาพ • กด Esc เพื่อปิด
      </div>
    </div>
  );
};
