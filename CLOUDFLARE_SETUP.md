# คู่มือเชื่อมต่อ Cloudflare Stack (R2 + Pages + Tunnel)

สถาปัตยกรรมนี้ **ไม่เสียค่า Egress (\$0)** สำหรับการดาวน์โหลดรูปภาพ และรองรับ Bandwidth ไม่จำกัดบน Cloudflare Pages

## 1. สร้าง Cloudflare R2 Bucket (เก็บรูป \$0 Egress)
1. เข้า [Cloudflare Dashboard](https://dash.cloudflare.com) → **R2 Object Storage** → **Create bucket**
   - ตั้งชื่อ เช่น `backdrop-photos`
2. เปิดเข้า Bucket → แท็บ **Settings**:
   - เปิด **Public Access** (ใช้ `*.r2.dev` หรือผูก Custom Domain เช่น `cdn.yourdomain.com`)
   - จด **Public URL** นี้ไว้ (เช่น `https://cdn.yourdomain.com`)
   - เพิ่ม **CORS Policy** (เพื่อให้ปุ่ม `บันทึกรูปลงมือถือ` บนหน้าเว็บดึง Blob มาใช้ Web Share API ได้):
     ```json
     [
       {
         "AllowedOrigins": ["*"],
         "AllowedMethods": ["GET", "HEAD"],
         "AllowedHeaders": ["*"]
       }
     ]
     ```
3. ไปที่ **R2 Overview → Manage R2 API Tokens → Create API token**:
   - เลือก Permission: **Object Read & Write** เฉพาะ bucket `backdrop-photos`
   - จดค่า:
     - **S3 Endpoint** (`https://<account-id>.r2.cloudflarestorage.com`)
     - **Access Key ID**
     - **Secret Access Key**
4. นำมาใส่ไฟล์ `.env` บนโน้ตบุ๊กหน้างาน:
   ```env
   R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   R2_ACCESS_KEY_ID=<your-access-key>
   R2_SECRET_ACCESS_KEY=<your-secret-key>
   R2_BUCKET=backdrop-photos
   R2_PUBLIC_URL=https://cdn.yourdomain.com
   ```

## 2. Deploy `apps/guest-web` ขึ้น Cloudflare Pages
1. เข้า Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**
2. เลือก repo **`DDDdukDDD/189WeddingStudio`** (branch `main`)
3. ตั้งค่า Build:
   - **Root directory:** `apps/guest-web`
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. เพิ่ม **Environment Variable** (Production & Preview):
   - `VITE_R2_PUBLIC_URL` = `https://cdn.yourdomain.com` *(ไม่ต้องมี `/` ปิดท้าย)*
5. กด **Save and Deploy** — ระบบจะใช้ไฟล์ `apps/guest-web/public/_redirects` (`/* /index.html 200`) เพื่อให้ลิงก์ `/p/<uuid>` เปิดได้ทันทีไม่ขึ้น 404
6. นำโดเมนที่ได้ (เช่น `https://189wedding.pages.dev` หรือ `https://photo.yourdomain.com`) มาใส่ไฟล์ `.env` บนโน้ตบุ๊ก:
   ```env
   PUBLIC_BASE_URL=https://189wedding.pages.dev
   ```
7. รีสตาร์ต `START_STUDIO.bat` — QR Code ใหม่ทุกใบจะชี้ผ่าน Cloudflare Pages + R2 โดยอัตโนมัติ (และยังทำงาน Local-First สำรองข้อมูลในโน้ตบุ๊กเหมือนเดิม!)

## 3. (ทางเลือก) เปิด `operator-ui` จากนอกวง Wi-Fi ด้วย Cloudflare Tunnel
สำหรับกรณีต้องการควบคุมหรือดู `/cowork` ผ่าน 4G/5G นอกวง Wi-Fi:
1. ติดตั้ง `cloudflared` บนโน้ตบุ๊กหน้างาน:
   ```powershell
   winget install --id Cloudflare.cloudflared
   ```
2. เปิด Quick Tunnel ชี้มาที่ Local Engine:
   ```powershell
   cloudflared tunnel --url http://localhost:3001
   ```
3. จะได้ URL แบบ `https://xxxx.trycloudflare.com` (หรือผูกโดเมนถาวรใน Zero Trust) นำไปตั้งค่า `VITE_ENGINE_URL` ตอน Deploy `apps/operator-ui` บน Cloudflare Pages ได้เลย:
   - Root directory: *(เว้นว่าง / root)*
   - Build command: `npm --workspace=packages/shared run build && npm --workspace=apps/operator-ui run build`
   - Output directory: `apps/operator-ui/dist`
   - Environment variable: `VITE_ENGINE_URL=https://xxxx.trycloudflare.com`

> **หมายเหตุสำคัญ:** `apps/local-engine` ยังต้องรันบนโน้ตบุ๊กหน้างาน (`START_STUDIO.bat`) เสมอ เพราะเชื่อมต่อ Watch Folder, SQLite, Camera FTP (`2121`), และเครื่องพิมพ์ Dye-Sub โดยตรง
