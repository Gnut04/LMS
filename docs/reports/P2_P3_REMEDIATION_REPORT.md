# BÁO CÁO NGHIỆM THU ĐỢT 3: P2 – MAJOR, P3 – MINOR & PRODUCTION HARDENING

**Ngày báo cáo:** 2026-12-07  
**Repository:** `github.com/Gnut04/LMS`  
**Cơ sở dữ liệu kiểm thử:** `lms_test` (cô lập hoàn toàn qua `globalSetup.ts`, không tác động tới `lms_dev` hay Production)

---

## 1. Executive Summary

- **Tổng số Finding trong phạm vi Đợt 3:** `8` (`PERF-01`, `STOR-01`, `PERF-02`, `OPS-02`, `FE-01`, `SEC-06`, `OBS-01`, `TEST-01`) + Rà soát tồn đọng Đợt 2 (`OPS-01`, `Redis Rate Limit`).
- **Số Finding PASS:** `7 / 8` (`PERF-01`, `STOR-01`, `PERF-02`, `OPS-02`, `FE-01`, `SEC-06`, `OBS-01`)
- **Số Finding PARTIAL PASS:** `1 / 8` (`TEST-01` — `--detectOpenHandles` không ghi nhận handle treo và các suite đơn lẻ thoát code `0`, nhưng toàn bộ 26 suites khi chạy gộp không có `--forceExit` vẫn trả exit code `1`)
- **Số Finding NOT VERIFIED (Hạ tầng bên ngoài):** `2` (`OPS-01` Docker/Backup-Restore & `Redis-backed Rate Limiting` chưa thể chạy thực tế do máy phát triển Windows không cài Docker, Redis, `mongodump`, `mongorestore`)
- **Kết luận Đợt 3:** **PARTIAL PASS** (Đạt toàn bộ tiêu chuẩn code, bảo mật ứng dụng, tối ưu hiệu năng/bundle và kiểm thử hồi quy P0/P1/P2/P3; còn 2 hạng mục hạ tầng cần nghiệm thu trên Staging Linux trước Go-Live).

---

## 2. Chi tiết từng Finding

### 2.1. `[PERF-01]` Giới hạn JSON Body & Tối ưu Upload — **PASS**
- **Nguyên nhân gốc:** `app.ts` đặt `express.json({ limit: '100mb' })` và `express.urlencoded({ limit: '100mb' })` cho toàn API; Multer chỉ giới hạn chung `100MB` không phân loại theo nhóm tài nguyên.
- **File đã chỉnh sửa / tạo mới:** `backend/src/app.ts`, `backend/src/middlewares/error.middleware.ts`, `backend/src/modules/upload/upload.route.ts`, `backend/src/modules/upload/upload.controller.ts`, `backend/src/utils/fileSignature.ts` (mới).
- **Giải pháp:** Giảm `express.json` & `urlencoded` xuống `2mb`, trả `413 PAYLOAD_TOO_LARGE` chuẩn hóa khi vượt ngưỡng; giới hạn Multer `files: 1`; áp dụng hạn mức riêng theo thư mục (`avatar`/`thumbnail`: `5MB`, `image`: `10MB`, `document`: `20MB`, `video`/`media`: `100MB`) và dùng tên file UUID ngẫu nhiên.
- **Test & Bằng chứng:** `[PERF-01]` trong `p2P3Hardening.integration.test.ts` (payload > 2MB trả `413`) và `fileSignature.test.ts` (avatar > 5MB trả `413`) — **PASS**.

### 2.2. `[STOR-01]` Loại bỏ Local Storage Fallback không an toàn trên Production — **PASS**
- **Nguyên nhân gốc:** `uploadBufferToR2` trong `backend/src/utils/s3.ts` âm thầm fallback xuống thư mục `uploads/` cục bộ kể cả khi `NODE_ENV=production`.
- **File đã chỉnh sửa:** `backend/src/utils/s3.ts`.
- **Giải pháp:** Khi `process.env.NODE_ENV === 'production'`, nếu thiếu R2 credential hoặc `s3Client.send` thất bại sẽ ném lỗi ngay (`fail-closed`), tuyệt đối không ghi xuống local disk; chỉ cho phép local fallback ở `development`/`test`.
- **Test & Bằng chứng:** `[STOR-01]` trong `p2P3Hardening.integration.test.ts` — **PASS**.

### 2.3. `[SEC-06]` Chống NoSQL Injection & MIME Spoofing — **PASS**
- **Nguyên nhân gốc:** Chưa có middleware lọc operator MongoDB (`$ne`, `$gt`, `$where`) và `UploadController.uploadFile` chưa kiểm tra magic bytes thực tế của file tải lên.
- **File đã chỉnh sửa / tạo mới:** `backend/src/middleware/sanitize.middleware.ts` (mới), `backend/src/utils/fileSignature.ts` (mới), `backend/src/app.ts`, `backend/src/modules/courses/course.service.ts` (`typeof q === 'string'`).
- **Giải pháp:** Gắn `noSqlSanitize` làm sạch đệ quy khóa `$` và `.` trên `req.body`, `req.query`, `req.params`; bổ sung `validateUploadedFile` kiểm tra magic bytes cho JPEG/PNG/GIF/WebP/PDF/MP4/WebM/MP3/ZIP/DOCX/HLS và chặn tuyệt đối `.svg`, `.html`, `.js`, `.exe`.
- **Test & Bằng chứng:** `[SEC-06]` trong `p2P3Hardening.integration.test.ts` & `fileSignature.test.ts` — **PASS**.

### 2.4. `[PERF-02]` Tối ưu Pending Orders & Order Search — **PASS**
- **Nguyên nhân gốc:** `OrderService.handleIpn` thực hiện `Order.find({ status: 'pending' }).sort({ createdAt: -1 })` nạp toàn bộ đơn hàng chờ vào RAM rồi `.find()` tuyến tính trong JS.
- **File đã chỉnh sửa:** `backend/src/modules/orders/order.model.ts`, `backend/src/modules/orders/order.service.ts`.
- **Giải pháp:** Bổ sung trường `orderCode` (8 ký tự hex cuối viết hoa, tự điền ở `pre('validate')`) cùng compound index `{ orderCode: 1, status: 1 }` và `{ status: 1, createdAt: -1 }`. `handleIpn` tra cứu trực tiếp $O(1)$ qua index `orderCode`, chỉ giữ fallback giới hạn 50 bản ghi cho đơn cũ chưa có `orderCode`.
- **Test & Bằng chứng:** `[PERF-02]` trong `p2P3Hardening.integration.test.ts` xác minh `Order.collection.indexes()` có `orderCode_1_status_1` và IPN tra cứu thành công qua `orderCode` — **PASS**.

### 2.5. `[OPS-02]` Tách Liveness/Readiness Healthcheck & Graceful Shutdown — **PASS**
- **Nguyên nhân gốc:** `/health` luôn trả `200` không kiểm tra trạng thái MongoDB; `database.ts` tự bắt `SIGINT`/`SIGTERM` và thoát ngay mà không đóng HTTP server.
- **File đã chỉnh sửa:** `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/database.ts`, `docker/Dockerfile.api`, `docker-compose.prod.yml`.
- **Giải pháp:** Tách `/health` & `/health/live` (liveness `200`) và `/health/ready` (readiness kiểm tra `mongoose.connection.readyState === 1 && !serverShuttingDown`, trả `503` khi mất DB hoặc đang drain); hợp nhất `shutdown()` tại `server.ts` với timeout `10s`, đóng `activeServer.close()` trước khi `disconnectDatabase()`.
- **Test & Bằng chứng:** `[OPS-02 & OBS-01]` trong `p2P3Hardening.integration.test.ts` & `health.test.ts` — **PASS**.

### 2.6. `[FE-01]` Frontend Bundle Splitting, Error Boundary & In-Memory Token — **PASS**
- **Nguyên nhân gốc:** `App.tsx` import đồng bộ toàn bộ 25+ trang tạo chunk `1,411.65 kB`; thiếu `ErrorBoundary`; `auth.store.ts` lưu `accessToken` xuống `localStorage`; `api.ts` dùng `alert()` chặn UI.
- **File đã chỉnh sửa / tạo mới:** `frontend/src/components/ErrorBoundary.tsx` (mới), `frontend/src/App.tsx`, `frontend/src/store/auth.store.ts`, `frontend/src/components/AuthSync.tsx`, `frontend/src/services/api.ts`.
- **Giải pháp:** Lazy-load các route Admin/Instructor/Player/Explore/Checkout bằng `React.lazy` + `Suspense`; bọc ứng dụng trong `ErrorBoundary`; dùng `partialize` chỉ lưu `user` và `isAuthenticated` (giữ `accessToken` hoàn toàn trong RAM, `AuthSync` tự khôi phục qua HttpOnly `refreshToken` cookie khi F5); thay `alert()` bằng `useToastStore`.
- **Đo lường Bundle trước vs. sau:**
  - **Trước Đợt 3:** Entry chunk `index-BU4B_LpQ.js` = **`1,411.65 kB`** (`404.75 kB` gzip)
  - **Sau Đợt 3:** Entry chunk `index-DALxSfcH.js` = **`383.33 kB`** (`116.64 kB` gzip) — **giảm 72.8%** (`-1,028.32 kB`); `CoursePlayer` tách riêng `628.38 kB` chỉ tải khi học bài.

### 2.7. `[OBS-01]` Request ID Correlation & Structured Logging — **PASS**
- **Nguyên nhân gốc:** Chưa có middleware sinh/kiểm tra `X-Request-Id` và truyền qua các tầng Service vào Winston log.
- **File đã chỉnh sửa / tạo mới:** `backend/src/utils/requestContext.ts` (mới), `backend/src/middleware/requestId.middleware.ts` (mới), `backend/src/utils/logger.ts`, `backend/src/app.ts`.
- **Giải pháp:** Dùng `AsyncLocalStorage` lưu `requestId` (chỉ nhận header hợp lệ `^[a-zA-Z0-9_-]{8,64}$`, còn lại tự sinh `crypto.randomUUID()`), trả về header `X-Request-Id` và tự động gắn `requestId` vào mọi log Winston.
- **Test & Bằng chứng:** `[OPS-02 & OBS-01]` trong `p2P3Hardening.integration.test.ts` + output log thực tế có `"requestId": "..."` — **PASS**.

### 2.8. `[TEST-01]` Jest Open Handles — **PARTIAL PASS**
- **Kết quả kiểm tra:** Đã chạy `npm --prefix backend run test:coverage -- --runInBand --detectOpenHandles` (26/26 suites, 90/90 tests PASS trong 44.1s, **không in ra open handle nào**) và các suite đơn lẻ (`health.test.ts`, `s3Storage.test.ts`, `auth.integration.test.ts`) thoát với **Exit code `0`** không cần `--forceExit`. Tuy nhiên khi chạy gộp cả 26 suites kèm coverage mà không có `--forceExit`, tiến trình vẫn trả Exit code `1` (chỉ thoát `0` khi kèm `--forceExit`). Cần tiếp tục điều tra thêm ở môi trường CI Linux.

---

## 3. Danh sách file thay đổi trong Đợt 3

- **Backend Source:** `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/database.ts`, `backend/src/utils/s3.ts`, `backend/src/utils/logger.ts`, `backend/src/utils/fileSignature.ts`, `backend/src/utils/requestContext.ts`, `backend/src/modules/courses/course.service.ts`, `backend/src/modules/orders/order.service.ts`, `backend/src/modules/upload/upload.route.ts`, `backend/src/modules/upload/upload.controller.ts`.
- **Middleware:** `backend/src/middleware/sanitize.middleware.ts`, `backend/src/middleware/requestId.middleware.ts`, `backend/src/middlewares/error.middleware.ts`.
- **Models:** `backend/src/modules/orders/order.model.ts`.
- **Frontend Source:** `frontend/src/App.tsx`, `frontend/src/components/ErrorBoundary.tsx`, `frontend/src/components/AuthSync.tsx`, `frontend/src/store/auth.store.ts`, `frontend/src/services/api.ts`.
- **Docker:** `docker/Dockerfile.api`, `docker-compose.prod.yml` (trỏ `HEALTHCHECK` tới `/health/ready`).
- **Tests:** `backend/tests/unit/fileSignature.test.ts`, `backend/tests/integration/p2P3Hardening.integration.test.ts`, `backend/tests/integration/upload.integration.test.ts`.
- **Documentation:** `docs/reports/P2_P3_REMEDIATION_REPORT.md`.

---

## 4. Kết quả kiểm thử & Coverage (Sau chỉnh sửa cuối cùng)

| Kiểm tra | Kết quả | Bằng chứng |
|---|---|---|
| **Backend Typecheck** | **PASS** | `npm --prefix backend run typecheck` → Exit code `0` |
| **Backend Build** | **PASS** | `npm --prefix backend run build` → Exit code `0` |
| **Frontend Build** | **PASS** | `npm --prefix frontend run build` → Exit code `0` (`index` chunk `383.33 kB`) |
| **Backend Test Suites** | **PASS** | `26 passed, 26 total` suites \| `90 passed, 90 total` tests (`0` failed, `0` skipped) |
| **Coverage (Đợt 2 → Đợt 3)** | **PASS** | `Stmts: 80.51% → 81.13%` \| `Branches: 61.34% → 63.06%` \| `Funcs: 83.42% → 84.29%` \| `Lines: 81.87% → 82.45%` |
| **Regression P0 & P1** | **PASS** | `p0PaymentSecurity` (3/3), `p1SecurityAndConcurrency` (5/5), `auth` (5/5) PASS |
| **Docker Build / Backup-Restore / Redis** | **NOT VERIFIED** | Máy Windows hiện tại thiếu `docker`, `redis`, `mongodump`, `mongorestore` |

---

## 5. Đánh giá Go-Live (Go-Live Assessment)

- **Code & Application Security (P0, P1, P2, P3):** Đã xử lý triệt để toàn bộ lỗ hổng bảo mật cấp ứng dụng (OTP exposure, Mock payment, VietQR auto-approve, IPN amount reconciliation, Rate limit, OTP hashing/lockout/anti-enumeration, Quiz IDOR, Media Secret, Payout double-spend, JSON/Upload limits, MIME spoofing, NoSQL sanitization, In-memory access token, Request ID).
- **Điều kiện còn lại bắt buộc trước Go-Live:**
  1. **Staging Infrastructure Verification (`OPS-01`):** Chạy `docker compose -f docker-compose.prod.yml up -d --build`, khởi tạo Replica Set `rs0`, cấu hình Reverse Proxy HTTPS và diễn tập Backup/Restore Drill trên máy chủ Linux thực tế.
  2. **Distributed Rate Limit (Nếu chạy `>= 2` instances):** Bổ sung Redis (`REDIS_URL` + `rate-limit-redis`) thay cho MemoryStore mặc định.
  3. **Load & Browser E2E Test:** Chạy benchmark k6/Artillery và kiểm thử E2E luồng Frontend trên Staging.
