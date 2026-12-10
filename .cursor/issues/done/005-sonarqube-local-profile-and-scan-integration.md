# Issue 005: รองรับการสแกนด้วย SonarQube (Profile `dev-sonar` ใน Docker Compose + ปุ่ม Open SonarQube อัตโนมัติ)

- **สถานะ:** เปิด (Open) — ผ่าน E2E backend แล้ว เหลือตรวจ UI หน้า `/scans/[id]` (ปุ่ม Open SonarQube) ก่อนย้ายไป `done/`
- **ขนาดงาน:** **M** → เพิ่มขอบเขต Export รายงานผ่าน API แล้ว อาจยืดเป็น **M–L** (คาดว่า 2 sessions + รอ SonarQube Community Edition บูตและทดสอบสแกนจริงผ่าน Docker)
- **สิ่งที่อาจทำให้งานยืด:**
  - การบูต SonarQube Community Edition (`sonarqube:lts-community` ต้องใช้ RAM ~2 GB และเวลาเริ่มต้นครั้งแรก ~1–2 นาที)
  - การออกแบบเส้นทางเครือข่ายจาก Job Container (`scanner_internal`) ไปยัง `sonarqube:9000` ให้ปลอดภัย โดยไม่เปิดช่องให้ Job Container ยิงเข้า IP ภายในอื่น (ยังคงกฎบล็อก RFC1918 และ cloud metadata ใน `egress-proxy` ครบถ้วน)
  - การตั้งค่า cache directory ของ `sonar-scanner` (`.sonar/cache`) ไม่ให้เต็ม `/tmp` tmpfs (เหมือนเคส Trivy)

---

## บริบทและปัญหา (Context)
- ปัจจุบัน SentinelCI มีช่อง `scans.sonarqubeUrl` ใน DB, Preset **SonarQube Token** ใน Credentials Vault (`/settings`), และปุ่ม **Open SonarQube** ในหน้า `/scans/[id]` รอไว้แล้ว
- แต่ยังขาด 3 ส่วนที่ทำให้ใช้งาน SonarQube Scan ได้ครบวงจรบนเครื่องเดียว:
  1. ยังไม่มี Docker Compose profile (`dev-sonar`) สำหรับรัน SonarQube Community Edition ทดสอบบนเครื่องเดียว (เหมือน `dev-dojo`)
  2. Job Container (`sonarsource/sonar-scanner-cli`) คุยกับ `http://sonarqube:9000` ยังไม่ได้สะดวก (ติด `NO_PROXY` / network isolation / Image Allowlist default)
  3. ฝั่ง `worker` ยังไม่ได้ดึง URL หน้า Dashboard ของ SonarQube จาก log ของ `sonar-scanner` (`ANALYSIS SUCCESSFUL, you can find the results at: ...`) มาบันทึกใน `scans.sonarqubeUrl` เพื่อเปิดปุ่ม **Open SonarQube** อัตโนมัติ

---

## ขอบเขตงาน (Scope)

### 1. Docker Compose Profile `dev-sonar` (`docker-compose.yml`)
- เพิ่ม service `sonarqube` (เช่น `sonarqube:lts-community`) ภายใต้ `profiles: ["dev-sonar"]` พร้อม database/volume แยก (`sonarqube_data`, `sonarqube_extensions`, `sonarqube_logs`) และเปิดพอร์ตฝั่ง Host (เช่น `9000:9000`)
- ต่อ `sonarqube` เข้า network `scanner_internal` เพื่อให้ Job Container เชื่อมถึง `http://sonarqube:9000` ได้โดยตรงผ่าน `NO_PROXY` โดย **ไม่ลดความปลอดภัยของ `egress-proxy`** (ไม่เปิด RFC1918 ใน Squid)

### 2. Worker Integration (`apps/worker/src/runner.ts`, `apps/worker/src/index.ts`)
- เพิ่ม `sonarqube` ใน `NO_PROXY` / `no_proxy` ของ Job Container (เฉพาะ hostname `sonarqube` ที่อยู่บน `scanner_internal`)
- เพิ่มตัว parser ดึงลิงก์ผลสแกน SonarQube จาก log ของ Job (เช่น `ANALYSIS SUCCESSFUL, you can find the results at: <url>` หรือ `More about the report processing at ...`) พร้อมแปลง internal host (`http://sonarqube:9000/...`) เป็น public URL (ผ่าน env `SONARQUBE_PUBLIC_URL`, default `http://localhost:9000`) แล้วบันทึกใน `scans.sonarqubeUrl`
- เขียน Unit tests (TDD) สำหรับ parser ดึง SonarQube URL + URL rewriting (รองรับทั้ง SonarCloud และ local SonarQube และกัน URL scheme อันตราย เช่น `javascript:`)

### 3. Template ตัวอย่าง & Policy Default
- พิจารณาเพิ่ม `sonarsource/sonar-scanner-cli:*` ใน default Image Allowlist (หรือระบุขั้นตอนเพิ่มในหน้า `/settings` อย่างชัดเจน)
- เตรียมตัวอย่าง Job `sonarqube-scan` ที่ใช้ `entrypoint: [""]` และชี้ `SONAR_USER_HOME=/workspace/.sonar` (ลบทิ้งตอนจบเพื่อไม่ให้เต็ม `/tmp` และไม่หลุดเป็น artifact)

### 3.1 Export รายงานผ่าน REST API (SonarQube Community ไม่มี Export ใน UI)
- เพิ่ม Job `sonarqube-export` (Stage หลัง `sonarqube-scan`) ที่ใช้ `sonarsource/sonar-scanner-cli` หรือ image ที่มี `curl` + `python3`
- อ่าน `.scannerwork/report-task.txt` เพื่อเอา `ceTaskId` แล้วรอจนสถานะเป็น `SUCCESS` ผ่าน `GET /api/ce/task?id=<ceTaskId>` (มี timeout)
- ดึงข้อมูลด้วย `SONAR_TOKEN` (Header `Authorization: Bearer ...`):
  - `GET /api/issues/search?componentKeys=<projectKey>` (ทุกหน้า โดยใช้ `p` / `ps`)
  - `GET /api/hotspots/search?projectKey=<projectKey>`
  - `GET /api/measures/component?component=<projectKey>&metricKeys=...`
  - `GET /api/qualitygates/project_status?projectKey=<projectKey>`
- บันทึกเป็น Artifact: `sonarqube-issues.json`, `sonarqube-report.html` (ตาราง Summary + Quality Gate + Issues ที่ escape HTML แล้ว)
- **ความปลอดภัย:** ห้ามพิมพ์ `SONAR_TOKEN` ลง Log หรือไฟล์ Artifact (ต้องผ่าน `[MASKED]` ตามกฎ Secret Handling)
- เพิ่ม parser สำหรับ `sonarqube-issues.json` ใน `packages/report-summary` (TDD) เพื่อให้ตัวเลข Severity ขึ้นใน Read-only Report Summary ด้วย
- เพิ่ม `sonarqube-report.html` / `sonarqube-issues.json` ลงในตัวอย่าง Template ใน USER_GUIDE

### 4. เอกสารคู่มือ
- อัปเดต `apps/web/content/USER_GUIDE.md` อธิบายวิธีเปิด `dev-sonar`, การสร้าง `SONAR_TOKEN`, การเพิ่ม Job `sonarqube-scan` ใน `.gitlab-ci.yml`, และการกดปุ่ม **Open SonarQube** ในหน้า `/scans/[id]`

---

## เกณฑ์การตรวจรับ (Acceptance Criteria)
- [ ] `docker compose --profile dev-sonar up -d` เปิด SonarQube ได้ที่ `http://localhost:9000` โดยไม่กระทบการรันปกติ
- [ ] Job `sonarqube-scan` (`sonarsource/sonar-scanner-cli:latest`) สามารถสแกนโค้ดและส่งผลเข้า SonarQube ได้จริงโดยไม่ติด `no space left on device` หรือ proxy error
- [ ] เมื่อสแกนสำเร็จ `scans.sonarqubeUrl` ถูกบันทึกอัตโนมัติ และหน้า `/scans/[id]` แสดงปุ่ม **Open SonarQube** ที่กดเปิดหน้าโปรเจกต์บน SonarQube ได้จริง
- [ ] กฎความปลอดภัยของ `egress-proxy` (`rfc1918`, `cloud_metadata`) และ Job Container (`ReadonlyRootfs`, `CapDrop: ALL`, `no-new-privileges`) ยังคงอยู่ครบ
- [ ] `npm test` และ `npm run typecheck` ผ่าน 0 errors, rebuild Docker และทดสอบจริงบน browser
- [ ] Job `sonarqube-export` ดึง issues / hotspots / quality gate ผ่าน REST API และบันทึกเป็น Artifact (`.json` + `.html`) โดยไม่มี `SONAR_TOKEN` หลุดใน Log หรือไฟล์
- [ ] รายงาน SonarQube (`sonarqube-issues.json`) แสดงตัวเลขใน Read-only Report Summary ได้
- [ ] อัปเดต `apps/web/content/USER_GUIDE.md` เรียบร้อย

---

## ผลการทดสอบ E2E (2026-12-11)
- [x] docker compose --profile dev-sonar up -d บูต SonarQube 9.9.8 ได้ที่ http://localhost:9000 (ต้องตั้ง m.max_map_count=524288 ก่อน, ระบุไว้ในคู่มือ)
- [x] Job sonarqube-scan สแกนสำเร็จ (repo ทดสอบ OWASP/NodeGoat) ไม่ติด 
o space left on device หรือ proxy error
- [x] scans.sonarqubeUrl ถูกบันทึกอัตโนมัติเป็น http://localhost:9000/dashboard?id=my-app และ URL เปิดได้ (HTTP 200)
- [ ] ปุ่ม **Open SonarQube** ในหน้า /scans/[id] — ยังไม่ได้ตรวจใน browser (ต้องล็อกอิน)
- [x] Job sonarqube-export ดึง issues/hotspots/measures/quality gate และบันทึก sonarqube-issues.json + sonarqube-report.html สำเร็จ
- [x] ไม่พบ SONAR_TOKEN ใน log หรือ artifact (ตรวจด้วยการค้นหาค่า Token จริง)
- [x] Report Summary แสดงตัวเลข SonarQube (รวม 148 รายการ: high 56, medium 61, low 24, info 7)
- [x] egress-proxy และ Job Container hardening ไม่มีการเปลี่ยนแปลง

### บั๊กที่พบจาก E2E และแก้แล้ว
1. **sonar-scanner เขียน /workspace/.sonar ไม่ได้** — image รันด้วย uid 1000 แต่ workspace ที่ worker สร้างเป็น root mode 0700 → เพิ่ม makeWorkspaceWritable (pps/worker/src/workspace-permissions.ts, TDD)
2. **URL Dashboard ว่าง** — worker mask ค่าทุกตัวใน scanner_secret รวม SONAR_HOST_URL ทำให้ log เป็น [MASKED]/dashboard → parser คืนค่า host จาก SONAR_HOST_URL ที่รู้อยู่แล้ว (TDD) โดยไม่ลดการ mask ความลับ
3. **export ได้ HTTP 401** — SonarQube 9.9 ไม่รองรับ Bearer สำหรับ User Token → เปลี่ยนเป็น Basic auth (token เป็น username, password ว่าง) ในตัวอย่างคู่มือ
4. **ผู้ใช้ SonarQube ตั้งไว้ที่คู่มือ** — ต้องตั้ง m.max_map_count ก่อนบูต (ไม่เช่นนั้น schema สร้างค้างแล้วล้ม)
