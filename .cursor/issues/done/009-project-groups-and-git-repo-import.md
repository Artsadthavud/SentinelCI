# 009 — Project Groups และนำเข้า Repository จาก Git Provider ด้วย Personal Access Token

## ที่มา / เป้าหมาย
ผู้ใช้ต้องการ:
1. เพิ่ม **Group ระดับ Project** (`project_groups`) เพื่อจัดหมวดหมู่โปรเจกต์ให้เป็นระเบียบ (เช่น แยกตามทีม, องค์กร, หรือ Git Namespace)
2. ใช้ **Personal Access Token (`git_pat`)** ของผู้ใช้ไปดึงรายการ Repository จาก Git Provider (เช่น GitHub, GitLab / Self-Hosted GitLab) แล้วให้ผู้ใช้ **ติ๊กเลือก** ว่าจะนำเข้าโปรเจกต์ไหนเข้ามาใน SentinelCI และจัดลง Group ใด

---

## ขอบเขตงาน (Scope)

### 1. Database Schema (`packages/db/src/schema.ts`)
- เพิ่มตาราง `project_groups`:
  - `id` (uuid PK)
  - `name` (text, not null)
  - `description` (text, nullable)
  - `color` (text, nullable — สำหรับป้ายสี/badge ใน UI)
  - `createdBy` (uuid FK → `users.id`, onDelete cascade)
  - `createdAt`, `updatedAt`
  - Unique index บน `(createdBy, name)`
- เพิ่มคอลัมน์ `groupId` (uuid FK → `project_groups.id`, `onDelete: 'set null'`, nullable) ในตาราง `projects`
  - โปรเจกต์เดิมที่ยังไม่ได้จัดกลุ่มจะแสดงเป็น `Ungrouped` โดยอัตโนมัติ (ไม่กระทบข้อมูลเก่า)

### 2. Backend API (`apps/api`)
- **Project Groups CRUD:**
  - `GET /api/project-groups` — ดึงรายการ Group ของผู้ใช้ พร้อมจำนวนโปรเจกต์ในแต่ละ Group
  - `POST /api/project-groups` — สร้าง Group ใหม่
  - `PATCH /api/project-groups/:id` — แก้ไขชื่อ/คำอธิบาย/สี
  - `DELETE /api/project-groups/:id` — ลบ Group (โปรเจกต์ข้างในไม่ถูกลบ แค่หลุดเป็น `Ungrouped`)
  - อัปเดต `PATCH /api/projects/:id` ให้รองรับการเปลี่ยน `groupId` (ย้ายเข้า/ออก Group)
  - อัปเดต `GET /api/projects` ให้รองรับ query `?groupId=...` และส่งข้อมูล `group` ติดมากับโปรเจกต์
- **Git Provider Repo Discovery & Bulk Import:**
  - `POST /api/git-providers/repos` — รับ `provider` (`github` | `gitlab`), `baseUrl` (optional สำหรับ Self-Hosted), `credentialId` (อ้างอิง `git_pat` ใน Vault ของผู้ใช้), `search` / `page`
    - ถอดรหัส PAT ฝั่งเซิร์ฟเวอร์แล้วเรียก GitHub REST API (`/user/repos`) หรือ GitLab API (`/api/v4/projects?membership=true`)
    - คืนรายการ repo: `name`, `fullName`, `namespace`, `cloneUrl`, `defaultBranch`, `visibility`, `alreadyImported` (เช็กเทียบกับ `projects` ที่มีอยู่แล้ว)
    - ป้องกัน SSRF สำหรับ `baseUrl` (ตรวจ scheme + บล็อก link-local/metadata IP) และห้าม log token
  - `POST /api/projects/bulk-import` — รับรายการ repo ที่ผู้ใช้เลือก + `credentialId` + `defaultTemplateId` (optional) + โหมดจัดกลุ่ม:
    - ใส่ลง `groupId` ที่มีอยู่
    - สร้าง Group ใหม่ (`newGroupName`)
    - หรือ `autoGroupByNamespace` (สร้าง/จับคู่ Group ตาม Org/Namespace ของ Git อัตโนมัติ)
    - สร้าง `projects` แบบ idempotent (ข้าม repo ที่ซ้ำ) พร้อมผูก `defaultCredentialId` และ `defaultBranch` ให้ทันที

### 3. Frontend UI (`apps/web`)
- **หน้า `/projects`:**
  - เพิ่มตัวกรอง/แถบแสดง **Project Groups** (ทั้งหมด / ชื่อแต่ละ Group / Ungrouped) พร้อมปุ่มจัดการ Group (สร้าง / แก้ไข / ลบ)
  - รองรับการย้ายโปรเจกต์เข้า/ออก Group จากหน้า `/projects` หรือ `/projects/[id]`
  - เพิ่มปุ่ม **"Import from Git"** เปิด Wizard Modal:
    1. เลือก Provider (`GitHub` / `GitLab / Self-Hosted`) + Base URL (ถ้ามี) + เลือก Credential (`git_pat`) จาก Vault (มีลิงก์ไปสร้างใน `/credentials` ถ้ายังไม่มี)
    2. ดึงรายการ Repo → ค้นหา / กรองตาม Namespace หรือ Visibility → ติ๊กเลือกหลายโปรเจกต์ (แสดงป้าย `Imported` สำหรับอันที่มีแล้ว)
    3. เลือก Group ปลายทาง (Group เดิม / สร้างใหม่ / Auto-group ตาม Namespace) + เลือก Default Template (optional) → กด Import
  - ออกแบบ **Responsive-first** (ใช้งานได้ทั้ง Desktop และ ~375px)
- **Mockup ก่อนเริ่มเขียน UI:** เสนอ Mockup 2–3 แบบสำหรับหน้า `/projects` + Import Wizard ใน session ที่เริ่มทำ

### 4. การทดสอบ & คู่มือ
- Unit tests สำหรับ Git Provider API response mapper, SSRF URL validator, และ bulk-import grouping logic
- อัปเดต `apps/web/content/USER_GUIDE.md` อธิบายวิธีสร้าง Project Group และวิธี Import Repo ด้วย PAT

---

## ข้อเสนอแนะเพิ่มเติม (Optional / เฟส 2)
- กรองหน้า **Security Dashboard** (`/`) ตาม Project Group เพื่อดูสรุปช่องโหว่รายทีม/รายลูกค้า
- ปุ่ม **"Scan All in Group"** สั่งสแกนทุกโปรเจกต์ใน Group พร้อมกัน
- รองรับ Git Provider เพิ่มเติมในอนาคต (เช่น Bitbucket, Gitea, Azure DevOps)

---

## ขนาดงาน & คาดการณ์เวลา
- **ขนาด:** **L**
- **คาดการณ์เวลา:** แบ่ง **2 sessions** + รอตรวจรับ
  - Session 1: Mockup UI + DB Schema (`project_groups`) + API CRUD & GitHub/GitLab Repo Discovery + Bulk Import + Unit Tests
  - Session 2: UI หน้า `/projects` + Import Wizard Modal + Browser Verify (Desktop & 375px) + อัปเดต `/guide`
- **สิ่งที่อาจทำให้ยืด:**
  - การแก้ Schema ต้องขออนุมัติและรัน `drizzle-kit push` ก่อน verify
  - การทดสอบกับ PAT ของ GitHub / GitLab จริง (รวมถึง Self-Hosted GitLab ที่มี subgroup/pagination)
  - รอผู้ใช้เลือก Mockup UI ก่อน implement
