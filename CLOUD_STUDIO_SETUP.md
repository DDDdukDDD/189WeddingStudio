# คู่มือเปิดใช้งาน Cloud Web Studio (`/studio`) — ครบทั้ง 3 Phases ($0 Free Tier)

หลังโค้ดทั้งหมดถูก push ขึ้น GitHub แล้ว **ทำตาม 4 ขั้นตอนด้านล่างครั้งเดียว (ประมาณ 5 นาที)** หน้า **`https://189weddingstudio.pages.dev/studio`** จะพร้อมใช้งานจริงโดยทีมงาน **ไม่ต้องลง Node.js, ไม่ต้องดาวน์โหลด `.bat`, และไม่ต้องส่งไฟล์ `.env` ให้ใครเลย**

---

## ขั้นตอนที่ 1: สร้าง Cloudflare D1 Database (ฟรี 5 GB / 5M reads ต่อวัน)
1. เข้า [Cloudflare Dashboard](https://dash.cloudflare.com) → เมนูซ้าย **Storage & Databases → D1 SQL Database**
2. กด **Create** → ตั้งชื่อ `wedding189-db` → กด **Create**
3. เปิดเข้า `wedding189-db` → แท็บ **Console**
4. คัดลอกคำสั่ง SQL ทั้งหมดจากไฟล์ [`apps/guest-web/schema.sql`](./apps/guest-web/schema.sql) ไปวางแล้วกด **Execute** (จะสร้างตาราง `studios`, `events`, `source_photos`, `strips`, `print_queue`, `bridge_state`, `sessions`, `auth_attempts` ครบทั้ง 3 Phases)

## ขั้นตอนที่ 2: ผูก D1 + R2 เข้ากับ Pages Project `189weddingstudio`
1. ไปที่ **Workers & Pages → `189weddingstudio` → Settings → Bindings**
2. เพิ่ม **2 Bindings** (Production และ Preview ถ้าต้องการ):
   - **D1 Database:** Variable name = `DB` → เลือก `wedding189-db`
   - **R2 Bucket:** Variable name = `R2` → เลือก `backdrop-photos`

## ขั้นตอนที่ 3: ตั้งค่า Secrets (PIN แยกสิทธิ์ + Bridge Key)
1. ไปที่ **Settings → Variables and Secrets** → กด **Add** (เลือกประเภท **Secret / Encrypt**):
   - **`OWNER_PIN`** = รหัส PIN ของเจ้าของ (ขั้นต่ำ 4 หลัก — เช่น `189019` ใช้ได้ทุกเมนู สร้างงาน ลบไฟล์หมดอายุ ดูพื้นที่ R2 และ Multi-Studio)
   - **`STAFF_PIN`** = รหัส PIN ของพี่สาว/พี่ชาย/ทีมงาน (ขั้นต่ำ 4 หลัก — อัปโหลดรูป จัดกรอบ สร้าง QR และส่งคิวพิมพ์ได้อย่างเดียว)
   - **`BRIDGE_KEY`** = คีย์ยาวสุ่มอย่างน้อย 16 ตัวอักษร *(สำหรับ Phase 2 Hybrid Bridge เท่านั้น เช่น สุ่มจาก Password Manager)*
2. ตรวจสอบ Environment Variable (Text ปกติ):
   - `VITE_R2_PUBLIC_URL` = `https://pub-5b66582610b342f0a922ab02ee7da8d7.r2.dev` *(ไม่ต้องมี `/` ปิดท้าย)*
   - `R2_PUBLIC_URL` = ค่าเดียวกับด้านบน *(เพื่อให้ Pages Functions สร้างลิงก์ `albums/*.json` และ `strips/*.jpg` ได้ตรง)*
3. ไปที่แท็บ **Deployments** → กด **Retry deployment** ของ deployment ล่าสุด 1 ครั้ง เพื่อให้ Binding & Secrets ใหม่เริ่มทำงาน

---

## ขั้นตอนที่ 4: เปิดใช้งานจริงครบทั้ง 3 รูปแบบ!

### Phase 1 — Cloud Web Studio (QR-Only ไม่ต้องติดตั้ง)
- เปิด **`https://189weddingstudio.pages.dev/studio`** บนมือถือ / iPad / คอม
- ใส่ **`OWNER_PIN`** สร้างงานแรก (เลือกโซน, โทนสี, อายุเก็บไฟล์ 7/30/90/365 วัน)
- ส่ง **`STAFF_PIN`** + ลิงก์ `/studio` ให้พี่สาว/พี่ชาย อัปโหลดรูป (ระบบย่ออัตโนมัติเป็น **`2400px q88`** ~400 KB/ใบ) → จัดกรอบ 300 DPI → **`สร้าง QR เท่านั้น`** → แขกสแกน `/p/:uuid` และ `/album/:eventId` ได้ทันที!

### Phase 2 — Hybrid Cloud Print & FTP Bridge (เมื่อมีเครื่องพิมพ์ Dye-Sub / กล้อง FTP)
- บนโน้ตบุ๊กที่เสียบเครื่องพิมพ์หน้างาน เพิ่ม 3 บรรทัดในไฟล์ `.env`:
  ```env
  CLOUD_BRIDGE_URL=https://189weddingstudio.pages.dev
  CLOUD_BRIDGE_KEY=<ใส่ให้ตรงกับ BRIDGE_KEY บน Cloudflare>
  CLOUD_BRIDGE_EVENT_ID=<คัดลอก ID งาน เช่น evt-xxxx>
  ```
- เปิด **`START_STUDIO.bat`** ตามปกติ → บนเว็บ `/studio` จะขึ้นไฟเขียว **`● Bridge Online`**
- พี่สาว/พี่ชายกด **ส่งพิมพ์หน้างาน (Hybrid)** จาก iPad ที่ไหนก็ได้ → โน้ตบุ๊กหน้างานจะดึงไฟล์ 300 DPI สั่งพิมพ์ออกเครื่อง Dye-Sub อัตโนมัติ และดันรูปจากกล้อง FTP `:2121` ขึ้นเว็บ `/studio` ให้ทันที!

### Phase 3 — Commercial / Multi-Studio Admin
- ในแท็บ **`จัดการงาน & ระบบ`** (เฉพาะ `OWNER_PIN`):
  - **R2 Quota Gauge:** ดูพื้นที่ใช้งานจริงเทียบโควต้าฟรี `10 GB`
  - **Retention Dry-Run & Cleanup:** ตรวจและลบงานที่หมดอายุตาม `retention_days` ออกจาก R2 เพื่อคุมค่าใช้จ่ายให้อยู่ที่ `$0/เดือน`
  - **Multi-Studio Foundation:** เพิ่มโปรไฟล์ทีม/สตูดิโอเพิ่มเติมพร้อม `domain_slug` และอายุเก็บไฟล์เริ่มต้น

---

> **ความปลอดภัย:** รูปต้นฉบับที่ยังไม่ได้แต่งจะถูกเก็บไว้ใน `private/events/<eventId>/...` และเข้าถึงได้เฉพาะผ่าน `/api/media/*` ที่ตรวจ Session Cookie (`HttpOnly; Secure; SameSite=Lax`) เท่านั้น — มีเพียงสติ๊กเกอร์ที่สร้าง QR เสร็จแล้ว (`strips/<uuid>.jpg`) ที่เปิดให้แขกโหลดผ่านลิงก์ UUID ที่เดาไม่ได้
