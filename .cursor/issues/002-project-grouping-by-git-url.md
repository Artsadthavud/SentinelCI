# 002 — Projects จัดกลุ่มการสแกนตาม Git URL

**ขนาด:** M (ถ้าเลือกทางเลือก B แบบ UI-only ลดเหลือ S)
**สถานะ:** เปิด (รอผู้ใช้เลือกแนวทาง)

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

## คำถามที่ยังต้องตอบ
1. เลือกทางเลือก A หรือ B (A ต้องได้รับอนุมัติก่อนเพราะแก้ schema)
2. Project ต้องมีค่า default template/credential หรือแค่จัดกลุ่มประวัติก็พอ
