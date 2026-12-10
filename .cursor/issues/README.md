# Issue Queue — SentinelCI

สถานะของงานยึดตามตำแหน่งโฟลเดอร์:
- **ราก (`.cursor/issues/`)** — คิวเปิดที่พร้อมหยิบมาทำ
- **`parked/`** — จอดไว้ชั่วคราว (ยังไม่ทำ / รอเงื่อนไข)
- **`done/`** — ทำเสร็จ ผ่านการตรวจสอบ และ merge แล้ว (เก็บประวัติ ห้ามลบ)

## คิวเปิด (Open)
| ข้อ | หัวข้อ | ขนาด | สถานะ |
|---|---|---|---|
| [002](./002-project-grouping-by-git-url.md) | Projects จัดกลุ่มการสแกนตาม Git URL (แนวทาง A + อนุมัติ schema แล้ว) | M | พร้อมทำ — เปิดแชทใหม่ `@` ไฟล์นี้ |

## จอดไว้ (Parked)
| ข้อ | หัวข้อ | เหตุผล |
|---|---|---|
| — | *(ว่าง)* | — |

## เสร็จแล้ว (Done)
| ข้อ | หัวข้อ | หมายเหตุ |
|---|---|---|
| [001](./done/001-credentials-vault-ux-and-lifecycle.md) | ปรับปรุง Credentials Vault UX, Validation, Rotate และ Lifecycle | เพิ่ม Dynamic Form Modal, Rotate, Test Connection, Usage Check, Metadata & Expiration |
| — | MVP Foundation (Tasks 1–7 + Docker + `/guide`) | วางโครงสร้างและรันบน Docker เรียบร้อยแล้ว |
