# LMS — Learning Management System

A production-oriented Learning Management System built with Node.js, Express, TypeScript, MongoDB, React, Vite, and Tailwind CSS.

## CI/CD & Production Deployment

### 1. Luồng CI/CD tự động (GitHub Actions + GHCR)

1. **Pull Request / Push (`main`, `develop`) → `.github/workflows/ci.yml` (`CI`)**:
   - `frontend-ci`: cài đặt deterministic (`npm ci`), chạy `oxlint` (`0 warnings, 0 errors`) và build production (`tsc -b && vite build`).
   - `backend-ci`: khởi chạy MongoDB 8.0 service container, chạy ESLint, `tsc --noEmit`, build TypeScript và toàn bộ bộ test + coverage (`jest --coverage --runInBand`) trên database cô lập `lms_test`.
   - `docker-build-check`: kiểm chứng build thành công cả `docker/Dockerfile.api` và `docker/Dockerfile.web`.
2. **Sau khi `CI` trên nhánh `main` PASS → `.github/workflows/cd.yml` (`CD`)**:
   - `build-and-push`: build và đẩy 2 Docker image lên **GitHub Container Registry (GHCR)**:
     - `ghcr.io/<owner>/lms-api:latest` và `:sha-<7-ký-tự>`
     - `ghcr.io/<owner>/lms-web:latest` và `:sha-<7-ký-tự>`
   - `deploy`: chỉ kích hoạt khi `vars.DEPLOY_ENABLED == 'true'`. Hỗ trợ cả **VPS Docker Compose qua SSH** (kèm post-deploy healthcheck `GET /health/ready`) lẫn **PaaS Webhook** (Render / Railway / Coolify / Dokploy).

### 2. GitHub Variables & Secrets cần cấu hình (khi nối Server thật)

Cấu hình tại **Repository Settings → Environments → `production`** (hoặc Actions Variables/Secrets):

| Tên | Loại | Bắt buộc khi deploy | Mô tả |
| :--- | :--- | :---: | :--- |
| `DEPLOY_ENABLED` | Variable (`vars`) | Có | Đặt `true` để bật job `deploy` sau khi push GHCR |
| `HEALTHCHECK_URL` | Variable (`vars`) | Tùy chọn | URL kiểm tra sau deploy (mặc định `http://127.0.0.1:8080/health/ready` trên VPS) |
| `SSH_HOST` | Secret | VPS SSH | Địa chỉ IP hoặc domain của VPS |
| `SSH_PORT` | Secret | Tùy chọn | Cổng SSH (mặc định `22`) |
| `SSH_USER` | Secret | VPS SSH | Tài khoản SSH có quyền chạy `docker compose` |
| `SSH_PRIVATE_KEY` | Secret | VPS SSH | Private key SSH (OpenSSH PEM) dùng cho deploy |
| `SSH_DEPLOY_PATH` | Secret | VPS SSH | Thư mục chứa `docker-compose.prod.yml` và `.env` trên VPS |
| `GHCR_PULL_TOKEN` | Secret | Nếu package private | GitHub PAT quyền `read:packages` để VPS pull image từ GHCR |
| `DEPLOY_WEBHOOK_URL` | Secret | PaaS | Deploy hook URL (Render, Railway, Coolify, Dokploy...) |

> **Lưu ý bảo mật:** Khuyến nghị bật **Branch Protection Rules** cho nhánh `main` (yêu cầu Pull Request và bắt buộc PASS các status checks: `Frontend Lint & Build`, `Backend Lint, Typecheck, Build & Tests`, `Docker Build Verification`).

### 3. Chuẩn bị VPS lần đầu

1. Copy `docker-compose.prod.yml` và tạo file `.env` production (tham khảo `.env.example`, sử dụng secret mạnh >= 32 ký tự cho `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MEDIA_STREAM_SECRET`, `OTP_HASH_SECRET`, đặt `VIETQR_AUTO_APPROVE=false`).
2. Tạo keyfile cho MongoDB Replica Set (`rs0`):
   ```bash
   mkdir -p docker
   openssl rand -base64 756 > docker/mongo-keyfile
   chmod 400 docker/mongo-keyfile
   ```
3. Đặt reverse proxy TLS (Nginx / Caddy / Cloudflare Tunnel) phía trước cổng `127.0.0.1:8080` để bật HTTPS cho domain thật.

### 4. Quy trình Rollback nhanh khi có sự cố

Mỗi bản phát hành đều gắn tag bất biến `sha-<7-ký-tự>` trên GHCR. Để quay về phiên bản ổn định trước đó trên VPS:

```bash
export LMS_API_IMAGE=ghcr.io/<owner>/lms-api:sha-<commit-cu>
export LMS_WEB_IMAGE=ghcr.io/<owner>/lms-web:sha-<commit-cu>
docker compose -f docker-compose.prod.yml pull api web
docker compose -f docker-compose.prod.yml up -d --remove-orphans
```
