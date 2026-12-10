# คู่มือการใช้งาน Standalone GitLab CI Security Scanner

เอกสารนี้เป็นคู่มือการใช้งานและดูแลระบบ **GitLab CI Security Scanner** แบบครบจบใน Docker สำหรับทีม Security และ Developer

---

## 1. การติดตั้งและรันระบบด้วย Docker

### 1.1 เตรียมไฟล์ตั้งค่า (`.env`)
คัดลอกไฟล์ตัวอย่างแล้วแก้ไขค่าที่จำเป็น (โดยเฉพาะใน Production):
```bash
cp .env.example .env
```
ตัวแปรสำคัญใน `.env`:
- `WEB_PORT` — พอร์ตหน้าเว็บฝั่ง Host (ค่าเริ่มต้น `3010`)
- `VAULT_MASTER_KEY` — คีย์ 64 hex characters (32 bytes) สำหรับเข้ารหัส Credential Vault ด้วย AES-256-GCM
- `JWT_SECRET` — คีย์สำหรับเซ็น JWT token
- `DEFECTDOJO_URL` / `DEFECTDOJO_API_TOKEN` — URL และ Token ของ DefectDojo Server (สำหรับ Production ที่แยกเซิร์ฟเวอร์)
- `WORKER_CONCURRENCY` — จำนวน Scan ที่รันพร้อมกันสูงสุด (ค่าเริ่มต้น `2`)

### 1.2 สั่งรันระบบ
- **โหมดปกติ (Production / เชื่อม DefectDojo เครื่องอื่น):**
  ```bash
  docker compose up -d --build
  ```
- **โหมดทดสอบบนเครื่องเดียวพร้อม DefectDojo:**
  ```bash
  docker compose --profile dev-dojo up -d --build
  ```

### 1.3 สร้างตารางฐานข้อมูล (ครั้งแรก หรือหลังอัปเดต Schema)
```bash
docker compose exec -T -w /app/packages/db api npx drizzle-kit push --force
```

### 1.4 ลิงก์เข้าใช้งาน
- **Web UI:** `http://localhost:3010`
- **คู่มือการใช้งานบนเว็บ:** เมนู **คู่มือการใช้งาน** ใน Sidebar (`/guide`) — เป็นเอกสารเดียวกับไฟล์นี้
- **API Health Check:** `http://localhost:4000/api/health`
- **DefectDojo (กรณีเปิด `dev-dojo`):** `http://localhost:8080`

---

## 2. การตั้งค่าเริ่มต้น (Admin Settings — `/settings`)

1. **สมัครบัญชีแรก (Admin):**
   - เข้าหน้า `/settings` แล้วสมัครสมาชิกด้วย Email + Password
   - **ผู้ใช้คนแรกของระบบจะได้รับสิทธิ์ `admin` อัตโนมัติ** (ผู้ใช้คนถัดไปจะเป็น `member`)
2. **Credentials Vault (เก็บ Token แบบเข้ารหัส):**
   - เพิ่ม Credential สำหรับสแกน Private Repo หรือส่งให้ Scanner เช่น:
     - `git_pat` — GitLab/GitHub Personal Access Token
     - `git_ssh` — SSH Private Key
     - `scanner_secret` — Secret สำหรับเครื่องมือสแกน เช่น `SONAR_TOKEN`
   - ค่าทั้งหมดถูกเข้ารหัสด้วย AES-256-GCM และไม่แสดงค่า Plaintext กลับมาบนหน้าเว็บ
3. **Security Policies & Allowlists:**
   - **Image Allowlist:** ระบุ Docker Image ที่อนุญาตให้รันใน `.gitlab-ci.yml` (รองรับ wildcard เช่น `returntocorp/semgrep:*`, `aquasec/trivy:*`, `sonarsource/sonar-scanner-cli:*`)
   - **Egress Allowlist:** โดเมนที่อนุญาตให้ Job Container ออกเน็ตผ่าน Squid Proxy ได้ (ปรับเพิ่มใน `infra/egress-proxy/squid.conf` ได้เช่นกัน)
   - **Resource Limits:** กำหนดเพดาน Memory, CPU และ Job Timeout
4. **External DefectDojo Integration:**
   - กรอก `DefectDojo URL` และ `API Token` เพื่อส่งผลสแกน (SARIF / Semgrep / Trivy / Gitleaks) ไปยัง DefectDojo Server อัตโนมัติ

---

## 3. การจัดการ Template `.gitlab-ci.yml` (`/templates`)

ระบบรองรับทั้งการดึง Template จาก Git Repo ที่คุณแยก Folder ไว้แล้ว และการสร้าง/แก้ไขผ่าน **Monaco YAML Editor**

### 3.1 เชื่อมต่อ Git Template Repository (GitOps)
1. ไปที่หน้า `/templates`
2. กรอกชื่อ Source, Git URL ของ Template Repo, Branch และเลือก Credential (ถ้าเป็น Private Repo)
3. กด **Sync Now** — ระบบจะดึงไฟล์ `*.yml` / `*.yaml` ทั้งหมดและจัดกลุ่มตามโครงสร้าง Folder ให้อัตโนมัติ พร้อมเก็บ `commit SHA` ไว้ตรวจสอบย้อนหลัง

### 3.2 การแก้ไขและตรวจสอบ YAML
- คลิกเลือก Template จาก Folder Tree เพื่อเปิดใน **Monaco Editor**
- ระบบจะตรวจสอบ Syntax และ Security Policy ให้ทันทีผ่าน `/api/templates/validate` พร้อมแจ้งเตือนหากพบคำสั่งที่ไม่อนุญาต (เช่น Image นอก Allowlist หรือ `docker:dind`)
- รองรับ `stages`, `variables`, `default`, `image`, `before_script`, `script`, `after_script`, `artifacts.paths`, `allow_failure`, `needs`, `timeout`, `include: local`, `extends` และ YAML Anchors

---

## 4. การสั่งสแกน Source Code (`/scans/new`)

1. ไปที่หน้า `/scans/new`
2. กรอก **Git Repository URL** (รองรับ `https://` และ `ssh://` จาก GitHub, GitLab, Bitbucket หรือ Internal Git) และระบุ **Branch**
3. เลือก **Git Credential** (กรณีเป็น Private Repo)
4. เลือก **Template `.gitlab-ci.yml`** จากรายการที่จัดกลุ่มตามโฟลเดอร์
   - *(ทางเลือก)* หากต้องการปรับแก้เฉพาะการสแกนครั้งนี้ สามารถแก้ในช่อง YAML Override ได้โดยไม่กระทบไฟล์ต้นฉบับใน Git
5. กด **Validate & Preview** เพื่อตรวจนโยบายความปลอดภัยก่อนรัน แล้วกด **Start Scan**

---

## 5. การดูผลสแกน, Live Logs และ Report (`/scans/[id]`)

- **Pipeline Stages & Real-time Logs:**
  - ดูสถานะของแต่ละ Stage/Job และติดตาม Console Log แบบ Real-time ผ่าน SSE (ค่า Secret ถูกปิดบังด้วย `[MASKED]` อัตโนมัติ)
  - กด **Cancel Scan** เพื่อหยุด Container ได้ทันที
- **Read-only Report Summary:**
  - แสดงการ์ดสรุปจำนวนช่องโหว่แยกตามระดับความรุนแรง (`Critical`, `High`, `Medium`, `Low`, `Info`)
  - ตาราง Findings แบบ Read-only (กรองตาม Severity / Tool / File Path ได้) สำหรับดูผลรวดเร็วภายในแอป
  - รองรับการ Parse อัตโนมัติจาก SARIF 2.1.0, Semgrep JSON, Trivy JSON และ Gitleaks JSON (ไม่แสดงค่า Secret จริงในรายงาน)
- **เปิดจัดการต่อใน DefectDojo / SonarQube:**
  - กดปุ่มลิงก์ไปยัง **DefectDojo Engagement** เพื่อทำ Triage, Dedupe และติดตาม SLA (มีปุ่ม **Retry DefectDojo Sync** หากเซิร์ฟเวอร์ปลายทางขัดข้องชั่วคราว)
  - หาก Pipeline มี Job ของ **SonarQube** สามารถกดลิงก์เปิดโปรเจกต์บน SonarQube Server ได้จากหน้าเดียวกัน

---

## 6. คำสั่งดูแลระบบที่ใช้บ่อย

```bash
# ดูสถานะทุก container
docker compose ps

# ดู log ของ api หรือ worker แบบ real-time
docker compose logs -f api worker

# อัปเดตโค้ดและ rebuild ใหม่
docker compose up -d --build

# หยุดระบบทั้งหมด
docker compose down
```
