# Design Spec: Standalone GitLab CI Security Scanner Webapp

- **วันที่:** 2026-12-10
- **สถานะ:** Draft for Review
- **กลุ่มผู้ใช้งาน:** Internal Security / Dev Team

---

## 1. ภาพรวมและเป้าหมาย (Overview & Goals)

Webapp สำหรับวาง **Git Repository URL** (Public หรือ Private) แล้วสั่งสแกน Source Code อัตโนมัติตาม Pipeline `.gitlab-ci.yml` ที่กำหนดจาก Template (รองรับการ Sync Template จาก Git Repo ที่แยก Folder ไว้แล้ว) โดยรันแบบ **Standalone ผ่าน Docker** ไม่ต้องพึ่ง GitLab Server

### เป้าหมายหลัก
1. **Scan by URL:** วาง URL จาก Git provider ใดก็ได้ (GitHub, GitLab, Bitbucket, Internal Git) เลือก Branch และ Credential เพื่อสแกนได้ทันที
2. **GitOps Template Management:** ดึง `.gitlab-ci.yml` Templates จาก Git Repo ที่มีโครงสร้าง Folder อยู่แล้ว พร้อมรองรับ `include: local`, `extends` และการปรับแก้ชั่วคราว (Override) ผ่าน Monaco Editor
3. **Security-first Execution:** รันแต่ละ Job ใน Isolated Docker Container ที่ล็อกสิทธิ์และควบคุม Network ผ่าน Egress Allowlist Proxy
4. **Dual Reporting:** แสดง **Read-only Report Summary** (Severity + Findings list + Raw Artifacts) ในตัว Webapp เอง พร้อมส่งผลสแกนไปยัง **DefectDojo** (แยก Server ใน Production) และรองรับการเชื่อมต่อ **SonarQube** / เครื่องมือสแกนอื่นๆ ผ่าน Pipeline

---

## 2. สถาปัตยกรรมระบบ (System Architecture)

ระบบพัฒนาเป็น **TypeScript Monorepo** (`pnpm` workspaces) รันผ่าน `docker-compose` (Production แยก DefectDojo/SonarQube อยู่คนละ Server, Dev/Test สามารถเปิด profile รันเครื่องเดียวได้)

```mermaid
flowchart LR
    U[Team User] -->|HTTPS / REST + SSE| WEB[apps/web<br/>Next.js + Monaco Editor]
    WEB --> API[apps/api<br/>Fastify API]
    API --> PG[(PostgreSQL)]
    API --> REDIS[(Redis / BullMQ)]

    REDIS -->|Job Queue| WORKER[apps/worker<br/>BullMQ + Dockerode]
    WORKER -->|Docker API| PROXY[Docker Socket Proxy]
    PROXY --> DOCKER[Isolated Job Containers<br/>+ Egress Allowlist Proxy]
    WORKER -->|Save Raw Artifacts| STORE[(Artifact Storage)]
    WORKER -->|Save Summary & Status| PG
    WORKER -->|Stream Logs| REDIS

    WORKER -->|Import Findings API| DOJO[DefectDojo Server<br/>External / Dev Profile]
    DOCKER -.->|sonar-scanner via Allowlist| SONAR[SonarQube Server<br/>Optional External]
```

### โครงสร้าง Monorepo
- `apps/web` — Next.js (App Router, Tailwind CSS, Monaco YAML Editor)
  - หน้า New Scan (กรอก URL, Branch, เลือก Credential, เลือก Template, Preview Merged YAML)
  - หน้า Template Manager (Git Sync, Folder Tree, Monaco Editor + Live Schema/Policy Validation)
  - หน้า Scan Detail (Stage/Job Status, Real-time Log Viewer ผ่าน SSE, Read-only Findings Summary, ปุ่มเปิด DefectDojo/SonarQube)
  - หน้า Admin Settings (Credentials Vault, Egress Allowlist, Image Allowlist, DefectDojo/SonarQube Integration)
- `apps/api` — Fastify + TypeScript
  - Authentication (JWT / Session สำหรับ Admin & Member)
  - Encrypted Credential Vault (AES-256-GCM สำหรับ Git PAT, SSH Key, DefectDojo API Token, SonarQube Token)
  - REST API + SSE Endpoint สำหรับ Stream Log จาก Redis Pub/Sub
- `apps/worker` — BullMQ Worker + Dockerode
  - ควบคุม Concurrency, Timeout, Cancel และ Stalled Job Recovery
  - Clone โค้ด, Resolve YAML, Enforce Security Policy, รัน Job Containers ทีละ Stage/Needs
  - เก็บ Artifacts, Parse Summary แบบเบาเพื่อแสดงผลใน App และส่งต่อ Artifacts เข้า DefectDojo API
- `packages/pipeline-core` — Shared YAML Parser, `include: local` / `extends` Resolver และ Security Policy Validator
- `packages/report-summary` — Light Parser สำหรับ SARIF 2.1.0 และ JSON มาตรฐาน (Semgrep, Trivy, Gitleaks) เพื่อสร้าง Read-only Summary ใน App และ map `scan_type` สำหรับส่งเข้า DefectDojo

---

## 3. ระบบ Template `.gitlab-ci.yml` และ Pipeline Engine

### 3.1 แหล่งที่มาของ Template
1. **Git Template Repository (หลัก):**
   - ผูก Git Repo + Branch + Credential
   - สแกนไฟล์ `*.yml` / `*.yaml` ตามโครงสร้าง Folder (เช่น `sast/semgrep.yml`, `sca/trivy.yml`, `full/.gitlab-ci.yml`) จัดหมวดหมู่ตาม Folder อัตโนมัติ
   - รองรับปุ่ม **Sync Now** และ Git Webhook พร้อมบันทึก `template_commit_sha` ในทุก Scan เพื่อ Audit ย้อนหลัง
2. **Web-Managed / Override:**
   - สร้าง Template ใหม่บนเว็บ หรือกด Override แก้ไขเฉพาะการสแกนครั้งนั้นผ่าน Monaco Editor โดยไม่กระทบ Git ต้นทาง
3. **Repo's Own `.gitlab-ci.yml`:**
   - เลือกรันไฟล์ `.gitlab-ci.yml` ที่อยู่ใน Repo เป้าหมายได้ (ต้องผ่าน Security Policy Check เสมอ)

### 3.2 ขอบเขต `.gitlab-ci.yml` Syntax ที่รองรับ
- **รองรับ:** `stages`, `variables`, `default`, `image` (string และ `name`/`entrypoint`), `before_script`, `script`, `after_script`, `artifacts` (`paths`, `when`, `reports`), `allow_failure`, `needs`, `timeout`, `include: local`, `extends`, YAML Anchors (`&`/`*`), Hidden Jobs (`.job-name`)
- **Predefined Variables ที่ฉีดให้อัตโนมัติ:** `CI_PROJECT_DIR` (`/workspace`), `CI_COMMIT_BRANCH`, `CI_COMMIT_SHA`, `CI_JOB_NAME`, `CI_JOB_STAGE`, `SCAN_ID`, `TARGET_REPO_URL`
- **Validation:** แจ้ง Warning/Error ชัดเจนใน Monaco Editor หากพบคำสั่งที่ไม่รองรับ (เช่น `include: project:` หรือ `rules:` ที่อิง Merge Request)

### 3.3 ตัวอย่าง Integration กับ SonarQube และ Scanners อื่นๆ
- **Semgrep / Trivy / Gitleaks / Checkov:** รันเป็น Job ใน Template แล้วออกผลเป็น SARIF หรือ Native JSON ใน `artifacts.paths`
- **SonarQube:** ใส่ Job ใช้ `sonarsource/sonar-scanner-cli` โดยดึง `SONAR_HOST_URL` และ `SONAR_TOKEN` จาก Admin Secret Vault และเพิ่มโดเมน SonarQube เข้า Egress Allowlist — ระบบสามารถบันทึก Link ไปยัง SonarQube Project Dashboard ในหน้า Scan Detail ได้

---

## 4. Security Sandbox, Isolation และ Error Handling

### 4.1 Trust Boundary & Policy Enforcement
- นโยบายความปลอดภัยทั้งหมดถูกตรวจสอบกับ **Final Merged YAML** (หลัง resolve `include` และ `extends` แล้ว) ก่อนเริ่มรันเสมอ
- Worker ไม่ถือ `/var/run/docker.sock` โดยตรง แต่เรียกผ่าน **Docker Socket Proxy** ที่เปิดเฉพาะ API ที่จำเป็น (`CONTAINERS`, `IMAGES`, `NETWORKS`, `VOLUMES`)

### 4.2 Container Hardening (Default ทุก Job)
- `Privileged: false`, `CapDrop: ['ALL']`, `SecurityOpt: ['no-new-privileges:true']`
- `ReadonlyRootfs: true` พร้อม `Tmpfs` สำหรับ `/tmp` (`noexec,nosuid,size=512m`)
- Resource Limit: Memory `2GB`, CPU `2 vCPU`, `PidsLimit: 512`, Job Timeout `30 นาที`, Pipeline Timeout `60 นาที` (Admin ปรับเพดานได้)
- Mount เฉพาะ workspace ของ Scan ID นั้น (`/workspace:rw`)
- **Image Allowlist:** อนุญาตเฉพาะ Registry/Image ที่ Admin อนุมัติ (รองรับการ Pin digest `@sha256:...`)

### 4.3 Network Policy: Egress Allowlist
- **Clone Container:** ออกเน็ตได้เฉพาะ Git Host เป้าหมาย ใช้ Git Credential เฉพาะขั้นตอนนี้แล้วลบทิ้งทันที ไม่ส่งต่อให้ Job Container
- **Job Container:** เชื่อมต่อผ่าน Internal Network ที่มี **Egress HTTP/HTTPS Proxy** คั่นกลาง อนุญาตเฉพาะโดเมนที่ Admin กำหนด (เช่น `semgrep.dev`, `aquasecurity.github.io`, โดเมน SonarQube ภายใน)
- **SSRF Protection:** บล็อก Private IP / Link-Local / Cloud Metadata (`169.254.169.254`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) ยกเว้น Host ที่ Admin ระบุใน Allowlist อย่างชัดเจน

### 4.4 Input & Output Hardening
- Git URL: อนุญาตเฉพาะ `https://` และ `ssh://` และใช้ `git clone --depth 1 --no-recurse-submodules -- <url>`
- Artifact Extraction: ตรวจสอบ Path Traversal (`..`) และ Symlink ออกนอก Workspace + จำกัดขนาด Artifact และ Log (สูงสุด 10 MB/Job)
- Log Masking: แทนที่ค่า Secret ทั้งหมดด้วย `[MASKED]` ก่อนส่งผ่าน Redis/SSE และก่อนบันทึก
- Web UI: Render Log และ Findings เป็น Plain Text (escape HTML) ป้องกัน XSS

### 4.5 Scan Lifecycle & Error Handling
- **States:** `QUEUED → CLONING → VALIDATING → RUNNING → PARSING → SYNCING_DOJO → DONE` (หรือ `REJECTED` / `FAILED` / `CANCELLED` / `TIMED_OUT`)
- **Failure Handling:**
  - Clone ผิดพลาด / Policy ไม่ผ่าน → จบงานทันทีพร้อมเหตุผล ไม่ Retry
  - Registry ล่ม (ดึง Image ไม่ได้) → Retry 2–3 ครั้งแบบ Exponential Backoff
  - OOM (Exit 137) / Timeout → แจ้งสาเหตุชัดเจนใน Job Status
  - Parser อ่านไฟล์ไม่ได้ หรือส่งเข้า DefectDojo ไม่สำเร็จ → Scan ยังแสดงผล/ดาวน์โหลด Raw Artifact ได้ พร้อมปุ่ม **Retry Sync to DefectDojo**
- **Cleanup:** ติด Label `scanner.scan-id=<id>` ทุก Container/Workspace มี `try/finally` ลบทันทีหลังจบงาน และ Background Cleanup Job กวาดของค้างทุก 5 นาที

---

## 5. ระบบ Report: Read-only Summary + DefectDojo Integration

### 5.1 Read-only Report ใน Webapp
หน้า Scan Detail จะมีแท็บ **Report Summary** สำหรับดูผลสแกนอย่างรวดเร็วโดยไม่ต้องสลับหน้าจอ:
- การ์ดสรุปจำนวน Findings แยกตาม Severity (`Critical`, `High`, `Medium`, `Low`, `Info`)
- ตาราง Findings แบบ Read-only (กรองตาม Severity / Tool / File Path ได้) แสดงชื่อช่องโหว่, ไฟล์, บรรทัด, คำอธิบายย่อ
- ปุ่มดาวน์โหลด Raw Artifacts (SARIF / JSON)
- ปุ่มลิงก์เปิดไปจัดการต่อ (Triage, Dedupe, SLA, Assign) บน **DefectDojo** และ **SonarQube** (ถ้ามี)

### 5.2 การเชื่อมต่อ DefectDojo (External Server)
- ตั้งค่า `DEFECTDOJO_URL` และ `DEFECTDOJO_API_TOKEN` (เข้ารหัสใน DB) ในหน้า Admin Settings
- รองรับการ Mapping: Target Repo URL → DefectDojo **Product** และ Scan Run → **Engagement** / **Test**
- Worker ยิง DefectDojo `/api/v2/import-scan/` (หรือ `/reimport-scan/`) พร้อมแนบไฟล์ Artifact และ `scan_type` ที่ตรวจจับได้ (เช่น `SARIF`, `Semgrep JSON Report`, `Trivy Scan`, `Gitleaks Scan`)
- สำหรับการทดสอบในเครื่องเดียว: มี `docker-compose.dev.yml` (profile `dev-dojo`) สำหรับรัน DefectDojo ควบคู่ได้ทันที

---

## 6. โครงสร้างข้อมูลหลัก (Core Data Model)

- `users` — `id`, `email`, `password_hash`, `role` (`admin` | `member`)
- `credentials` — `id`, `name`, `type` (`git_pat` | `git_ssh` | `scanner_secret`), `encrypted_payload`, `created_by`
- `template_sources` — `id`, `name`, `git_url`, `branch`, `credential_id`, `last_commit_sha`, `last_synced_at`
- `templates` — `id`, `source_id` (nullable), `folder_path`, `name`, `yaml_content`, `commit_sha`
- `scans` — `id`, `repo_url`, `branch`, `commit_sha`, `template_id`, `merged_yaml`, `status`, `summary_counts_json`, `defectdojo_engagement_url`, `sonarqube_url`, `started_at`, `finished_at`, `created_by`
- `scan_jobs` — `id`, `scan_id`, `stage`, `job_name`, `image`, `status`, `exit_code`, `log_path`, `started_at`, `finished_at`
- `scan_findings` — `id`, `scan_id`, `tool`, `severity`, `title`, `file_path`, `line`, `rule_id`, `description` (ใช้สำหรับ Read-only Summary)
- `system_policies` — `image_allowlist`, `egress_allowlist`, `resource_limits`, `defectdojo_config`

---

## 7. กลยุทธ์การทดสอบ (Testing Strategy)

- **Unit Tests (`packages/pipeline-core`, `packages/report-summary`):** ทดสอบการ Resolve `include: local` / `extends`, Security Policy Rejection (privileged, disallowed image, path traversal) และการ Parse SARIF/JSON
- **Integration Tests (`apps/worker`, `apps/api`):** ทดสอบรัน Container จริงผ่าน Dockerode, ทดสอบ Egress Allowlist blocking, Log Masking และ Mock DefectDojo Import API
- **End-to-End Smoke Test:** ทดสอบวาง URL โปรเจกต์ตัวอย่างที่มีช่องโหว่ → รัน Template (Semgrep + Gitleaks) → ตรวจ Real-time Log → ตรวจ Read-only Summary → ตรวจการส่งผลเข้า DefectDojo
