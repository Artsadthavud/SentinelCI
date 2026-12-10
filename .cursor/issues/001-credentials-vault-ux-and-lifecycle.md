# 001 — ปรับปรุง Credentials Vault UX, Validation, Rotate และ Lifecycle

- **ขนาดงาน:** M
- **คาดการณ์เวลา:** 1–2 sessions (รวมเลือก mockup, แก้ DB/API/Worker/UI, รัน test/typecheck, rebuild Docker และ browser verify)
- **สิ่งที่ทำให้ยืด:**
  - รอผู้ใช้เลือก mockup UI ของฟอร์ม Credentials Vault (Modal/Drawer + รายการ Credential)
  - การปรับ DB schema (`packages/db/src/schema.ts`) และตรวจ backward compatibility กับ payload รูปแบบเดิมใน `apps/worker` และ `apps/api/src/services/git-sync.ts`
  - การทดสอบ Test Connection กับ Git repo / DefectDojo จริงในสภาพแวดล้อม Docker

---

## ปัญหาปัจจุบัน
1. ฟอร์มเพิ่ม Credential ใน `apps/web/src/app/settings/page.tsx` ใช้ `<input type="password">` บรรทัดเดียวสำหรับทุกประเภท ทำให้แปะ `git_ssh` หลายบรรทัดแล้วขึ้นบรรทัดใหม่หายจนใช้งานไม่ได้
2. `scanner_secret` ต้องพิมพ์ token หรือ JSON payload เองในช่อง password ที่มองไม่เห็นตัวอักษร พิมพ์ผิดง่าย
3. แก้ไขหรือหมุนเวียน (Rotate) Secret ไม่ได้ ต้องลบแล้วสร้างใหม่ ทำให้ความสัมพันธ์ใน `template_sources.credentialId` และ `system_policies.defectdojoConfig.credentialId` หลุด
4. ไม่มีการตรวจสอบรูปแบบข้อมูล (validation) / ทดสอบการเชื่อมต่อ และกด Delete แล้วลบทันทีโดยไม่แจ้งเตือนว่ามีที่ไหนใช้งานอยู่
5. ไม่มีข้อมูลช่วยจำ เช่น หมายเหตุ (Description) หรือวันหมดอายุ (Expires At)

---

## ขอบเขตงาน (Requirements)

### 1. ฟอร์มเปลี่ยนตามประเภท (Dynamic Form ตาม `type`)
- ทำเป็น Modal หรือการ์ดขยายที่รองรับ responsive (~375px + desktop) — **ต้องทำ mockup 2–3 แบบให้ผู้ใช้เลือกก่อน implement**
- **`git_pat`**: ช่อง `Username` (optional เช่น `oauth2` หรือชื่อผู้ใช้ Git) + ช่อง `Access Token` พร้อมปุ่ม Show/Hide
- **`git_ssh`**: ช่อง `<textarea>` หลายบรรทัด + ปุ่มอัปโหลดไฟล์ key (เช่น `id_ed25519`, `.pem`) + ช่อง `Passphrase` (optional) + ตรวจรูปแบบเบื้องต้น (`-----BEGIN ... PRIVATE KEY-----`)
- **`scanner_secret`**: เลือกได้ระหว่าง **Preset** (DefectDojo API Token, SonarQube Token) หรือ **ตาราง Key–Value** แทนการพิมพ์ JSON สด ๆ

### 2. รองรับ Rotate / Update Credential
- เพิ่ม API `PATCH /api/credentials/:id` สำหรับแก้ `name`, `description`, `expiresAt` และ/หรือหมุนเวียนค่า `payload` ใหม่ (เข้ารหัสด้วย `encryptSecret` เหมือนเดิม) โดยคง `id` เดิมไว้ไม่ให้ reference หลุด
- เพิ่มปุ่ม **แก้ไข / Rotate** ในรายการ Credentials Vault

### 3. ตรวจสอบก่อนบันทึก & แจ้งเตือนก่อนลบ (Validation, Test Connection & Usage Check)
- ตรวจสอบรูปแบบ payload ฝั่งทั้ง Frontend และ Backend (Zod) ตามแต่ละ `type`
- เพิ่ม API `POST /api/credentials/test` (หรือทดสอบจาก `id` ที่มีอยู่) สำหรับตรวจเบื้องต้น เช่น `git ls-remote` กับ Repo URL ตัวอย่างสำหรับ `git_pat`/`git_ssh` (โดยยังเคารพความปลอดภัย sandbox ไม่รั่ว secret ใน error/log)
- แสดงจำนวน/รายการจุดที่ใช้งานอยู่ (Usage: Template Sources, DefectDojo Config) และแสดง Dialog ยืนยันก่อนลบ

### 4. ข้อมูลช่วยจำ (Metadata & Expiration)
- เพิ่มคอลัมน์ในตาราง `credentials` (`packages/db/src/schema.ts`):
  - `description` (`text`, nullable)
  - `expiresAt` (`timestamp with timezone`, nullable)
  - `updatedAt` (`timestamp with timezone`, defaultNow)
- แสดง badge เตือนใน UI เมื่อ Credential ใกล้หมดอายุ หรือหมดอายุแล้ว

### 5. ความปลอดภัย & Backward Compatibility
- ห้ามส่งค่า secret plaintext กลับใน API response ทุกเส้นทาง และต้อง mask secret ใน log/error เสมอ
- `apps/worker/src/clone.ts`, `apps/worker/src/index.ts`, และ `apps/api/src/services/git-sync.ts` ต้องอ่านได้ทั้ง payload รูปแบบเดิม (plain string) และรูปแบบใหม่ (structured JSON เช่น `{ username, token }`, `{ privateKey, passphrase }`, `{ apiToken }`, key-value)
- อัปเดตคู่มือผู้ใช้ `apps/web/content/USER_GUIDE.md` ในงานเดียวกัน

---

## Acceptance Criteria
- [ ] สร้าง mockup UI 2–3 แบบ และได้รับเลือกจากผู้ใช้ก่อน implement
- [ ] เพิ่ม/แก้ไข/Rotate/ลบ Credential ได้ครบทั้ง 3 ประเภท (`git_pat`, `git_ssh`, `scanner_secret`)
- [ ] อัปโหลดไฟล์ SSH key และแปะ multi-line SSH key ได้โดยไม่เสีย newline
- [ ] แสดง Usage count และยืนยันก่อนลบ Credential
- [ ] รองรับ `description` และ `expiresAt` พร้อม badge เตือนวันหมดอายุ
- [ ] มี unit tests ครอบคลุม validation/parsing/backward compatibility และ `npm test` + `npm run typecheck` ผ่าน 0 errors
- [ ] อัปเดต `apps/web/content/USER_GUIDE.md` และ verify ผ่าน Docker + browser (desktop & ~375px)
