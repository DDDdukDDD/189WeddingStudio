# Backdrop Studio — ระบบถ่ายภาพ Backdrop พิมพ์สติ๊กเกอร์ & สแกน QR โหลดรูป

ระบบ **Local-First + Async Cloud Sync** สำหรับช่างภาพงานแต่งงานและอีเวนต์ รองรับการดึงภาพจากกล้องผ่าน Watch Folder, วางภาพลงกรอบ Strip 2×6 (บนแผ่น 4×6 @ 300 DPI), ฝัง QR Code อัตโนมัติ, สั่งพิมพ์ลงเครื่อง Dye-Sub และอัปโหลดขึ้น Cloudflare R2 แบบย้อนหลังได้แม้เน็ตโรงแรมหลุด

## โครงสร้างโปรเจกต์

- `apps/local-engine` — Node.js + TypeScript + `chokidar` + `sharp` + SQLite + Socket.io + Print Queue + R2 Uploader
- `apps/operator-ui` — React + Vite + Tailwind CSS มี 2 หน้าจอ:
  - `/` **Operator UI** สำหรับผู้ช่วยช่างภาพจิ้มเลือกรูป 3 ใบลงเฟรมและสั่งพิมพ์
  - `/gallery` **iPad Sharing Station** สำหรับแขกเดินมาดูรูปและสแกน QR
- `apps/guest-web` — หน้าเว็บสำหรับแขกสแกน QR โหลดรูป (Deploy ขึ้น Cloudflare Pages) รองรับ LINE In-App Browser และ Web Share API
- `templates/wedding-classic` — กรอบสติ๊กเกอร์ 300 DPI (`1200×1800 px`) พร้อมไฟล์ตั้งค่าพิกัด `template.json`
- `sample_photos/` — รูปตัวอย่าง 3 ใบสำหรับทดสอบระบบทันทีโดยไม่ต้องต่อกล้อง

## วิธีเริ่มต้นใช้งาน (ทดสอบในเครื่องภายใน 3 นาที)

### 1. ติดตั้ง Dependencies (ต้องใช้ Node.js v18 ขึ้นไป)
```bash
cp .env.example .env
npm install
```

### 2. เปิด Local Engine (Terminal 1)
```bash
npm run dev:engine
```

### 3. เปิดหน้าจอ Operator UI และ iPad Station (Terminal 2)
```bash
npm run dev:ui
```
- เปิดหน้าผู้ช่วยช่างภาพ: `http://localhost:5173`
- เปิดหน้า iPad Sharing Station (จาก iPad ในวง Wi-Fi เดียวกัน): `http://<LAN-IP-ของโน้ตบุ๊ก>:5173/gallery`
- iPad และมือถือทุกเครื่องต้องใส่รหัส ตั้งรหัสบนโน้ตบุ๊กก่อนที่ **ตั้งค่า → รหัสและสำรองข้อมูล**

### 4. ทดลองโยนรูปเข้า Watch Folder (Terminal 3)
```bash
npm run demo:drop
```
รูปตัวอย่าง 3 ใบจะถูกคัดลอกเข้า `runtime/watch_in/` และเด้งขึ้นหน้าจอ Operator UI ทันที ให้เลือก 3 รูปแล้วกด **สร้าง QR** ระบบจะสร้างไฟล์ 4×6 พร้อม QR เก็บไว้ที่ `runtime/print_out/`

## การใช้งานหน้างานจริง

### 1. เชื่อมต่อกล้อง (Canon / Sony / Nikon)
1. เปิดโปรแกรม Tether ของค่ายกล้อง (เช่น Sony Imaging Edge, Canon EOS Utility, หรือ Lightroom Tether)
2. ตั้งค่ากล้องให้บันทึก **RAW ลงการ์ด** และส่งเฉพาะ **JPG ขนาดกลาง (S/M)** ลงโฟลเดอร์ `runtime/watch_in/`

### 2. เชื่อมต่อเครื่องพิมพ์ Dye-Sublimation (เช่น DNP DS-RX1HS)
1. ตั้งค่า Printer Preset ใน OS เป็น **4×6 (2-inch cut)** เพื่อให้เครื่องตัดครึ่งเป็น Strip 2×6 จำนวน 2 ใบอัตโนมัติ
2. ใส่ชื่อเครื่องพิมพ์ในไฟล์ `.env` ที่ตัวแปร `PRINTER_NAME` (เช่น `PRINTER_NAME="DS-RX1"`)

### 3. เชื่อมต่อ Cloudflare R2 + Cloudflare Pages (สำหรับสแกน QR โหลดผ่านเน็ต)
1. สร้าง Bucket ใน Cloudflare R2 และเปิด Public Access (หรือผูก Custom Domain)
2. นำค่า `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` มาใส่ใน `.env`
3. Deploy โฟลเดอร์ `apps/guest-web` ขึ้น Cloudflare Pages โดยตั้งค่า Environment Variable `VITE_R2_PUBLIC_URL` เป็นโดเมนของ R2 แล้วนำ URL ของเว็บมาใส่ใน `PUBLIC_BASE_URL` ของ `.env`
4. *โหมดออฟไลน์:* หากไม่ใส่ `PUBLIC_BASE_URL` ระบบจะสร้าง QR ชี้มาที่ LAN IP ของโน้ตบุ๊กโดยอัตโนมัติ เพื่อให้แขกที่ต่อ Wi-Fi วงเดียวกันโหลดรูปได้ทันที
