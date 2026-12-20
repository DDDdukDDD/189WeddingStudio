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
   - **`OWNER_PIN`** = รหัส PIN ของเจ้าของ (อย่างน้อย 4 ตัว แนะนำ 8 ตัวขึ้นไปและสุ่ม อย่าใช้เลขในชื่อร้านหรือเบอร์โทร) ใช้ได้ทุกเมนู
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
- ใส่ **`OWNER_PIN`** สร้างงานแรก (เลือกช่วงของงาน สี และจำนวนวันที่เก็บรูป)
- ส่ง **`STAFF_PIN`** + ลิงก์ `/studio` ให้พี่สาว/พี่ชาย อัปโหลดรูป (ระบบย่ออัตโนมัติเป็น **`2400px q88`** ~400 KB/ใบ) → เลือกรูป → **`สร้าง QR`** → แขกสแกน `/p/:uuid` และ `/album/:eventId` ได้ทันที!

### Phase 2 — Hybrid Cloud Print & FTP Bridge (เมื่อมีเครื่องพิมพ์ Dye-Sub / กล้อง FTP)
- บนโน้ตบุ๊กที่เสียบเครื่องพิมพ์หน้างาน เพิ่ม 3 บรรทัดในไฟล์ `.env`:
  ```env
  CLOUD_BRIDGE_URL=https://189weddingstudio.pages.dev
  CLOUD_BRIDGE_KEY=<ใส่ให้ตรงกับ BRIDGE_KEY บน Cloudflare>
  CLOUD_BRIDGE_EVENT_ID=<คัดลอก ID งาน เช่น evt-xxxx>
  ```
- เปิด **`START_STUDIO.bat`** ตามปกติ → หน้า **ส่งแล้ว** บน `/studio` จะขึ้นชื่อเครื่องพิมพ์และจำนวนกระดาษที่เหลือ
- พี่สาว/พี่ชายติ๊ก **พิมพ์ด้วย** ก่อนกดสร้าง QR จาก iPad ที่ไหนก็ได้ → โน้ตบุ๊กหน้างานจะดึงไฟล์ 300 DPI สั่งพิมพ์ออกเครื่อง Dye-Sub อัตโนมัติ และดันรูปจากกล้อง FTP `:2121` ขึ้นเว็บ `/studio` ให้ทันที!

### Phase 3: จัดการงาน (แท็บ **งาน** ใช้ได้เฉพาะ `OWNER_PIN`)
- ดูพื้นที่ที่ใช้จากโควตาฟรี 10 GB
- งานที่ครบกำหนดจะถูก **ลบรูปและอัลบั้มอัตโนมัติ กู้คืนไม่ได้** ต่อเวลาได้ที่ **แก้ไข** ก่อนถึงกำหนด
- Cloudflare Pages ไม่มีตัวตั้งเวลา การลบจึงเกิดเมื่อทีมงานเปิด `/studio` เมื่อโน้ตบุ๊กหน้างานออนไลน์ หรือเมื่อแขกเปิดรูปของงานนั้น

---

## ขั้นตอนที่ 5: ที่เก็บส่วนตัวสำหรับรูปต้นฉบับ (`R2_PRIVATE`)

bucket `backdrop-photos` เปิดสาธารณะเพื่อให้แขกโหลดการ์ดได้ ถ้ายังไม่ทำขั้นตอนนี้ รูปต้นฉบับจะอยู่ใน bucket เดียวกัน ชื่อไฟล์เดายาก แต่ใครได้ลิงก์ไปจะเปิดได้โดยไม่ต้องใช้รหัส

1. Cloudflare Dashboard → **R2** → **Create bucket** → ตั้งชื่อ `backdrop-private` และ **อย่าเปิด** Public Access หรือ r2.dev
2. เปิดใช้ 3 บรรทัดท้ายไฟล์ `apps/guest-web/wrangler.toml` ที่มี `R2_PRIVATE` (เอา `#` ออก) แล้ว deploy ต้องสร้าง bucket ก่อนเสมอ ไม่อย่างนั้น deploy จะไม่ผ่าน
3. เปิด `/studio` → **งาน** → **ความเป็นส่วนตัวของรูปต้นฉบับ** → **ย้ายไฟล์เก่าเข้าที่เก็บส่วนตัว** รอจนขึ้นว่าย้ายเสร็จ

ตรวจผล: `/api/health` ต้องขึ้น `"privateBucketBound": true`
