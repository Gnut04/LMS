# BÁO CÁO NGHIỆM THU ĐỢT 2: KHẮC PHỤC LỖ HỔNG P1 – CRITICAL

**Ngày báo cáo:** 2026-12-07  
**Repository:** `github.com/Gnut04/LMS`  
**Cơ sở dữ liệu kiểm thử:** `lms_test` (cô lập hoàn toàn qua `globalSetup.ts`, không tác động tới `lms_dev` hay Production)

---

## 1. Executive Summary

- **Tổng số Finding P1 trong phạm vi Đợt 2:** `6` (`SEC-02`, `SEC-03`, `SEC-04`, `SEC-05`, `PAY-04`, `OPS-01`)
- **Số Finding đã PASS (đã kiểm chứng thực tế bằng code & test):** `5 / 6` (`SEC-02`, `SEC-03`, `SEC-04`, `SEC-05`, `PAY-04`)
- **Số Finding hoàn thiện artifact nhưng chưa thể kiểm chứng runtime do thiếu công cụ trên máy hiện tại:** `1 / 6` (`OPS-01` — thiếu `docker`, `mongodump`, `mongorestore` trên máy Windows)
- **Kết luận Đợt 2:** **PARTIAL PASS**
- **Đánh giá mức độ sẵn sàng Production sau Đợt 2:** Hệ thống đã loại bỏ toàn bộ rủi ro P0 và các lỗ hổng P1 về bảo mật ứng dụng/tài chính (`SEC-02..05`, `PAY-04`). Tuy nhiên **chưa sẵn sàng Go-Live** cho đến khi hoàn tất: (1) chạy kiểm chứng thực tế `OPS-01` (Docker build, Compose, Replica Set, Backup/Restore Drill) trên máy chủ Linux/CI có Docker & MongoDB Tools, và (2) xử lý các hạng mục `P2 - Major` ở Đợt 3.

---

## 2. Chi tiết từng Finding

### 2.1. `[SEC-02]` Triển khai Rate Limiting toàn hệ thống — **PASS**
- **Nguyên nhân gốc:** Mặc dù `RATE_LIMIT_WINDOW_MS` và `RATE_LIMIT_MAX_REQUESTS` đã có trong `env.ts`, `express-rate-limit` chưa được cấu hình và mount trong `app.ts` hay `auth.route.ts`.
- **File đã chỉnh sửa / tạo mới:**
  - `backend/src/middleware/rateLimit.middleware.ts` (mới)
  - `backend/src/app.ts`
  - `backend/src/modules/auth/auth.route.ts`
- **Thay đổi kỹ thuật & Cách khắc phục:**
  - Tạo `apiRateLimiter` bảo vệ `/api/v1` dùng `env.RATE_LIMIT_WINDOW_MS` & `env.RATE_LIMIT_MAX_REQUESTS`, trả về `429` theo cấu trúc chuẩn `{ success: false, error: { code, message } }`.
  - Tạo `authIpRateLimiter` (10 req / 15 phút / IP) và `authAccountRateLimiter` (8 req / 15 phút / `IP + HMAC(normalizedEmail)`) cho `/login`, `/register`, `/verify-email`, `/resend-verification-otp`, `/forgot-password`, `/reset-password`.
  - Hỗ trợ header `x-enable-rate-limit-test: true` để kiểm chứng trực tiếp bằng integration test trong `NODE_ENV=test` mà không làm cản trở các test suite khác.
- **Test đã bổ sung & Kết quả:** `[SEC-02]` trong `backend/tests/integration/p1SecurityAndConcurrency.integration.test.ts` — **PASS** (10 request hợp lệ đạt 200, request thứ 11 dù đổi `email` và dùng `X-Forwarded-For` vẫn bị chặn `429 AUTH_RATE_LIMIT_EXCEEDED`).
- **Lưu ý vận hành:** Mặc định dùng MemoryStore của `express-rate-limit`; nếu triển khai nhiều backend instance sau Load Balancer cần bổ sung Redis store (`REDIS_URL`).

### 2.2. `[SEC-03]` Bảo vệ OTP, giới hạn số lần thử & chống User Enumeration — **PASS**
- **Nguyên nhân gốc:** OTP 6 chữ số được lưu plaintext trong MongoDB (`emailVerificationToken`, `passwordResetToken`), không giới hạn số lần nhập sai, và `resendVerificationOtp` / `forgotPassword` trả về `404` khi email không tồn tại.
- **File đã chỉnh sửa:**
  - `backend/src/modules/users/user.model.ts` (thêm `otpAttempts`)
  - `backend/src/modules/auth/auth.service.ts`
  - `backend/tests/integration/auth.integration.test.ts`
- **Thay đổi kỹ thuật & Cách khắc phục:**
  - Hash OTP bằng HMAC-SHA256 (`OTP_HASH_SECRET`) trước khi lưu DB; xác thực bằng `crypto.timingSafeEqual`.
  - Giới hạn tối đa 5 lần nhập sai bằng atomic `$inc: { otpAttempts: 1 }` trên `findOneAndUpdate`; vượt 5 lần lập tức xóa token (`null`), và tiêu thụ token nguyên tử (`otpAttempts: { $lt: 5 }`) để chặn race condition đồng thời.
  - Chuẩn hóa response `200 OK` trung tính cho `forgotPassword` và `resendVerificationOtp` bất kể email tồn tại hay không.
- **Test đã bổ sung & Kết quả:** `auth.integration.test.ts` (OTP trong DB dài 64 ký tự hex ≠ plaintext, gửi lại OTP vô hiệu hóa OTP cũ, email không tồn tại trả `200` trung tính) và `[SEC-03]` trong `p1SecurityAndConcurrency.integration.test.ts` (bắn 5 request sai đồng thời → OTP thật bị vô hiệu hóa ở lần thứ 6) — **PASS**.

### 2.3. `[SEC-04]` Khắc phục IDOR và phân quyền Quiz API — **PASS**
- **Nguyên nhân gốc:** `QuizController.getQuiz` chỉ kiểm tra `role === 'instructor'`, cho phép giảng viên khóa học khác xem đáp án (`correctOption`/`explanation`) và học viên chưa ghi danh vẫn gọi được `GET /quizzes/lesson/:lessonId` (kèm side-effect tự tạo `Quiz` document). Ngoài ra `QuizService.saveQuiz` có đoạn `if (...)` kiểm tra quyền sở hữu bị bỏ trống.
- **File đã chỉnh sửa:**
  - `backend/src/modules/quizzes/quiz.service.ts`
  - `backend/src/modules/quizzes/quiz.controller.ts`
- **Thay đổi kỹ thuật & Cách khắc phục:**
  - Trong `QuizService.getQuizByLessonId`: kiểm tra `Lesson`, `Course`, và xác thực quyền (Admin/Super Admin, hoặc `course.instructorId === userId`, hoặc `Enrollment` hợp lệ, hoặc `lesson.isPreview`) **trước** khi đọc/tạo Quiz. Học viên & giảng viên khác luôn bị ẩn `correctOption`/`explanation`; học viên chưa ghi danh hoặc giảng viên khác nhận `403 Forbidden`.
  - Trong `QuizService.saveQuiz`: bắt buộc `isAdmin || course.instructorId.toString() === userId`, nếu sai ném `Errors.forbidden(...)`.
  - Chuyển lỗi về `next(error)` trong `QuizController` để `errorHandler` trả đúng HTTP status (`403`/`404`).
- **Test đã bổ sung & Kết quả:** `[SEC-04]` trong `p1SecurityAndConcurrency.integration.test.ts` — **PASS** (401 unauthenticated, 403 unenrolled student + DB không tạo Quiz, 403 other instructor GET/POST, 200 owner/admin full answers, 200 enrolled student ẩn đáp án).

### 2.4. `[SEC-05]` Loại bỏ Media Secret fallback & kiểm tra cấu hình Production — **PASS**
- **Nguyên nhân gốc:** `mediaToken.ts` chứa chuỗi fallback hardcoded `'lms_media_stream_secret_fallback_key_2026'` và fallback sang `JWT_ACCESS_SECRET`; `env.ts` chưa kiểm tra `MEDIA_STREAM_SECRET` và `OTP_HASH_SECRET` ở Production.
- **File đã chỉnh sửa:**
  - `backend/src/config/env.ts`
  - `backend/src/utils/mediaToken.ts`
  - `.env.example`
- **Thay đổi kỹ thuật & Cách khắc phục:**
  - Thêm `MEDIA_STREAM_SECRET`, `OTP_HASH_SECRET`, `REDIS_URL` vào `envSchema`; dùng `.superRefine()` bắt buộc `MEDIA_STREAM_SECRET` (>= 32 ký tự, không trùng chuỗi fallback cũ) và `OTP_HASH_SECRET` (>= 32 ký tự) khi `NODE_ENV === 'production'`.
  - Xóa chuỗi hardcoded fallback trong `mediaToken.ts`; ném lỗi ngay nếu thiếu `MEDIA_STREAM_SECRET` ở `production`.
- **Test đã bổ sung & Kết quả:** `[SEC-05]` trong `p1SecurityAndConcurrency.integration.test.ts` (chạy tiến trình Node độc lập với `NODE_ENV=production` và secret ngắn → tiến trình fail-fast exit non-zero) — **PASS**.

### 2.5. `[PAY-04]` Chống Race Condition / Double-Spend trong Payout — **PASS**
- **Nguyên nhân gốc:** `PayoutService.requestPayout` đọc `availableBalance` rồi mới gọi `Payout.create` mà không có khóa nguyên tử; `adminProcessPayout` kiểm tra `payout.status` trước rồi mới `save()`, dễ xảy ra double-spend khi gửi request đồng thời.
- **File đã chỉnh sửa / tạo mới:**
  - `backend/src/modules/payouts/instructorWallet.model.ts` (mới)
  - `backend/src/modules/payouts/payout.model.ts` (thêm `idempotencyKey` + unique sparse index `{ instructorId: 1, idempotencyKey: 1 }`)
  - `backend/src/modules/payouts/payout.service.ts`
  - `backend/src/modules/payouts/payout.controller.ts`
- **Thay đổi kỹ thuật & Cách khắc phục:**
  - Dùng `InstructorWallet` thực hiện giữ chỗ nguyên tử ở cấp document MongoDB (`findOneAndUpdate` với điều kiện `reservedBalance <= totalInstructorEarned - totalPaidOut - amount` và `$inc: { reservedBalance: amount }`); rollback nếu `Payout.create` lỗi.
  - Hỗ trợ `x-idempotency-key` / `idempotencyKey` chống tạo trùng payout khi retry.
  - `adminProcessPayout` dùng `Payout.findOneAndUpdate({ _id: payoutId, status: { $in: ['pending', 'approved'] } }, ...)` đảm bảo chuyển trạng thái và giải phóng `reservedBalance` đúng 1 lần.
- **Test đã bổ sung & Kết quả:** `[PAY-04]` trong `p1SecurityAndConcurrency.integration.test.ts` — **PASS** (5 request đồng thời rút 800,000 đ → chỉ 1 thành công & 4 bị từ chối; 2 Admin xử lý đồng thời → chỉ 1 thành công; 2 request trùng `idempotencyKey` → trả cùng 1 Payout).

### 2.6. `[OPS-01]` Hạ tầng triển khai Production & Backup/Restore — **Not Verified Runtime (Đã tạo đầy đủ artifact)**
- **File đã tạo mới:**
  - `docker/Dockerfile.api` (multi-stage build, non-root `node`, `HEALTHCHECK` `/health`)
  - `docker/Dockerfile.web` (multi-stage Vite build + `nginx:1.27-alpine`)
  - `docker/nginx.conf` (SPA `try_files`, `/api/` proxy, cache header `/assets/` vs `index.html`)
  - `docker-compose.prod.yml` (`mongo` `rs0`, `api`, `web`, healthcheck, persistent volumes, resource limits, `json-file` log rotation)
  - `scripts/backup-mongo.sh`, `scripts/restore-mongo.sh`
  - `docs/DEPLOYMENT.md` (chi tiết cấu hình, Replica Set, HTTPS, Backup/Restore Drill, Rollback)
- **Trạng thái kiểm chứng:** **Not Verified** tại môi trường máy Windows hiện tại vì không có `docker`, `mongodump`, `mongorestore`. Cần chạy xác minh thực tế bước Docker build, `docker compose up`, khởi tạo `rs0` và Restore Drill trên máy chủ Linux/CI trước khi Go-Live.

---

## 3. Danh sách file thay đổi

- **Backend Source:** `backend/src/app.ts`, `backend/src/config/env.ts`, `backend/src/utils/mediaToken.ts`, `backend/src/modules/auth/auth.route.ts`, `backend/src/modules/auth/auth.service.ts`, `backend/src/modules/quizzes/quiz.controller.ts`, `backend/src/modules/quizzes/quiz.service.ts`, `backend/src/modules/payouts/payout.controller.ts`, `backend/src/modules/payouts/payout.service.ts`.
- **Database Models:** `backend/src/modules/users/user.model.ts`, `backend/src/modules/payouts/payout.model.ts`, `backend/src/modules/payouts/instructorWallet.model.ts`.
- **Middleware:** `backend/src/middleware/rateLimit.middleware.ts`.
- **Configuration:** `.env.example`.
- **Docker & Scripts:** `docker/Dockerfile.api`, `docker/Dockerfile.web`, `docker/nginx.conf`, `docker-compose.prod.yml`, `scripts/backup-mongo.sh`, `scripts/restore-mongo.sh`.
- **Tests:** `backend/tests/integration/auth.integration.test.ts`, `backend/tests/integration/p1SecurityAndConcurrency.integration.test.ts`.
- **Documentation:** `docs/DEPLOYMENT.md`, `docs/reports/P1_REMEDIATION_REPORT.md`.

---

## 4. Kết quả kiểm thử (Sau lần chỉnh sửa cuối cùng)

| Kiểm tra | Kết quả | Bằng chứng / Ghi chú |
|---|---|---|
| **Backend Typecheck** | **PASS** | `npm --prefix backend run typecheck` → Exit code `0` |
| **Backend Build** | **PASS** | `npm --prefix backend run build` → Exit code `0` |
| **Frontend Build** | **PASS** | `npm --prefix frontend run build` → Exit code `0` (`vite build` 2067 modules) |
| **Backend Test Suites** | **PASS** | `24 passed, 24 total` suites \| `83 passed, 83 total` tests (`0` failed, `0` skipped) |
| **Coverage (Trước Đợt 2)** | — | `80.41%` Stmts \| `60.31%` Branches \| `82.36%` Funcs \| `81.75%` Lines |
| **Coverage (Sau Đợt 2)** | **PASS** | `80.51%` Stmts \| `61.34%` Branches \| `83.42%` Funcs \| `81.87%` Lines (Exit code `0` với `--forceExit`) |
| **Regression P0** | **PASS** | `p0PaymentSecurity.integration.test.ts` (3/3) & `auth.integration.test.ts` (5/5) PASS |
| **Docker Build / Compose / Restore Drill** | **Not Verified** | Máy Windows hiện tại không cài `docker`, `mongodump`, `mongorestore` |

---

## 5. Các vấn đề còn tồn tại & Việc cần làm ở Đợt 3

1. **`OPS-01` Runtime Verification (Bắt buộc trước Go-Live):** Thực hiện `docker compose -f docker-compose.prod.yml build`, kiểm tra non-root user, khởi tạo MongoDB Replica Set `rs0` và diễn tập Restore Drill trên môi trường Linux/Staging có cài Docker & MongoDB Database Tools.
2. **Distributed Rate Limit Store:** Tích hợp Redis store (`rate-limit-redis`) cho `rateLimit.middleware.ts` nếu chạy từ 2 backend instance trở lên.
3. **Các Finding `P2 - Major` & `P3 - Minor` (Chuyển sang Đợt 3):**
   - `PERF-01` & `STOR-01`: Giảm `express.json` limit xuống `2mb`, tắt local disk fallback ở Production cho R2.
   - `SEC-06` & `PERF-02`: Thêm `express-mongo-sanitize`, chuẩn hóa `orderCode` indexed cho tra cứu IPN.
   - `OPS-02`: `/health` kiểm tra `mongoose.connection.readyState === 1` & `server.close()` trong graceful shutdown.
   - `FE-01`: Frontend Code Splitting (`React.lazy` giảm chunk `1,411 kB`), `ErrorBoundary`, không lưu `accessToken` xuống `localStorage`.
   - `OBS-01` & `TEST-01`: `X-Request-Id` correlation logging & xử lý open handle trong Jest để không cần `--forceExit`.
