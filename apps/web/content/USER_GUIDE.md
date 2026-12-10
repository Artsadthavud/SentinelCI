# คู่มือการใช้งาน SentinelCI

คู่มือนี้แนะนำขั้นตอนการใช้งานระบบสแกน Source Code ตาม Pipeline `.gitlab-ci.yml` ตั้งแต่การเข้าสู่ระบบ การจัดการ Template การสั่งสแกน ไปจนถึงการอ่านผลและส่งต่อรายงาน

---

## 1. เริ่มต้นใช้งานและเข้าสู่ระบบ (`/settings`)

1. เปิดเมนู **Settings** ด้านซ้าย
2. **สมัครสมาชิก / เข้าสู่ระบบ** ด้วย Email และ Password ของคุณ
   - ผู้ใช้คนแรกของระบบจะได้รับสิทธิ์ **Admin** อัตโนมัติ (สามารถจัดการ Policy, Allowlist และเชื่อมต่อ DefectDojo ได้)
   - ผู้ใช้คนถัดไปจะเป็น **Member** (สามารถเพิ่ม Credential ของทีม, จัดการ Template และสั่งสแกนได้)

---

## 2. การเก็บ Token สำหรับ Private Repo และ Scanner (`/settings` → Credentials Vault)

หากต้องการสแกน **Private Repository** หรือใช้ Token ของเครื่องมือสแกน (เช่น `SONAR_TOKEN`, DefectDojo API Token):
1. ไปที่เมนู **Settings** → ส่วน **Credentials Vault** แล้วกดปุ่ม **+ Add Credential**
2. เลือกประเภท Credential โดยฟอร์มจะปรับช่องกรอกให้ตรงกับแต่ละประเภทโดยอัตโนมัติ:
   - **Git PAT (`git_pat`):** ระบุ `Username` (ไม่บังคับ ค่าเริ่มต้น `oauth2`) และ `Personal Access Token` (มีปุ่มแสดง/ซ่อน)
   - **Git SSH (`git_ssh`):** วาง SSH Private Key แบบหลายบรรทัด หรือกด **อัปโหลดไฟล์ Key** (`.pem`, `id_ed25519` ฯลฯ) พร้อมระบุ `Passphrase` หากมี ระบบจะตรวจรูปแบบ PEM ให้อัตโนมัติ
   - **Scanner Secret (`scanner_secret`):** เลือกกรอกแบบ **Preset** (DefectDojo API Token, SonarQube Token) หรือ **ตาราง Key–Value** เพื่อฉีดเป็น Environment Variables เข้า Job Container
3. สามารถเพิ่ม **หมายเหตุ (Description)** และ **วันหมดอายุ (Expires At)** เพื่อให้ระบบแสดงแถบเตือนเมื่อใกล้หมดอายุหรือหมดอายุแล้ว
4. กด **ทดสอบ (Test)** พร้อมระบุ Repository URL หรือ API URL (ไม่บังคับ) เพื่อตรวจสอบรูปแบบหรือการเชื่อมต่อก่อนบันทึก
5. **การแก้ไข / หมุนเวียน (Rotate) Secret:** กดปุ่ม **แก้ไข / Rotate** บนการ์ดเพื่อแก้ชื่อ/หมายเหตุ/วันหมดอายุ หรือติ๊ก **หมุนเวียนค่า Secret ใหม่** โดยไม่ทำให้การผูกใช้งานใน Template Source และ DefectDojo หลุด
6. **การลบ:** ระบบจะแสดงจำนวนและรายชื่อจุดที่กำลังใช้งาน Credential นั้นอยู่ และให้ยืนยันก่อนลบเสมอ

---

## 3. การจัดการ Template `.gitlab-ci.yml` (`/templates`)

### 3.1 ดึง Template จาก Git Repository (แนะนำสำหรับ Repo ที่แยก Folder ไว้แล้ว)
1. ไปที่เมนู **Templates**
2. ในส่วน **Git Template Source** กรอกชื่อ Source, Git URL ของ Template Repo, Branch และเลือก Credential (ถ้าเป็น Private Repo)
3. กดปุ่ม **Sync Now**
4. ระบบจะดึงไฟล์ `*.yml` / `*.yaml` ทั้งหมดและจัดหมวดหมู่ตามโครงสร้าง Folder ให้ทางด้านซ้ายอัตโนมัติ

### 3.2 ดู แก้ไข และตรวจสอบความถูกต้องของ YAML
- คลิกเลือกไฟล์ Template เพื่อเปิดดูหรือแก้ไขใน **Monaco Editor**
- ระบบจะตรวจสอบ Syntax และ Security Policy ให้ทันที:
  - **รองรับ:** `stages`, `variables`, `default`, `image`, `before_script`, `script`, `after_script`, `artifacts.paths`, `allow_failure`, `needs`, `timeout`, `include: local`, `extends` และ YAML Anchors
  - หากใช้ Docker Image ที่ไม่อยู่ใน Allowlist หรือคำสั่งที่ระบบไม่อนุญาต (เช่น `docker:dind`) ระบบจะขึ้นแจ้งเตือนให้ทราบทันที

---

## 4. การจัดการโปรเจกต์ตาม Git Repository (`/projects`)

ฟีเจอร์ **Projects** ช่วยจัดกลุ่มประวัติการสแกนตาม Git Repository URL และเก็บค่าเริ่มต้นประจำโปรเจกต์ไว้ล่วงหน้า:
1. ไปที่เมนู **Projects** ด้านซ้าย (หากมีประวัติการสแกนเดิมอยู่แล้ว ระบบจะจัดกลุ่มให้เป็นโปรเจกต์ตาม Git URL โดยอัตโนมัติ)
2. กดปุ่ม **+ สร้างโปรเจกต์** เพื่อเพิ่ม Repository ใหม่ พร้อมกำหนดค่าเริ่มต้น:
   - **Git Repository URL:** ระบบจะ normalize URL อัตโนมัติ (เช่นตัด `.git` ท้าย URL) เพื่อป้องกันโปรเจกต์ซ้ำ
   - **Default Branch, Default Template และ Default Credential:** ใช้เป็นค่าเริ่มต้นเมื่อกดสแกนจากโปรเจกต์นี้ (ช่อง Default Branch ดึงรายการ Branch จาก Repo มาให้เลือกเช่นเดียวกับหน้า New Scan) (หาก Credential ที่ผูกไว้ถูกลบ ระบบจะตั้งค่าเป็นว่างให้เลือกใหม่ได้โดยไม่ทำให้โปรเจกต์พัง)
   - **การสร้างโปรเจกต์อัตโนมัติ:** ไม่ต้องสร้างโปรเจกต์ก่อนก็ได้ ที่หน้า **New Scan** หากวาง URL ใหม่ระบบจะสร้างโปรเจกต์จาก URL นั้นให้ตอนกด **Start Scan** (ใช้ Branch และ Credential ของการสแกนนั้นเป็นค่าเริ่มต้น ไม่ผูก Template เพื่อไม่ให้ YAML Override ชั่วคราวกลายเป็นค่าเริ่มต้น) และถ้า URL ตรงกับโปรเจกต์ที่มีอยู่แล้ว ระบบจะผูกเข้ากับโปรเจกต์เดิมให้
3. บนการ์ดของแต่ละโปรเจกต์ สามารถกด **สแกนทันที** (ระบบจะกรอก Repo, Branch, Template และ Credential ให้อัตโนมัติที่หน้า New Scan โดยยังปรับแต่ง YAML Override รายครั้งได้ตามเดิม) หรือกด **ดูประวัติ** เพื่อเปิดหน้า `/projects/[id]` ดูเฉพาะประวัติการสแกนของโปรเจกต์นั้น
4. สามารถกด **แก้ไข** หรือ **ลบ** โปรเจกต์ได้ตลอดเวลา (การลบโปรเจกต์จะไม่ลบประวัติการสแกนเดิม)

---

## 5. วิธีสั่งสแกน Source Code (`/scans/new`)

1. กดปุ่ม **+ New Scan** หรือเลือกเมนู **New Scan**
2. กรอกข้อมูลเป้าหมาย:
   - **โปรเจกต์ (ไม่บังคับ):** เลือกโปรเจกต์ที่มีอยู่เพื่อกรอก Repo, Branch, Credential และ Template ตามค่าเริ่มต้นของโปรเจกต์ให้อัตโนมัติ (แก้ไขค่าเหล่านั้นต่อได้ก่อนกดสแกน)
   - **Git Repository URL:** วาง URL ของโปรเจกต์ที่ต้องการสแกน (รองรับ `https://` และ `ssh://` จาก GitHub, GitLab, Bitbucket หรือ Git ภายในองค์กร)
   - **Branch:** เมื่อกรอก Git Repository URL แล้ว ระบบจะดึงรายการ Branch ทั้งหมดจาก Repo มาให้เลือกในรายการแบบ Dropdown อัตโนมัติ (ถ้า Repo เป็น Private ให้เลือก Credential ก่อน) หากดึงรายการไม่ได้ ช่องจะกลายเป็นช่องพิมพ์ชื่อ Branch เอง (เช่น `main`, `develop`)
   - **Git Credential:** เลือก Credential ที่บันทึกไว้ (เว้นว่างได้สำหรับ Public Repo)
3. เลือก **Template `.gitlab-ci.yml`** ที่ต้องการใช้สแกน
   - *(ทางเลือก)* หากต้องการปรับแก้ Pipeline เฉพาะการสแกนครั้งนี้ สามารถแก้ไขในช่อง **YAML Override** ได้โดยไม่กระทบไฟล์ Template ต้นฉบับ
4. กด **Validate & Preview** เพื่อตรวจสอบความถูกต้องก่อนรัน จากนั้นกด **Start Scan**
5. **สแกนซ้ำ:** ที่หน้ารายละเอียดการสแกนที่จบแล้ว (completed / failed / cancelled) กดปุ่ม **สแกนอีกครั้ง** ระบบจะกรอก Repo, Branch, Credential และ Template จากการสแกนเดิมให้ ตรวจสอบแล้วกด **Start Scan** ได้เลย

---

## 6. การติดตามผลสแกนและดูรายงาน (`/scans/[id]`)

เมื่อกดเริ่มสแกน ระบบจะพาไปยังหน้า **Scan Detail** ซึ่งแบ่งออกเป็น 2 ส่วนหลัก:

### 5.1 Pipeline Stages & Live Logs
- แสดงสถานะของแต่ละ Stage และ Job แบบ Real-time (`QUEUED` → `CLONING` → `VALIDATING` → `RUNNING` → `PARSING` → `DONE`)
- ดู Console Log ของแต่ละ Job ได้ทันทีแบบ Real-time (ค่า Secret ทุกตัวจะถูกปิดบังเป็น `[MASKED]` อัตโนมัติ)
- เมื่อการสแกนจบแล้ว (หรือกรณี Job ล้มเหลว) สามารถคลิกเลือกชื่อ Job ในแถบด้านบนของแท็บ **Real-time Logs** เพื่อเปิดดู **Job Log ย้อนหลัง** ที่บันทึกไว้ได้ทันที
- หากต้องการหยุดงานระหว่างรัน สามารถกดปุ่ม **Cancel Scan** ได้ทันที

### 5.2 Report Summary (ดูผลสแกนแบบ Read-only)
- **การ์ดสรุปความรุนแรง:** แสดงจำนวนช่องโหว่แยกตาม `Critical`, `High`, `Medium`, `Low` และ `Info`
- **ตาราง Findings:** แสดงรายการช่องโหว่ที่พบ พร้อมชื่อเครื่องมือ, ระดับความรุนแรง, ไฟล์ และบรรทัดโค้ด สามารถกรองดูตามระดับความรุนแรงหรือค้นหาได้
- รองรับการสรุปผลอัตโนมัติจากไฟล์ **SARIF 2.1.0**, **Semgrep JSON**, **Trivy JSON** และ **Gitleaks JSON**

### 5.3 แท็บ Artifacts (ดาวน์โหลดไฟล์รายงานและพรีวิว `.html`)
- แท็บ **Artifacts (N)** แสดงรายการไฟล์ทั้งหมดที่ Job ประกาศไว้ใน `artifacts: paths:` ของ `.gitlab-ci.yml` และถูกเก็บไว้หลังสแกนจบ (แสดงชื่อไฟล์, path, ประเภท และขนาดไฟล์)
- ทุกไฟล์กดปุ่ม **Download** เพื่อดาวน์โหลดลงเครื่องได้ทันที เช่น `trivy-report.json`, `semgrep.sarif`, `.xml`, `.csv`, `.txt`
- ไฟล์ **`.html`** / **`.htm`** จะมีปุ่ม **Preview** เพิ่มเติม กดแล้วจะเปิดหน้าต่างพรีวิวขนาดใหญ่ขึ้นมาแสดงรายงาน HTML ได้ทันที
  - พรีวิวทำงานในกรอบ **Sandbox** จึง **ปิดการทำงานของ Script** และไม่สามารถเข้าถึง Session/Token ของ SentinelCI ได้ ถ้ารายงาน HTML ต้องใช้ JavaScript ในการแสดงผล (เช่น ตารางเรียงลำดับได้) อาจแสดงผลได้ไม่สมบูรณ์ ให้กด **Download** แล้วเปิดด้วยเบราว์เซอร์ในเครื่องแทน
  - กดปุ่ม **Esc** หรือปุ่ม **Close** หรือคลิกพื้นที่ว่างด้านนอกเพื่อปิดหน้าต่างพรีวิว
- รายการ Artifacts จะไม่แสดงไฟล์ Log ภายในของระบบ (`logs/`) และไฟล์ manifest ภายในที่ใช้ส่งข้อมูลไป DefectDojo
- หากไม่มีไฟล์ในแท็บนี้ ให้ตรวจว่า `.gitlab-ci.yml` มีบล็อก `artifacts: paths:` ชี้ไปยังไฟล์ผลลัพธ์จริง และ Job นั้นรันจนสำเร็จ (หรือเป็น `allow_failure` ที่ยังสร้างไฟล์ได้)
- หน้า **Template Editor** (`/templates`) จะมีบล็อก `artifacts: paths: [trivy-report.json]` ให้อัตโนมัติในเทมเพลตเริ่มต้น เพื่อให้ได้ไฟล์รายงานตั้งแต่ครั้งแรก

### 5.4 ส่งต่อไปจัดการต่อใน DefectDojo และ SonarQube
- หากระบบเชื่อมต่อ **DefectDojo** ไว้ ผลสแกนจะถูกส่งขึ้น DefectDojo อัตโนมัติ และจะมีปุ่ม **Open in DefectDojo** เพื่อเข้าไปทำ Triage, Dedupe หรือ Assign งานให้ทีม Dev ต่อได้ทันที
- หากส่งขึ้น DefectDojo ไม่สำเร็จชั่วคราว สามารถกดปุ่ม **Retry DefectDojo Sync** ได้โดยไม่ต้องสแกนใหม่
- หาก Pipeline มี Job ของ **SonarQube** จะมีลิงก์ **Open in SonarQube** ให้กดเปิดดูผลบน SonarQube Server ได้จากหน้าเดียวกัน

---

## 7. การดูประวัติการสแกนทั้งหมด (`/`)

- หน้า **Dashboard** แสดงภาพรวมจำนวนการสแกนทั้งหมด และรายการสแกนล่าสุดพร้อมสถานะและสรุปจำนวนช่องโหว่
- คลิกที่รายการใดก็ได้เพื่อย้อนดู Log และ Report Summary ของการสแกนครั้งนั้น

---

## 8. ปัญหาที่พบบ่อยและวิธีแก้ไข

| สถานะ / อาการ | สาเหตุที่เป็นไปได้ | วิธีแก้ไข |
|---|---|---|
| **REJECTED (Policy Violation)** | Docker Image ใน Template ไม่อยู่ใน Image Allowlist หรือใช้ `docker:dind` | เปลี่ยนไปใช้ Image ที่อนุมัติแล้ว หรือแจ้ง Admin เพิ่ม Image ในหน้า `/settings` |
| **Clone ล้มเหลว** | URL ผิด, Branch ไม่มีอยู่จริง หรือ Private Repo ไม่ได้เลือก Credential | ตรวจสอบ URL/Branch และเลือก Git Credential ให้ถูกต้อง |
| **Job ขึ้น TIMED_OUT** | งานสแกนใช้เวลานานเกินกำหนด Timeout | ลดขอบเขตการสแกน หรือแจ้ง Admin ปรับเพดาน Timeout ใน `/settings` |
| **ไม่พบ Findings ใน Report Summary** | Job ไม่ได้ประกาศ `artifacts.paths` หรือรูปแบบไฟล์ไม่ใช่ SARIF/JSON มาตรฐาน | ตรวจสอบ `artifacts.paths` ใน `.gitlab-ci.yml` ให้ชี้ไปที่ไฟล์ผลลัพธ์ (เช่น `semgrep.sarif`) |
