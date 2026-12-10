# Issue 003: ดาวน์โหลดไฟล์ Artifacts และแสดงผลพรีวิว `.html` ในหน้าผลสแกน

- **สถานะ:** เสร็จแล้ว (Done) — branch `feature/issue-003-artifacts-preview`
- **ขนาดงาน:** **M** (คาดว่าจะเสร็จภายใน 1–2 sessions + รอผู้ใช้ตรวจรับ UI และทดสอบเปิดไฟล์ `.html` จริง)
- **สิ่งที่อาจทำให้งานยืด:**
  - การตั้งค่าความปลอดภัยสำหรับพรีวิว `.html` (ป้องกัน XSS / การเข้าถึง session token ของ SentinelCI ผ่าน `sandbox` / `CSP` โดยที่รายงาน HTML จาก scanner อย่าง Trivy/Semgrep/Bandit ยังเรนเดอร์อ่านได้)
  - รอผู้ใช้เลือกแนวทาง mockup UI สำหรับส่วนรายการ Artifacts และหน้าต่างพรีวิว `.html`
  - การ rebuild Docker containers (`api`, `web`) และทดสอบจริงบน browser ทั้ง desktop และมือถือ (~375px)

---

## บริบทและปัญหา (Context)
1. ปัจจุบัน `NEW_TEMPLATE_STARTER` ในหน้า `/templates` (`apps/web/src/app/templates/page.tsx`) ยังไม่ได้ใส่บล็อก `artifacts: paths:` ทำให้ถ้าผู้ใช้สร้าง template จากค่าเริ่มต้น ระบบจะไม่ดึงไฟล์ `trivy-report.json` ออกมาจาก container
2. ฝั่ง Worker (`apps/worker/src/artifacts.ts`) ดึงไฟล์ artifacts ที่ประกาศไว้ใน `.gitlab-ci.yml` ออกมาเก็บใน `ARTIFACTS_DIR/<scanId>/` อยู่แล้ว แต่ฝั่ง API และ Web UI ยังไม่มีรายการไฟล์ artifacts ให้ผู้ใช้ **ดาวน์โหลด** (เช่น `.json`, `.sarif`, `.xml`, `.csv`, `.html`, `.txt`) หรือ **เปิดดูพรีวิว `.html`** ได้โดยตรงจากหน้า `/scans/[id]`

---

## ขอบเขตงาน (Scope)

### 1. Default Template Starter (`apps/web/src/app/templates/page.tsx`)
- เพิ่มบล็อก `artifacts: paths: [trivy-report.json]` ใน `NEW_TEMPLATE_STARTER` เพื่อให้ผู้ใช้ใหม่ได้ไฟล์รายงานและ Report Summary ทันทีตั้งแต่ครั้งแรก

### 2. Backend API (`apps/api/src/routes/scans.ts`)
- เพิ่ม endpoint แสดงรายการไฟล์ artifacts ของการสแกน:
  - `GET /api/scans/:id/artifacts` — คืนค่ารายการไฟล์ภายใต้ `ARTIFACTS_DIR/<scanId>/` (ยกเว้นโฟลเดอร์ `logs/` และไฟล์ภายในระบบเช่น manifest ของ DefectDojo) พร้อม metadata: `path` (relative path), `name`, `sizeBytes`, `contentType`, `previewable` (เช่น `.html`, `.htm`)
- เพิ่ม endpoint ดาวน์โหลด / พรีวิวไฟล์ artifact:
  - `GET /api/scans/:id/artifacts/file?path=<relativePath>&mode=download|preview`
  - **ความปลอดภัย (บังคับ):**
    - ตรวจสอบสิทธิ์ผู้ใช้ (`authenticate`)
    - ป้องกัน Path Traversal (`resolve` + เช็ก prefix ให้อยู่ภายใต้ `ARTIFACTS_DIR/<scanId>/` เท่านั้น + บล็อก symlink ที่ชี้ออกนอกโฟลเดอร์)
    - โหมด `download`: ส่ง `Content-Disposition: attachment; filename="..."` และ `X-Content-Type-Options: nosniff`
    - โหมด `preview` (สำหรับ `.html`/`.htm`): ส่ง header `Content-Security-Policy: sandbox` (หรือ sandbox policy ที่ปลอดภัย ไม่ให้เข้าถึง cookies/localStorage ของ origin หลัก) เพื่อป้องกัน XSS จากรายงาน HTML

### 3. Frontend UI (`apps/web/src/app/scans/[id]/page.tsx`)
- เพิ่มส่วน **Artifacts** ในหน้ารายละเอียดการสแกน (`/scans/[id]`):
  - แสดงรายการไฟล์ที่สแกนได้ (ชื่อไฟล์, ขนาดไฟล์, ประเภท)
  - ปุ่ม **ดาวน์โหลด** สำหรับทุกไฟล์ (รวมถึง `.json`, `.html` ฯลฯ)
  - ปุ่ม **ดูพรีวิว (Preview)** เพิ่มเติมสำหรับไฟล์ `.html` / `.htm` — เปิดแสดงผลใน Modal หรือ Panel ที่ใช้ `<iframe sandbox="..." srcDoc={...}>` (หรือ blob/endpoint ที่แยก sandbox ชัดเจน) พร้อมปุ่มดาวน์โหลดและปิด
- รองรับ **Responsive-first** ใช้งานได้ทั้ง Desktop และจอแคบ (~375px)

### 4. ทดสอบและเอกสาร
- Unit tests สำหรับ API route รายการ/ดาวน์โหลด/พรีวิว artifacts และเคส security (path traversal, ไฟล์นอกขอบเขต, header `CSP`/`nosniff`)
- อัปเดตคู่มือผู้ใช้ `apps/web/content/USER_GUIDE.md` (หน้า `/guide`) อธิบายการประกาศ `artifacts: paths:` ใน `.gitlab-ci.yml`, การดาวน์โหลดไฟล์ และการพรีวิวรายงาน `.html`

---

## เกณฑ์การตรวจรับ (Acceptance Criteria)
- [x] `NEW_TEMPLATE_STARTER` ในหน้า `/templates` มี `artifacts: paths: [trivy-report.json]`
- [x] `GET /api/scans/:id/artifacts` แสดงรายการไฟล์ artifacts ที่ Worker เก็บไว้ได้ถูกต้อง โดยไม่ปนไฟล์ log หรือไฟล์ภายในระบบ
- [x] ผู้ใช้สามารถกดดาวน์โหลดไฟล์ artifact (`.json`, `.html`, ฯลฯ) จากหน้า `/scans/[id]` ได้จริง
- [x] ไฟล์ `.html` สามารถกดพรีวิวเรนเดอร์บนหน้าเว็บได้ปลอดภัย (อยู่ใน sandbox ไม่รั่ว token/session ของแอป) และยังเลือกกดดาวน์โหลดได้ด้วย
- [x] ป้องกัน Path Traversal และไฟล์ที่ไม่มีอยู่จริง (คืน `400`/`404` อย่างเหมาะสม)
- [x] `npm test` และ `npm run typecheck` ผ่าน 0 errors, rebuild Docker และ verify บน browser จริงทั้ง desktop และ ~375px
- [x] อัปเดต `apps/web/content/USER_GUIDE.md` เรียบร้อย

---

## ผลการตรวจ (Verification)
- ทดสอบ unit: `apps/api` รวม 51 เทสต์ผ่าน รันทั้งบน Windows และใน container Linux (Windows สร้าง symlink ไม่ได้โดยไม่มีสิทธิ์ จึงต้องรันบน Linux เพื่อให้เทสต์ symlink ทำงานจริง)
- `npm test` และ `npm run typecheck` ผ่าน 0 errors ทุก workspace
- rebuild `api` และ `web` ด้วย `docker compose up -d --build api web` แล้ว
- ตรวจ HTTP จริง: 401 เมื่อไม่มี token, list ซ่อน `logs/` และ `dojo-manifest.json`, download มี `attachment` + `nosniff`, preview มี `Content-Security-Policy: sandbox`, path traversal และไฟล์ที่ไม่มีคืน 400/404
- ตรวจ browser จริงที่ desktop และ 375px: แท็บ Artifacts, ปุ่ม Preview เฉพาะ `.html`, modal พรีวิว (`iframe sandbox=""`, URL เป็น `blob:` ไม่มี token), ปิดด้วย Escape ได้
- ข้อสังเกตที่ไม่ได้แก้ (มีมาก่อนงานนี้): sidebar และ `h1` URL ของหน้า `/scans/[id]` ทำให้หน้าล้นแนวนอนที่ 375px ตารางของงานนี้อยู่ใน `overflow-x-auto` จึงไม่ใช่ต้นเหตุ
