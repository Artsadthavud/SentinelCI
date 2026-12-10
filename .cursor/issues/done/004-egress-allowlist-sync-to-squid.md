# Issue 004: ซิงก์ Egress Allowlist จากหน้า `/settings` ไปยัง `egress-proxy` (Squid) อัตโนมัติ

- **สถานะ:** เปิด (Open)
- **ขนาดงาน:** **M** (คาดว่าจะเสร็จภายใน 1 session + รอทดสอบ reload Squid จริงผ่าน Docker Compose)
- **สิ่งที่อาจทำให้งานยืด:**
  - การออกแบบกลไก reload Squid (`squid -k reconfigure` หรือ shared config file + watcher) โดยไม่เพิ่มสิทธิ์อันตรายให้ `api`/`worker` และไม่เปิดช่องให้ฉีด Squid config injection จาก input ของ Admin
  - การตรวจสอบความถูกต้องของโดเมน (domain validation + ห้ามใส่ IP/CIDR ภายใน RFC1918 หรือ wildcard `*` ที่เปิดหมด)

---

## บริบทและปัญหา (Context)
- ปัจจุบัน Admin สามารถเพิ่ม/ลบรายการ **Egress Allowlist** ได้ในหน้า `/settings` ซึ่งบันทึกลงตาราง `system_policies.egress_allowlist` ใน PostgreSQL
- แต่ตัว `egress-proxy` (Squid) อ่านรายการ `allowed_domains` จากไฟล์ static `infra/egress-proxy/squid.conf` เพียงอย่างเดียว ไม่ได้ซิงก์กับค่าใน DB ทำให้การแก้ Egress Allowlist ผ่าน UI ไม่มีผลจริงจนกว่าจะแก้ไฟล์ `squid.conf` และ restart container เอง

---

## ขอบเขตงาน (Scope)

### 1. Domain Validation & Safe File Generation
- เขียนฟังก์ชัน validate รายการโดเมน (TDD):
  - อนุญาตเฉพาะรูปแบบ hostname/domain ที่ถูกต้อง (เช่น `mirror.gcr.io`, `.semgrep.dev`)
  - ปฏิเสธ newline, whitespace, Squid directive injection, IP address, `localhost`, wildcard เปลือย (`*`, `.`)
- เขียนรายการโดเมนลงไฟล์แยก เช่น `allowed-domains.txt` ใน shared volume (mount เป็น `:rw` ที่ `api` และ `:ro` ที่ `egress-proxy`)
- ปรับ `infra/egress-proxy/squid.conf` ให้อ่าน `acl allowed_domains dstdomain "/etc/squid/dynamic/allowed-domains.txt"` โดยยังคงกฎบล็อก `rfc1918`, `cloud_metadata` และ `deny all` ไว้ครบถ้วน

### 2. กลไก Reload Squid อย่างปลอดภัย
- เพิ่ม lightweight watcher ใน container `egress-proxy` (หรือ entrypoint script ที่คอยเช็ก mtime/hash ของ `allowed-domains.txt` ทุก 3–5 วินาทีแล้วรัน `squid -k reconfigure`) เพื่อให้ `api` ไม่ต้องมีสิทธิ์ Docker socket หรือ exec เข้า `egress-proxy`
- ตอน `api` start ให้ซิงก์ค่าจาก `system_policies.egress_allowlist` ลงไฟล์ `allowed-domains.txt` ทันที (fallback เป็นค่าเริ่มต้นถ้ายังไม่มีใน DB)

### 3. UI & Documentation
- แสดงข้อความ/สถานะในหน้า `/settings` ให้ชัดเจนว่า Egress Allowlist จะมีผลกับ `egress-proxy` ภายในไม่กี่วินาทีหลังกดบันทึก
- อัปเดต `apps/web/content/USER_GUIDE.md`

---

## เกณฑ์การตรวจรับ (Acceptance Criteria)
- [ ] แก้ไข Egress Allowlist ในหน้า `/settings` แล้วมีผลจริงกับ `egress-proxy` ภายใน ~5 วินาทีโดยไม่ต้อง restart container เอง
- [ ] มี Unit tests สำหรับ domain validator (กัน injection, IP, wildcard เปิดหมด, whitespace/newline)
- [ ] กฎความปลอดภัยเดิมใน `squid.conf` (`rfc1918`, `cloud_metadata`, `Safe_ports`, `deny all`) ยังคงอยู่ครบ
- [ ] `npm test` และ `npm run typecheck` ผ่าน 0 errors, rebuild Docker และทดสอบเชื่อมต่อจริงผ่าน `egress-proxy`
- [ ] อัปเดต `apps/web/content/USER_GUIDE.md` เรียบร้อย
