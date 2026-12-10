# Issue 007: ส่งผล SonarQube เข้า DefectDojo อัตโนมัติผ่าน Pipeline (จาก `sonarqube-issues.json`)

- **สถานะ:** เปิด (Open) — ตัดสินใจแนวทาง **A** แล้ว พร้อมเริ่มทำใน session ที่ `@` ไฟล์นี้
- **การตัดสินใจ:** เลือกแนวทาง **A** (Generic Findings Import) · Security Hotspots ใช้ค่าแนะนำ (รวมใน Test เดียวกัน ใส่ field `type` แยก) หากยังไม่มีการเปลี่ยนแปลง
- **ขนาดงาน:** **M**
- **คาดการณ์เวลา:** เสร็จภายใน session เดียว + รอ rebuild `worker` / `api` ผ่าน Docker Compose และตรวจผลใน DefectDojo จริง (profile `dev-dojo`)
- **สิ่งที่อาจทำให้งานยืด:**
  - ความแตกต่างของ schema ของ Generic Findings Import ตามเวอร์ชัน DefectDojo ที่รันอยู่ (ต้องตรวจ API จริงก่อนลงมือ)
  - ถ้าเลือกแนวทาง B (ให้ DefectDojo ดึงจาก SonarQube เอง) จะต้องจัดการ `SONAR_TOKEN` ฝั่ง DefectDojo และเปิดเส้นทางเครือข่ายจาก DefectDojo ไปยัง `sonarqube:9000` ซึ่งยืดงานขึ้นเป็น M–L

---

## บริบทและปัญหา (Context)
- Job `sonarqube-export` (Issue 005) สร้าง Artifact `sonarqube-issues.json` แล้ว และ parser ใน `packages/report-summary` อ่านได้ถูกต้อง (E2E นับได้ 148 รายการ)
- แต่ `parseSonarQubeIssuesReport` ใน [detector.ts](../../packages/report-summary/src/detector.ts) คืนค่า `defectDojoScanType: ''`
- `apps/worker/src/artifacts.ts` จะเพิ่มไฟล์เข้า `dojoItems` เฉพาะเมื่อ `defectDojoScanType` ไม่ว่าง → **ผลของ SonarQube จึงไม่ถูกส่งเข้า DefectDojo เลยในปัจจุบัน** (ต่างจาก Semgrep, Trivy, Gitleaks และ SARIF ที่ส่งอัตโนมัติแล้ว)
- การส่งด้วยมือในฝั่ง DefectDojo (scan type `SonarQube API Import`) ทำได้ แต่อยู่นอก pipeline ของ SentinelCI และไม่มี dedupe/auto-close ที่ควบคุมได้

---

## แนวทางที่เสนอ (Options)

| แนวทาง | วิธีการ | ข้อดี | ข้อเสีย |
|---|---|---|---|
| **A (แนะนำ)** | Worker แปลง `sonarqube-issues.json` (issues + hotspots) เป็น JSON รูปแบบ **Generic Findings Import** แล้วส่งผ่าน `reimport-scan` เดิม | ควบคุมรูปแบบเองได้ ไม่ผูกกับ parser ของ DefectDojo ที่เปลี่ยนตามเวอร์ชัน ใช้ `dojo-manifest` และ `retry-dojo` เดิมได้เลย ไม่ต้องเปิดเครือข่ายเพิ่ม | ต้องเขียน emitter และ map severity เอง |
| B | ใช้ scan type `SonarQube API Import` ให้ DefectDojo ดึงจาก SonarQube โดยตรง (สร้าง Product API Scan Configuration ผ่าน API แล้วส่ง `api_scan_configuration`) | ไม่ต้องแปลงไฟล์ | DefectDojo ต้องเข้าถึง `sonarqube:9000` ได้ และต้องเก็บ `SONAR_TOKEN` ใน DefectDojo (ต้องจัดการ secret ตามกฎ) |
| C | ส่ง `sonarqube-issues.json` ตรง ๆ ด้วย scan type `SonarQube Scan` ของ DefectDojo | แก้น้อยที่สุด | รูปแบบที่ parser ของ DefectDojo รับต้องตรวจก่อน ไม่แน่ใจว่าตรงกับ JSON ที่ export จาก REST API ของเรา ไม่แนะนำจนกว่าจะตรวจแล้ว |

**ค่าแนะนำ:** แนวทาง A เพราะเป็นทางที่อยู่ใน pipeline เดิมทั้งหมด และไม่เพิ่มช่องทางเครือข่ายจาก DefectDojo ไปยัง SonarQube

**รายละเอียดที่ออกแบบไว้ใน A:**
- `test_title` = `SonarQube` (แยก Test จาก Semgrep/Trivy/Gitleaks ใน Engagement เดียวกัน)
- `close_old_findings` ยังคงเป็น test scope (`close_old_findings_product_scope = false`) จึงไม่ปิด Findings ของเครื่องมือตัวอื่น
- `unique_id_from_tool` ใช้ `key` ของ issue/hotspot ใน SonarQube เพื่อให้ dedupe ข้ามการสแกนซ้ำได้

---

## ขอบเขตงาน (Scope) — ภายใต้แนวทาง A

### 1. Report Summary (`packages/report-summary`) — TDD
- กำหนด `defectDojoScanType` ให้ `sonarqube-issues.json` (ไม่เป็นค่าว่างอีกต่อไป)
- เพิ่ม emitter ที่แปลง issues + hotspots เป็น JSON ของ Generic Findings Import (ฟังก์ชันบริสุทธิ์ มี unit tests ก่อนเขียนโค้ดจริง)
- map severity: `BLOCKER` / `CRITICAL` → Critical, `MAJOR` → High, `MINOR` → Medium/Low, `INFO` → Info; hotspot ใช้ `vulnerabilityProbability`
- ส่งเฉพาะฟิลด์ที่จำเป็น (rule, message, component, line, type, severity, key) **ห้าม** ใส่ token, URL ที่มี credential หรือ code snippet

### 2. Worker (`apps/worker/src/artifacts.ts`)
- เขียนไฟล์ผลลัพธ์ชื่อ `sonarqube-dojo-generic.json` ลงใน artifacts dir ของ scan แล้วเพิ่มเข้า `dojoItems` (ไม่ต้องแก้ DB schema และไม่ต้อง migration)
- ทุก Artifact ที่ถูกสร้างขึ้นใหม่ต้องผ่านการ check path/symlink เดิม (ไม่เปิดช่อง path traversal)

### 3. Pipeline และ Retry
- เมื่อ DefectDojo เปิดใช้งานอยู่แล้ว ผลจาก SonarQube จะถูกส่งอัตโนมัติพร้อมกับเครื่องมืออื่น
- `retry-dojo` ต้องส่งไฟล์ที่สร้างใหม่ได้โดยไม่ต้องสแกนซ้ำ

### 4. เอกสารคู่มือ
- อัปเดต `apps/web/content/USER_GUIDE.md` ให้ระบุว่า SonarQube ส่งเข้า DefectDojo อัตโนมัติเมื่อมี Job `sonarqube-export` และ DefectDojo เปิดอยู่ พร้อมชื่อ Test/Engagement ที่จะเห็นใน DefectDojo

---

## เกณฑ์การตรวจรับ (Acceptance Criteria)
- [ ] `sonarqube-issues.json` ถูกส่งเข้า DefectDojo อัตโนมัติ โดยปรากฏเป็น Test ชื่อ `SonarQube` ใน Engagement ของ branch นั้น
- [ ] สแกนซ้ำ repo เดิม Findings ไม่ซ้ำ (dedupe ทำงาน) และ Findings ที่หายไปถูกปิดเฉพาะ Test ของ SonarQube
- [ ] Findings ของ Semgrep / Trivy / Gitleaks ใน Product เดียวกันไม่ถูกปิดจากการ import ของ SonarQube
- [ ] `retry-dojo` ส่งผล SonarQube ซ้ำได้ โดยไม่ต้องสแกนใหม่
- [ ] ไม่มี `SONAR_TOKEN` หรือ credential ใดปรากฏในไฟล์ที่ส่ง, ใน Log, หรือใน Artifact (ตรวจด้วยการค้นหาค่า Token จริง)
- [ ] Unit tests สำหรับ emitter และ severity mapping ผ่าน (TDD) และ `npm test` / `npm run typecheck` ผ่าน 0 errors
- [ ] rebuild `worker` ด้วย Docker Compose แล้วทดสอบ E2E จริงผ่าน `dev-sonar` + `dev-dojo`
- [ ] Hardening ของ Job Container และ `egress-proxy` ไม่เปลี่ยน
- [ ] อัปเดต `apps/web/content/USER_GUIDE.md` เรียบร้อย

---

## ประเด็นที่ต้องตัดสินใจก่อนเริ่ม (Open Questions)
1. ~~ยืนยันแนวทาง A หรือ B~~ → **ตัดสินแล้ว: A**
2. รวม **Security Hotspots** เข้า Test เดียวกับ Issues หรือไม่ → ใช้ค่าแนะนำ (รวม) หากผู้ใช้ไม่ระบุเป็นอย่างอื่น
3. เวอร์ชัน DefectDojo ที่ใช้ใน `dev-dojo` รองรับ Generic Findings Import และ field ที่จะส่ง — ต้องตรวจด้วย API จริงก่อนเริ่มเขียนโค้ด

---

## ผลการทดสอบ (Verification)
- ยังไม่ได้ทดสอบ (รอเริ่มงาน)
