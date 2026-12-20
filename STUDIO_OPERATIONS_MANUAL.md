# 189 Wedding Studio — คู่มือปฏิบัติการฉบับสมบูรณ์ (Operations Manual)

คู่มือฉบับพกพาสำหรับทีมงานและช่างภาพหน้างาน ครอบคลุมตั้งแต่เตรียมอุปกรณ์ก่อนวันงานจนถึงส่งมอบอัลบั้มให้คู่บ่าวสาว

> **หมายเหตุ:** ดูคู่มือฉบับพร้อมภาพประกอบฝังในหน้าเดียวได้ที่ artifact `studio_operations_manual.md`

---

## 1. Flow การทำงาน (End-to-End Studio Flow)
1. **กล้อง / มือถือ / FTP (:2121)** → ส่งภาพเข้า `runtime/watch_in/`
2. **Local Engine (`:3001`)** → Single-Decode `512px` สร้าง Thumbnail + Smart Pic Guard (เบลอ/มืด/จ้า/ซ้ำ, \$0 ค่า AI)
3. **Operator / Cowork** → จัดกรอบ 300 DPI + Photo Lab Preset + Hold-to-Compare + พรีวิวก่อนพิมพ์
4. **เครื่องพิมพ์ Dye-Sub USB** → พิมพ์ไฟล์ PDF 300 DPI (สะอาด ไม่มีลายน้ำ)
5. **Cloudflare R2 (`$0 Egress`)** → ซิงก์ `strips/<uuid>.jpg`, `meta/<uuid>.json`, และ `albums/latest.json`
6. **Guest Web (`https://189weddingstudio.pages.dev`)** → แขกสแกน QR, กรอกรหัสภาพ, ดูอัลบั้ม `/album` ได้ตลอดแม้ปิดคอมแล้ว
7. **LAN Sharing Station / `/album`** → `http://<LAN-IP>:5173/gallery?kiosk=1` และ `http://<LAN-IP>:3001/album`

## 2. การติดตั้งอุปกรณ์ & เปิดระบบหน้างาน
1. ต่อสาย **USB เครื่องพิมพ์ Dye-Sub** ตรงเข้าโน้ตบุ๊ก (ตั้งไดรเวอร์เป็น **4×6 Borderless**)
2. เชื่อมกล้องผ่าน **USB Tether** (ตั้ง Auto-Export เข้า `runtime\watch_in`), หรือ **Built-in Camera FTP (`:2121`)**, หรือปุ่ม **ถ่ายรูป/เพิ่มรูป** บนมือถือ
3. ปิด Sleep Mode บนโน้ตบุ๊ก + เชื่อม Router Wi-Fi ส่วนตัว (สำหรับ LAN) และ Hotspot 4G/5G (สำหรับ R2 Cloud)
4. ดับเบิ้ลคลิก **`PREFLIGHT_CHECK.bat`** → จากนั้นเปิด **`START_STUDIO.bat`**
5. เข้าเมนูซ้าย **`Sync & FTP`** → เลือกเครื่องพิมพ์จริง → กด **`พิมพ์ทดสอบ 1 แผ่น`**

## 3. ฟีเจอร์แยกตามบทบาท
- **`Operator` (โต๊ะหลัก — สิทธิ์เต็ม):**
  - `สร้างงานใหม่ (Wizard)`: สร้างงาน + กรอบ + โซน + ปก + ข้อความกรอบใน 30 วิ
  - `Studio`: คลังรูป 3 คอลัมน์ + Hero Output ขวา + Pic Guard + Zone Filter + Photo Lab (4 Preset + กดค้างเทียบก่อน-หลัง) + Pre-Print Preview + QR Modal
  - `Frames & LUT`: Visual Frame Builder (Canva PNG `1200×1800` / `1800×1200`) + `.cube` LUT
  - `Sync & FTP`: ตัวนับกระดาษ, Calibration Test, Built-in FTP Hub, Cowork Auto-Print
  - `Event & Album`: สถิติ QR/ดาวน์โหลด, `.zip`, Cover Banner, โลโก้ `.png`, PDPA, วันหมดอายุ
  - `Settings`: Cloud R2 Sync, Backup, ล้างไฟล์กำพร้า, และ **ระบบ Login แยกสิทธิ์ (`scrypt`)**
- **`Cowork` (ผู้ช่วยมือถือ `/cowork`):** เลือก/ถ่ายรูปและส่งเข้าคิวรออนุมัติพิมพ์เท่านั้น (บล็อก Settings/FTP/Delete/Approve ฝั่ง Server)
- **`Sharing / Kiosk` (iPad `/gallery?kiosk=1`):** Masonry Gallery + โหมดตั้งโชว์ + ล็อกด้วย `Kiosk PIN`

## 4. สำหรับแขกและผู้ว่าจ้าง
- สแกน QR Code จากใบสติ๊กเกอร์ หรือเปิด **`https://189weddingstudio.pages.dev`** กรอกรหัสภาพใต้รูป
- อัลบั้มรวมทั้งงานบนคลาวด์: **`https://189weddingstudio.pages.dev/album`** (กรองตามโซนได้ตลอดหลังจบงาน)
- อัลบั้มในงาน + โหลด `.zip` + รูปเดี่ยว: **`http://<LAN-IP>:3001/album`**

## 5. ข้อความส่งมอบงานทาง LINE
> ขอบคุณที่ไว้วางใจให้ **189 Wedding Studio** เก็บความทรงจำในวันสำคัญของคุณครับ ✨  
> ชมและดาวน์โหลดภาพแยกตามโซนได้ทาง: `https://189weddingstudio.pages.dev/album`  
> *(สแกน QR หรือกรอกรหัสใต้สติ๊กเกอร์เพื่อโหลดรายใบได้ตลอดครับ)*
