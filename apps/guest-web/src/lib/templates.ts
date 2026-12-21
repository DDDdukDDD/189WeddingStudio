import illustrated from "./illustrated.json";

export interface SlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextAreaSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  align: "left" | "center";
  coverBg: string;
}

export interface StripSpec {
  photoSlots: SlotRect[];
  qrSlot: SlotRect;
  textArea: TextAreaSpec;
}

export interface CloudTemplate {
  id: string;
  name: string;
  description: string;
  layoutMode: "dual-strip" | "postcard";
  canvasWidth: number;
  canvasHeight: number;
  dpi: number;
  photosRequired: number;
  frameUrl: string;
  /** The photo itself in its own shape: no frame, words or code on it. */
  plain?: boolean;
  strips: StripSpec[];
}

export const CLOUD_TEMPLATES: CloudTemplate[] = [
  {
    id: "plain",
    name: "ไม่มีกรอบ",
    description: "รูปเต็มใบตามสัดส่วนจากกล้อง ไม่มีกรอบ ชื่อ หรือ QR บนรูป",
    layoutMode: "postcard",
    // The paper size when it is printed; the guest's file follows the photo.
    canvasWidth: 1800,
    canvasHeight: 1200,
    dpi: 300,
    photosRequired: 1,
    frameUrl: "",
    plain: true,
    strips: [],
  },
  {
    id: "postcard-signature",
    name: "รูปเดี่ยว 4×6",
    description: "โปสต์การ์ดเดี่ยว 4×6 (1 รูปใหญ่) เหมาะกับภาพครอบครัวและ VIP",
    layoutMode: "postcard",
    canvasWidth: 1200,
    canvasHeight: 1800,
    dpi: 300,
    photosRequired: 1,
    frameUrl: "/frames/postcard-signature/frame.png",
    strips: [
      {
        photoSlots: [{ x: 70, y: 70, width: 1060, height: 1310 }],
        qrSlot: { x: 960, y: 1495, width: 170, height: 170 },
        textArea: { x: 70, y: 1455, width: 840, height: 265, align: "left", coverBg: "#FAF7F2" },
      },
    ],
  },
  {
    id: "postcard-landscape",
    name: "แนวนอน 6×4",
    description: "โปสต์การ์ดแนวนอน 6×4 (1 รูปใหญ่) เหมาะกับรูปคู่และรูปกลุ่ม",
    layoutMode: "postcard",
    canvasWidth: 1800,
    canvasHeight: 1200,
    dpi: 300,
    photosRequired: 1,
    frameUrl: "/frames/postcard-landscape/frame.png",
    strips: [
      {
        photoSlots: [{ x: 64, y: 54, width: 1672, height: 900 }],
        qrSlot: { x: 1576, y: 984, width: 160, height: 160 },
        textArea: { x: 64, y: 976, width: 1460, height: 176, align: "left", coverBg: "#FAF7F2" },
      },
    ],
  },
  {
    id: "wedding-classic",
    name: "คลาสสิก 3 รูป 2×6",
    description: "สติ๊กเกอร์คู่ 2×6 (3 รูป) โทนงาช้าง-ทองคลาสสิก",
    layoutMode: "dual-strip",
    canvasWidth: 1200,
    canvasHeight: 1800,
    dpi: 300,
    photosRequired: 3,
    frameUrl: "/frames/wedding-classic/frame.png",
    strips: [
      {
        photoSlots: [
          { x: 45, y: 55, width: 510, height: 420 },
          { x: 45, y: 510, width: 510, height: 420 },
          { x: 45, y: 965, width: 510, height: 420 },
        ],
        qrSlot: { x: 425, y: 1560, width: 130, height: 130 },
        textArea: { x: 42, y: 1480, width: 370, height: 240, align: "left", coverBg: "#FCF9F4" },
      },
      {
        photoSlots: [
          { x: 645, y: 55, width: 510, height: 420 },
          { x: 645, y: 510, width: 510, height: 420 },
          { x: 645, y: 965, width: 510, height: 420 },
        ],
        qrSlot: { x: 1025, y: 1560, width: 130, height: 130 },
        textArea: { x: 642, y: 1480, width: 370, height: 240, align: "left", coverBg: "#FCF9F4" },
      },
    ],
  },
  {
    id: "minimal-editorial-4",
    name: "มินิมอล 4 รูป 2×6",
    description: "สติ๊กเกอร์คู่ 2×6 (4 รูป) สไตล์มินิมอลเกาหลี พื้นขาวเรียบ",
    layoutMode: "dual-strip",
    canvasWidth: 1200,
    canvasHeight: 1800,
    dpi: 300,
    photosRequired: 4,
    frameUrl: "/frames/minimal-editorial-4/frame.png",
    strips: [
      {
        photoSlots: [
          { x: 42, y: 46, width: 516, height: 322 },
          { x: 42, y: 392, width: 516, height: 322 },
          { x: 42, y: 738, width: 516, height: 322 },
          { x: 42, y: 1084, width: 516, height: 322 },
        ],
        qrSlot: { x: 428, y: 1555, width: 130, height: 130 },
        textArea: { x: 42, y: 1480, width: 368, height: 240, align: "left", coverBg: "#FFFFFF" },
      },
      {
        photoSlots: [
          { x: 642, y: 46, width: 516, height: 322 },
          { x: 642, y: 392, width: 516, height: 322 },
          { x: 642, y: 738, width: 516, height: 322 },
          { x: 642, y: 1084, width: 516, height: 322 },
        ],
        qrSlot: { x: 1028, y: 1555, width: 130, height: 130 },
        textArea: { x: 642, y: 1480, width: 368, height: 240, align: "left", coverBg: "#FFFFFF" },
      },
    ],
  },
  // Drawn by scripts/make-frames.mjs, which writes this list too.
  ...(illustrated as CloudTemplate[]),
];

export function getCloudTemplate(id: string): CloudTemplate {
  return CLOUD_TEMPLATES.find((t) => t.id === id) || CLOUD_TEMPLATES.find((t) => !t.plain)!;
}
