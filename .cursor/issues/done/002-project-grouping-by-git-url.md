# 002 — Projects จัดกลุ่มการสแกนตาม Git URL

**ขนาด:** M (ถ้าเลือกทางเลือก B แบบ UI-only ลดเหลือ S)
**สถานะ:** เปิด — **ตัดสินใจแล้ว: แนวทาง A** (ผู้ใช้ยืนยันและอนุมัติการเปลี่ยน schema แล้ว) รอเปิดแชทใหม่เพื่อ implement

## ปัญหา
ตอนนี้หน้า Scan History เป็นรายการ scan แบบ flat ทุกโปรเจกต์รวมกันหมด ทำให้ประวัติของ repo แต่ละตัวปนกัน และผู้ใช้อยากกำหนดว่า "โปรเจกต์นี้ใช้ template ไหน / credential ไหน" ไว้ล่วงหน้า แทนการเลือกใหม่ทุกครั้ง

## เป้าหมาย
- สร้าง **Project** จาก Git URL (เช่น `https://github.com/Tichakon/mimi.git`) ได้จากหน้า UI
- ทุก scan ผูกกับ Project และเห็นประวัติแยกตาม Project
- Project เก็บค่าเริ่มต้น: branch, Template, Credential (ใช้เป็นค่า prefill ตอนกด "สแกน")

## แนวทาง
**ทางเลือก A — Projects จริงในฐานข้อมูล (ต้องขออนุมัติ schema)**
- ตาราง `projects` (id, name, repoUrl unique ต่อ user, defaultBranch, defaultTemplateId, defaultCredentialId, createdAt, updatedAt)
- `scans.project_id` (FK, onDelete set null) + migration ผ่าน `drizzle-kit push`
- หน้า `/projects` (รายการ + ฟอร์มเพิ่ม/แก้ไข), `/projects/[id]` (ประวัติ scan + ปุ่ม Scan ใหม่)
- backfill: จัดกลุ่ม scan เดิมตาม `repo_url` อัตโนมัติ

**ทางเลือก B — จัดกลุ่มจาก `scans.repo_url` ฝั่ง UI (ไม่แก้ schema)**
- หน้า `/projects` รวม scan ตาม repoUrl ที่มีอยู่แล้ว แสดงสถิติและ scan ล่าสุด
- ยังไม่มีค่าเริ่มต้น template/credential ประจำโปรเจกต์ (ต่อยอดภายหลังได้ด้วยทางเลือก A)

## ขอบเขต (Out of scope)
- การแชร์ Project ระหว่าง user / สิทธิ์ระดับ Project
- การ sync Project กับ GitLab/GitHub API

## เกณฑ์ยอมรับ (Acceptance)
- [ ] สร้าง/แก้ไข/ลบ Project ได้จาก UI (ทางเลือก A)
- [ ] scan ใหม่ที่เริ่มจากหน้า Project ใช้ค่า default ของ Project ได้
- [ ] หน้า Project แสดงเฉพาะ scan ของ repo นั้น
- [ ] ทดสอบ 375px และ desktop ใน browser จริง
- [ ] `npm test` และ `npm run typecheck` ผ่าน
- [ ] อัปเดต `apps/web/content/USER_GUIDE.md` ในงานเดียวกัน

## การตัดสินใจ
- **เลือกแนวทาง A** และอนุมัติการเปลี่ยน schema (`projects` + `scans.project_id`) แล้ว
- Project เก็บค่า default ของ branch, template และ credential (ไม่ใช่แค่จัดกลุ่ม)
- URL ต้อง normalize ก่อนบันทึก (เช่น `mimi.git` กับ `mimi` ถือเป็นโปรเจกต์เดียวกัน) และ unique ต่อ user
- เมื่อ Credential ถูกลบ ให้ตั้ง `set null` และแจ้งให้เลือกใหม่ในหน้า Project ไม่ให้โปรเจกต์พัง
- Template ยัง override YAML รายครั้งได้ตามเดิม

## ขั้นตอนถัดไป
เปิดแชทใหม่ แล้วสั่งด้วย `@.cursor/issues/002-project-grouping-by-git-url.md` เพื่อให้ brainstorm/สเปก/implement ตามกติกา (TDD สำหรับ logic ฝั่ง API/DB, ตรวจ 375px และ desktop ใน browser, อัปเดต USER_GUIDE)
