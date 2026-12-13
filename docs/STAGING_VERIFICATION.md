# BÁO CÁO XÁC MINH STAGING & MÔI TRƯỜNG TRIỂN KHAI

**Ngày cập nhật:** 2026-12-07  
**Commit Hash:** `ff9f685` (kèm các thay đổi Đợt 1–4 chưa commit)  
**Trạng thái Staging Linux:** **NOT VERIFIED** (Chưa có máy chủ Staging Linux / Docker / Redis / Payment Sandbox trên môi trường phát triển Windows hiện tại)

---

## 1. Thông tin Môi trường & Topology mục tiêu
- **Runtime:** Node.js `v24.11.1` (Docker base `node:20-alpine`), Nginx `1.27-alpine`, MongoDB `8.0`
- **Topology trong `docker-compose.prod.yml`:**
  - `web`: Nginx phục vụ static Vite bundle (`index` entry `383.33 kB`), SPA fallback `try_files`, proxy `/api/` về `api:3000`.
  - `api`: Express/TypeScript non-root (`node`), healthcheck `/health/ready`, graceful shutdown drain HTTP trước khi đóng DB.
  - `mongo`: MongoDB `8.0` Replica Set 1 node (`rs0`) để hỗ trợ Transaction trên single-host (không phải HA; cần Atlas hoặc 3-node RS cho HA).
  - `redis`: Chưa gắn vào `docker-compose.prod.yml` (cần bổ sung nếu scale `>= 2` backend instances cho Distributed Rate Limiting).

## 2. Kết quả kiểm chứng theo từng hạng mục

| Hạng mục | Trạng thái | Chi tiết thực tế |
|---|---|---|
| **Backend Typecheck & Build** | **PASS** | `npm --prefix backend run typecheck` & `build` thoát Exit code `0` |
| **Frontend Vite Production Build** | **PASS** | `npm --prefix frontend run build` thoát Exit code `0` (`index` `383.33 kB`, `CoursePlayer` `628.38 kB`) |
| **Docker Build / Compose Up / Non-root** | **NOT VERIFIED** | Máy Windows hiện tại không cài `docker` |
| **MongoDB Replica Set (`rs0`) Runtime** | **NOT VERIFIED** | Đã cấu hình trong `docker-compose.prod.yml`; chưa chạy container `mongo` trên Staging |
| **Backup & Restore Drill (`mongodump`/`mongorestore`)** | **NOT VERIFIED** | Máy Windows thiếu `mongodump`, `mongorestore` |
| **Distributed Redis Rate Limit (2+ instances)** | **NOT VERIFIED** | Máy Windows không cài `redis-server`; hiện dùng MemoryStore của `express-rate-limit` |
| **Browser E2E (Playwright)** | **NOT VERIFIED** | Chưa cài Playwright/Chromium; mới PASS Backend API E2E (`lms_full_journey.test.ts`) |
| **Load Test** | **PARTIAL (Local Baseline PASS / k6 Stress NOT VERIFIED)** | Local Node baseline trên `lms_test`: `/health/ready` `842.32 RPS` (`p95 63.09 ms`), `/api/v1/courses` `394.50 RPS` (`p95 54.38 ms`), `0` lỗi; `k6` (`scripts/lms_load.k6.js`) chưa chạy trên Staging |
| **Payment Sandbox (VNPay/MoMo/SePay)** | **NOT VERIFIED** | Chưa có credential Sandbox thật; mới PASS Signature Fixture & Mock IPN/Return tests |
| **HTTPS / TLS & Rollback Drill** | **NOT VERIFIED** | Chưa có domain & Nginx TLS Staging |
