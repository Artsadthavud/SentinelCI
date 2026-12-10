# Issue 008: ดาวน์โหลดรายงานระดับ Engagement หลายรูปแบบ (CSV / Excel / HTML / PDF / JSON) จาก SentinelCI

- **สถานะ:** เสร็จแล้ว (Done) — ปิดงานตามขอบเขตที่ผู้ใช้เลือก (**HTML + PDF + CSV**; ไม่ทำ Excel / JSON)
- **ความคืบหน้า:**
  - [x] Backend: `GET /api/scans/:id/engagement-report?format=html|pdf&activeOnly=true|false` (`apps/api/src/routes/engagement-report.ts`) + service `apps/api/src/services/engagement-report.ts` (ดึง Engagement/Tests/Findings จาก DefectDojo API v2 พร้อม pagination, escape HTML, PDF ด้วย `pdfkit`)
  - [x] UI: ปุ่ม **Report HTML** / **Report PDF** บน `/scans/[id]` (แสดงเมื่อมี `defectdojoEngagementUrl`)
  - [x] Unit Tests (`engagement-report.test.ts`) + คู่มือ `/guide` หัวข้อ 5.4
  - [x] CSV (`format=csv`, BOM UTF-8, CRLF, ป้องกัน CSV Injection, unit tests 5 เคส) + ปุ่ม **Report CSV** + คู่มือ `/guide`
  - [x] ทดสอบ E2E กับ DefectDojo จริง (Engagement 6, 61 findings): CSV 61 แถวตรงกับ `Total Findings` ของ HTML, โครงสร้าง 15 คอลัมน์สม่ำเสมอ, กดปุ่มในเบราว์เซอร์ได้ไฟล์ และตรวจ layout ~375px แล้ว
  - ~~Excel (`.xlsx`) / JSON~~ *(ผู้ใช้ยกเลิก — ไม่ต้องการ)*
- **ขนาดงาน:** **M**
- **คาดการณ์เวลา:** 1–2 sessions (ขึ้นอยู่กับรูปแบบ PDF ว่าจะใช้ server-side generator หรือ standalone HTML + print-to-PDF และต้องทดสอบกับ DefectDojo จริง)
- **สิ่งที่อาจทำให้งานยืด:**
  - การเลือกไลบรารีสร้าง PDF บน Node 22 Alpine ใน Docker (`pdfkit` vs `playwright`/headless browser ซึ่งเพิ่มขนาด image)
  - การจัดการ pagination ของ DefectDojo API กรณี Engagement มี Findings จำนวนมาก (หลายร้อย–หลายพันรายการ)
  - การออกแบบหน้าตาและ mockup ของปุ่ม/เมนู Download Report ในหน้า `/scans/[id]` และ `/projects/[id]`

---

## บริบทและเหตุผล
ปัจจุบัน SentinelCI ส่งผลสแกนไปยัง DefectDojo โดยแยก **Engagement ตาม Branch** อยู่แล้ว (`CI/CD - <branch>`) และบันทึก `defectdojoEngagementUrl` ไว้ในตาราง `scans` ผู้ใช้ต้องการกดดาวน์โหลดรายงานระดับ Engagement ได้หลายรูปแบบโดยตรงจากหน้าเว็บ SentinelCI โดยไม่ต้องสลับไปกดสร้างรายงานเองใน DefectDojo

---

## ขอบเขตงาน (Scope)
1. **Backend API (`apps/api`)**
   - เพิ่ม endpoint สำหรับดึงข้อมูลระดับ Engagement จาก DefectDojo API v2 (`/api/v2/engagements/{id}/`, `/api/v2/tests/?engagement={id}`, `/api/v2/findings/?test__engagement={id}`) พร้อมรองรับ pagination และ filter พื้นฐาน (เช่น `active=true`, `severity`, `includeMitigated`)
   - แกะ `engagementId` จาก `scans.defectdojoEngagementUrl` (ตรวจสิทธิ์การเข้าถึงและป้องกัน SSRF โดยใช้ค่า DefectDojo URL + API Token ที่ถอดรหัสจาก Settings ของระบบเท่านั้น)
   - สร้างตัวส่งออกรายงาน (Report Exporter) รองรับหลายรูปแบบ:
     - **CSV** — ตารางรายการ Findings พร้อมใช้งานใน Excel/Sheets
     - **Excel (`.xlsx`)** — แยกชีต Summary + Findings พร้อมจัดรูปแบบเบื้องต้น
     - **HTML** — ไฟล์เดียวเปิดออฟไลน์ได้ มี Executive Summary, กราฟ/ตารางสรุปตาม Severity และรายละเอียด Findings
     - **PDF** — เอกสารพร้อมส่งผู้บริหาร/Audit (ตัดสินใจแนวทางตอนเริ่มทำ: `pdfkit` หรือ HTML-to-PDF)
     - **JSON** — ข้อมูลโครงสร้างครบสำหรับนำไปต่อยอดอัตโนมัติ
   - เพิ่ม endpoint เช่น `GET /api/scans/:id/engagement-report?format=csv|xlsx|html|pdf|json` ส่งไฟล์กลับพร้อม `Content-Disposition: attachment`

2. **Frontend UI (`apps/web`)**
   - เพิ่มปุ่ม/เมนู **Download Report** (เลือก format + ตัวเลือกกรองเบื้องต้น เช่น เฉพาะ Active Findings) บนหน้า `/scans/[id]` (แสดงเมื่อมี `defectdojoEngagementUrl`) และพิจารณาเพิ่มในหน้า `/projects/[id]` สำหรับแต่ละ branch/engagement
   - แสดงสถานะกำลังสร้างไฟล์ (loading) และ error message ที่ชัดเจนกรณีเชื่อมต่อ DefectDojo ไม่ได้หรือยังไม่มีข้อมูล
   - รองรับ responsive ทั้ง desktop และมือถือ (~375px)

3. **ความปลอดภัยและคุณภาพ**
   - ห้ามรั่วไหล `DEFECTDOJO_API_TOKEN` ใน log หรือ response
   - ป้องกัน CSV/Excel formula injection (escape ค่าที่ขึ้นต้นด้วย `=`, `+`, `-`, `@`)
   - ป้องกัน XSS ในรายงาน HTML (escape ทุกฟิลด์จาก Findings)
   - เขียน Unit Tests สำหรับ parser/formatter และตัวป้องกัน formula injection / XSS

4. **เอกสาร**
   - อัปเดต `apps/web/content/USER_GUIDE.md` อธิบายวิธีดาวน์โหลดรายงานระดับ Engagement และรูปแบบไฟล์ที่รองรับ

---

## แนวทางที่ต้องตัดสินใจตอนเริ่มทำ (ใน session ใหม่)
1. **วิธีสร้าง PDF:** ใช้ `pdfkit` (เบา, ไม่เพิ่มขนาด Docker image, คุม layout ง่าย) หรือใช้ HTML report + ปุ่ม Print/Save as PDF / headless browser
2. **ตำแหน่งปุ่มใน UI:** วางเฉพาะหน้า `/scans/[id]` ข้างปุ่ม Open DefectDojo หรือวางเพิ่มในหน้า `/projects/[id]` แยกตาม Branch ด้วย (ทำ mockup ให้เลือกก่อน implement)
