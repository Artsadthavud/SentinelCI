# Issue 007: ส่งผล SonarQube เข้า DefectDojo อัตโนมัติผ่าน Pipeline (จาก `sonarqube-issues.json`)

- **สถานะ:** เสร็จ (Done) — ผ่าน unit tests, typecheck, rebuild Docker, และ E2E ผ่าน pipeline จริงกับ DefectDojo `dev-dojo`
- **การตัดสินใจที่ใช้:** แนวทาง **A** (Generic Findings Import) · Security Hotspots รวมใน Test เดียวกันและใส่ field `type` ใน description (ค่าแนะนำ)
- **ขนาดงาน:** **M** (เสร็จใน session เดียว ตามที่ประเมิน)
- **Branch:** `feat/sonarqube-dojo-generic`

---

## บริบทและปัญหา (Context)
- Job `sonarqube-export` (Issue 005) สร้าง `sonarqube-issues.json` แล้ว แต่ parser คืน `defectDojoScanType: ''` จึงไม่ถูกส่งเข้า DefectDojo
- ก่อนแก้ DefectDojo ที่รันอยู่ปฏิเสธ field ที่ไม่รู้จัก (`Not allowed fields are present`) จึงต้องส่งเฉพาะ field ที่อนุญาต ตรวจจาก `dojo/tools/generic/json_parser.py` ใน container โดยตรง

## สิ่งที่เปลี่ยน
- `packages/report-summary/src/types.ts`: เพิ่ม `dojoGenericJson?: string` ใน `ParsedReportSummary`
- `packages/report-summary/src/detector.ts`: `parseSonarQubeIssuesReport` สร้าง payload `{"findings": [...]}` จาก issues และ hotspots
  - ฟิลด์ที่ส่ง: `title`, `description`, `severity` (Critical/High/Medium/Low/Info), `file_path`, `line`, `unique_id_from_tool` (key ของ SonarQube), `vuln_id_from_tool`, `static_finding`, `dynamic_finding`, `active`, `verified`, `tags`
  - ไม่มี token, `projectKey`, หรือ code snippet ใน payload
  - ไม่มี findings → `defectDojoScanType` เป็นค่าว่างและไม่สร้างไฟล์
- `apps/worker/src/artifacts.ts`: ถ้ามี `dojoGenericJson` จะเขียนไฟล์ `<ชื่อไฟล์>.dojo-generic.json` ข้างไฟล์ต้นฉบับใน artifacts และส่งไฟล์นี้เข้า `dojoItems` แทนไฟล์ต้นฉบับ (ไม่ส่งซ้ำ) ใช้ `isWithinRoot` ตรวจ path เดิม
- `apps/web/content/USER_GUIDE.md`: อธิบายการส่งอัตโนมัติ, ชื่อ Test (`SonarQube`), ไฟล์ที่ส่งจริง, พฤติกรรม dedupe และ Retry
- ไม่มีการเปลี่ยน DB schema, Docker sandbox policy, หรือ egress rules

---

## ผลการทดสอบ (Verification)
- [x] Red → Green: เทสต์ใหม่ 5 รายการ fail ก่อนแก้โค้ด แล้วผ่านหลังแก้
- [x] `npm test` ผ่านทุกแพ็กเกจ (report-summary 15, worker 27 ฯลฯ, 0 fail)
- [x] `npm run typecheck` ผ่านทุกแพ็กเกจ 0 errors
- [x] `docker compose up -d --build worker web` — API `/api/health` 200, `/guide` 200 และมีข้อความใหม่
- [x] **DefectDojo ยอมรับ format จริง:** import ตรงด้วย `Generic Findings Import` ได้ `201` และได้ finding ครบ (Critical 1, High 1, Info 1)
- [x] **Reimport / dedupe:** ส่งไฟล์เดิมซ้ำแล้วยังคง 3 findings ไม่ซ้ำ `unique_id_from_tool` ตรงกับ key ของ SonarQube
- [x] **E2E ผ่าน pipeline จริง:** สแกน `OWASP/NodeGoat` (branch `master`) ด้วย template ที่สร้าง `sonarqube-issues.json` → scan `completed` → engagement `CI/CD - master` มี Test `SonarQube` (ชนิด Generic Findings Import) พร้อม finding 3 รายการ (`E2E-AY1`, `E2E-AY4`, `E2E-HS1`)
- [x] **Retry DefectDojo Sync:** `POST /api/scans/:id/retry-dojo` ทำงาน worker ประมวลผลสำเร็จ และไม่เกิด finding ซ้ำ
- [x] ไม่พบ token ใน payload หรือ log (payload ถูกสร้างจาก field ที่กำหนดเท่านั้น)

### ข้อจำกัดที่ยังไม่ได้ทดสอบ (ต้องรู้ก่อนพึ่งพา)
- **Job `sonarqube-scan` / `sonarqube-export` จริงยังไม่ได้รันในรอบนี้:** ไม่มี SonarQube token ที่ใช้ได้ (admin เริ่มต้นเข้าไม่ได้) จึงใช้ job ที่เขียน `sonarqube-issues.json` ที่มีรูปแบบเดียวกับ export แทน ทดสอบเส้นทาง worker → DefectDojo ครบ แต่ยังไม่ได้ทดสอบการดึงจาก SonarQube จริงซ้ำ
- **ไม่ได้ทดสอบการปิด Finding ของเครื่องมือตัวอื่นโดยตรง:** ยึดพฤติกรรมตามพารามิเตอร์ `close_old_findings_product_scope=false` (จำกัดการปิดใน Test เดียวกัน)
- **Browser:** ไม่มีการเปลี่ยน UI จึงไม่ได้เปิด browser; ตรวจ `/guide` ผ่าน HTTP แล้ว

### ข้อมูลทดสอบที่เหลือในระบบ (dev)
- ผู้ใช้ `sonar-e2e@sentinelci.local` (member), template `e2e-sonar-dojo-generic`, scan `8a20f7ba-163e-46d3-82cf-7a86a0992fbe`, และ product `NodeGoat` (id 5) ใน DefectDojo — ลบได้ถ้าไม่ต้องการ
