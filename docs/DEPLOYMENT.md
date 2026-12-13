# HƯỚNG DẪN TRIỂN KHAI PRODUCTION & DISASTER RECOVERY
## LMS – Deployment, Operations & Disaster Recovery

**Repository:** `github.com/Gnut04/LMS`  
**Trạng thái hiện tại:** Chưa triển khai Production  
**Mục tiêu:** Chuẩn bị và triển khai hệ thống theo quy trình Local → Staging → Production  
**Kiến trúc:** React/Vite + Node.js/Express + MongoDB + Docker Compose + Nginx + Cloudflare R2

---

# I. NGUYÊN TẮC TRIỂN KHAI

## 1.1. Môi trường triển khai

Dự án phải phân biệt rõ ba môi trường:

| Môi trường | Mục đích | Database |
|---|---|---|
| Local | Phát triển và kiểm thử | `lms_dev`, `lms_test` |
| Staging | Diễn tập triển khai và nghiệm thu | `lms_staging` |
| Production | Phục vụ người dùng thật | `lms_prod` |

Quy tắc bắt buộc:

- Không sử dụng `lms_dev` hoặc `lms_test` làm database Production.
- Không chạy Restore Drill trực tiếp trên Production.
- Không sử dụng tài khoản thanh toán thật trong kiểm thử.
- Không đưa `.env`, JWT secret, MongoDB password hoặc R2 secret lên Git.
- Không triển khai mã nguồn chưa được kiểm thử.
- Không đánh dấu một hạng mục là PASS nếu mới chỉ có cấu hình mà chưa có bằng chứng runtime.

## 1.2. Topology triển khai mục tiêu

```text
                    INTERNET
                       |
                       |
                 HTTPS / TLS
                       |
                 NGINX HOST
                       |
                127.0.0.1:8080
                       |
              Docker Compose Network
                       |
             +---------+---------+
             |                   |
          WEB (Nginx)          API (Express)
             |                   |
        React/Vite          MongoDB Driver
                                 |
                           MongoDB rs0
                            (1 node)
                                 |
                          Cloudflare R2
                          (Media Storage)
```

Các nguyên tắc:

- Chỉ Reverse Proxy HTTPS được phép nhận kết nối Internet trực tiếp.
- Cổng `8080` chỉ bind vào `127.0.0.1`.
- MongoDB không được public trực tiếp ra Internet.
- API sử dụng MongoDB application user riêng, không sử dụng root user.
- Media được lưu trên Cloudflare R2, không phụ thuộc local disk trong Production.
- MongoDB Replica Set một node chỉ phục vụ transaction trên một máy chủ đơn, không cung cấp HA.

Nếu triển khai từ hai API instance trở lên, phải sử dụng Redis-backed rate limiter thay cho MemoryStore.

---

# II. CHUẨN BỊ HẠ TẦNG

## 2.1. Yêu cầu máy chủ

Cấu hình tối thiểu đề xuất cho môi trường thử nghiệm tải nhỏ:

| Thành phần | Yêu cầu |
|---|---|
| OS | Ubuntu 22.04+ hoặc Debian 12+ |
| CPU | 2 vCPU |
| RAM | 4 GB |
| Storage | 40 GB SSD |
| Docker | Docker Engine 24+ |
| Compose | Docker Compose v2 |
| Network | Public IP hoặc IP được Reverse Proxy truy cập |
| Domain | Tên miền đã trỏ DNS |
| TLS | Let's Encrypt hoặc chứng chỉ hợp lệ |

Lưu ý: 2 vCPU và 4 GB RAM không phải cấu hình đảm bảo cho Production. Khi API, MongoDB, Nginx và các dịch vụ khác chạy cùng máy, cần theo dõi CPU, RAM, disk I/O và MongoDB connection pool. Tăng cấu hình nếu tài nguyên thường xuyên gần giới hạn.

Nên build image trên CI hoặc máy build riêng thay vì build nhiều lần trực tiếp trên máy chủ Production.

## 2.2. Cài Docker trên Ubuntu

Cập nhật hệ thống:

```bash
sudo apt update
sudo apt upgrade -y
```

Cài các gói cần thiết:

```bash
sudo apt install -y ca-certificates curl gnupg git openssl
```

Cài Docker Engine theo hướng dẫn chính thức của Docker cho Ubuntu:

```text
https://docs.docker.com/engine/install/ubuntu/
```

Kiểm tra:

```bash
docker --version
docker compose version
```

Kiểm tra Docker hoạt động:

```bash
sudo docker run --rm hello-world
```

Không bắt buộc thêm tài khoản deploy vào nhóm `docker`, vì quyền truy cập Docker socket tương đương quyền quản trị hệ thống. Nếu cần sử dụng Docker không có `sudo`, phải hiểu rõ rủi ro bảo mật này.

## 2.3. Cấu hình Firewall

Chỉ mở những cổng cần thiết.

Ví dụ sử dụng UFW:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing

sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

sudo ufw enable
sudo ufw status verbose
```

Không mở các cổng sau ra Internet:

- MongoDB `27017`.
- Redis `6379`.
- API nội bộ `3000`.
- Docker management socket.

Nếu SSH sử dụng cổng khác 22, phải cấu hình Firewall theo cổng SSH thực tế trước khi bật UFW để tránh mất quyền truy cập.

---

# III. CHUẨN BỊ REPOSITORY VÀ SECRET

## 3.1. Checkout phiên bản đã nghiệm thu

Không triển khai trực tiếp từ một nhánh phát triển chưa ổn định.

Trước khi deploy:

```bash
git clone https://github.com/Gnut04/LMS.git
cd LMS
```

Checkout release tag hoặc commit SHA đã được nghiệm thu:

```bash
git checkout <RELEASE_TAG_OR_COMMIT_SHA>
```

Kiểm tra:

```bash
git status --short
git rev-parse HEAD
```

Yêu cầu:

- Working tree phải sạch.
- Ghi lại commit SHA.
- Phiên bản triển khai phải tương ứng với phiên bản đã build/test.
- Không lấy mã nguồn có thay đổi chưa được commit.
- Không sử dụng tag có thể bị thay đổi nội dung mà không kiểm soát.

Ưu tiên sử dụng Docker image đã được build và kiểm thử trên CI, gắn tag bất biến hoặc digest.

## 3.2. Tạo file môi trường

Tạo file `.env` từ mẫu:

```bash
cp .env.example .env
```

Thiết lập quyền truy cập:

```bash
chmod 600 .env
```

Kiểm tra Git ignore:

```bash
git check-ignore .env
```

Nếu `.env` chưa được Git ignore, bổ sung vào `.gitignore` trước khi tiếp tục.

Không in toàn bộ nội dung `.env` ra terminal log, CI log hoặc tài liệu.

## 3.3. Sinh secret ngẫu nhiên

Sinh secret:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

Thực hiện riêng cho từng secret:

- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `MEDIA_STREAM_SECRET`
- `OTP_HASH_SECRET`

Không tái sử dụng cùng một giá trị cho nhiều secret.

Yêu cầu:

- Mỗi secret tối thiểu 32 ký tự theo kiểm tra của ứng dụng.
- Ưu tiên giá trị ngẫu nhiên 64 bytes.
- Không dùng secret mặc định.
- Không dùng secret trong tài liệu mẫu.
- Không commit secret lên Git.

## 3.4. Các biến môi trường Production

Các biến sau là danh sách tối thiểu theo kiến trúc hiện tại. Phải đối chiếu `.env.example` và cấu hình thực tế của backend trước khi deploy.

```dotenv
NODE_ENV=production

PORT=3000

MONGODB_URI=<APP_USER_MONGODB_URI>

JWT_ACCESS_SECRET=<RANDOM_SECRET>
JWT_REFRESH_SECRET=<RANDOM_SECRET>
MEDIA_STREAM_SECRET=<RANDOM_SECRET>
OTP_HASH_SECRET=<RANDOM_SECRET>

CLIENT_URL=https://your-domain.example

VIETQR_AUTO_APPROVE=false

R2_ACCOUNT_ID=<CLOUDFLARE_ACCOUNT_ID>
R2_ACCESS_KEY_ID=<R2_ACCESS_KEY>
R2_SECRET_ACCESS_KEY=<R2_SECRET>
R2_BUCKET_NAME=<R2_BUCKET>
```

Ngoài các biến trên, phải khai báo đầy đủ những biến bắt buộc khác mà backend hiện tại sử dụng, ví dụ SMTP, payment gateway, CORS, logging và Redis nếu triển khai multi-instance.

Không tự ý xóa hoặc đổi tên biến môi trường hiện có nếu chưa kiểm tra code đọc biến đó.

## 3.5. Quy tắc MongoDB URI

Không dùng MongoDB root user cho API.

Tạo riêng các tài khoản:

| User | Quyền |
|---|---|
| `mongo_root` | Quản trị MongoDB |
| `lms_app` | `readWrite` database `lms_prod` |
| `backup_user` | Quyền cần thiết để backup |
| `restore_user` | Chỉ dùng trong môi trường Restore Drill |

URI ứng dụng có dạng:

```text
mongodb://lms_app:<URL_ENCODED_PASSWORD>@mongo:27017/lms_prod?authSource=lms_prod&replicaSet=rs0
```

Lưu ý:

- Password chứa ký tự đặc biệt phải được URL encode.
- `mongo` là hostname service trong Docker network.
- `authSource` phải khớp database chứa user.
- Không đưa URI chứa password vào log.
- Không sử dụng URI Production cho kiểm thử.

---

# IV. CẤU HÌNH MONGODB REPLICA SET

## 4.1. Tạo MongoDB keyfile

Thực hiện trên máy chủ:

```bash
mkdir -p docker
openssl rand -base64 756 > docker/mongo-keyfile
chmod 400 docker/mongo-keyfile
```

Cần xác minh:

- Keyfile được mount vào đúng container.
- File có quyền đọc phù hợp với user chạy MongoDB trong image.
- File được mount read-only.
- Keyfile không được commit vào Git.
- Không tự ý `chown` theo một UID giả định; phải kiểm tra UID/GID thực tế của tiến trình MongoDB trong image đang sử dụng.

Nếu Docker Compose sử dụng bind mount, cần kiểm tra quyền truy cập file từ bên trong container trước khi khởi động Production.

## 4.2. Cấu hình Compose

Trong `docker-compose.prod.yml`, service MongoDB cần đáp ứng các yêu cầu:

- Sử dụng MongoDB phiên bản đã khóa rõ ràng, không sử dụng tag `latest`.
- Bật Replica Set `rs0`.
- Bật authentication.
- Sử dụng keyfile cho internal authentication.
- Có persistent volume.
- Có healthcheck phù hợp.
- Không public cổng `27017`.
- Có chính sách restart.
- Có giới hạn tài nguyên phù hợp với máy chủ.

Ví dụ về cấu hình mục tiêu:

```yaml
services:
  mongo:
    image: mongo:8.0
    command:
      - mongod
      - --replSet
      - rs0
      - --bind_ip_all
      - --keyFile
      - /etc/mongo-keyfile
    volumes:
      - mongo_data:/data/db
      - ./docker/mongo-keyfile:/etc/mongo-keyfile:ro
```

Đây chỉ là cấu hình minh họa. Không thay thế toàn bộ service MongoDB hiện tại bằng đoạn trên nếu chưa đối chiếu cấu hình authentication, user initialization, volume và healthcheck đang có.

## 4.3. Validate Docker Compose trước khi chạy

```bash
docker compose -f docker-compose.prod.yml config --quiet
```

Nếu có lỗi cấu hình, phải sửa trước khi triển khai.

Không chia sẻ output đầy đủ của `docker compose config` nếu output chứa secret đã được nội suy.

## 4.4. Khởi chạy các container

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Kiểm tra:

```bash
docker compose -f docker-compose.prod.yml ps
```

Kiểm tra log:

```bash
docker compose -f docker-compose.prod.yml logs --tail 100 mongo
docker compose -f docker-compose.prod.yml logs --tail 100 api
docker compose -f docker-compose.prod.yml logs --tail 100 web
```

Không tiếp tục nếu MongoDB hoặc API liên tục restart.

## 4.5. Khởi tạo Replica Set lần đầu

Chỉ thực hiện khi Replica Set chưa được khởi tạo.

Truy cập MongoDB:

```bash
docker compose -f docker-compose.prod.yml exec mongo mongosh --username "$MONGO_ROOT_USER" --authenticationDatabase admin
```

Nhập password khi được yêu cầu.

Kiểm tra trạng thái:

```javascript
rs.status()
```

Nếu Replica Set chưa được khởi tạo, thực hiện:

```javascript
rs.initiate({
  _id: "rs0",
  members: [
    {
      _id: 0,
      host: "mongo:27017"
    }
  ]
})
```

Sau đó kiểm tra:

```javascript
rs.status()
```

Yêu cầu:

- Replica Set có tên `rs0`.
- Member `mongo:27017` ở trạng thái PRIMARY.
- Không có lỗi authentication hoặc hostname resolution.
- API có thể kết nối bằng URI chứa `replicaSet=rs0`.

Không chạy lại `rs.initiate()` tùy tiện trên một Replica Set đã hoạt động.

Nếu lệnh báo Replica Set đã tồn tại, phải kiểm tra `rs.status()` và `rs.conf()` thay vì cố khởi tạo lại.

## 4.6. Tạo application user

Sau khi Replica Set hoạt động, tạo tài khoản ứng dụng với quyền tối thiểu.

Trong `mongosh` đã đăng nhập bằng quản trị viên:

```javascript
use lms_prod

db.createUser({
  user: "lms_app",
  pwd: passwordPrompt(),
  roles: [
    {
      role: "readWrite",
      db: "lms_prod"
    }
  ]
})
```

Tạo backup user riêng với quyền cần thiết cho công cụ backup và phiên bản MongoDB đang sử dụng.

Không cấp quyền root cho tài khoản ứng dụng hoặc backup nếu không thực sự cần thiết.

---

# V. CẤU HÌNH CLOUDFLARE R2

## 5.1. Tạo bucket

Tạo bucket dành riêng cho media LMS.

Ví dụ:

```text
lms-production-media
```

Tạo R2 API Token với quyền tối thiểu cần thiết cho bucket.

Cấu hình các biến:

```dotenv
R2_ACCOUNT_ID=<ACCOUNT_ID>
R2_ACCESS_KEY_ID=<ACCESS_KEY>
R2_SECRET_ACCESS_KEY=<SECRET_KEY>
R2_BUCKET_NAME=lms-production-media
```

Kiểm tra endpoint theo định dạng S3-compatible của Cloudflare R2:

```text
https://<ACCOUNT_ID>.r2.cloudflarestorage.com
```

Chỉ cấu hình endpoint nếu code storage hiện tại yêu cầu biến tương ứng. Không tự ý thêm tên biến không được backend hỗ trợ.

## 5.2. Kiểm tra Storage

Kiểm thử trên Staging:

1. Upload một file ảnh.
2. Upload một file video hợp lệ.
3. Kiểm tra object tồn tại trên R2.
4. Kiểm tra API trả về URL hoặc media identifier đúng.
5. Kiểm tra quyền truy cập media.
6. Thử upload khi R2 credentials không hợp lệ.
7. Xác minh Production không fallback sang local disk.

Nếu R2 bị lỗi, ứng dụng phải trả lỗi phù hợp và ghi log an toàn; không được âm thầm lưu file vào filesystem local.

---

# VI. CẤU HÌNH REVERSE PROXY HTTPS

## 6.1. Yêu cầu mạng

Topology:

```text
Internet
   |
HTTPS :443
   |
Nginx Host
   |
http://127.0.0.1:8080
   |
Docker Web Container
   |
API Container
```

Docker Compose phải bind cổng Web về loopback:

```yaml
ports:
  - "127.0.0.1:8080:80"
```

Không sử dụng:

```yaml
ports:
  - "8080:80"
```

nếu không có firewall và thiết kế mạng bổ sung để bảo vệ cổng này.

## 6.2. Cài Nginx

```bash
sudo apt install -y nginx
```

Tạo cấu hình Virtual Host cho domain thực tế.

Ví dụ:

```nginx
server {
    listen 80;
    server_name your-domain.example;

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl http2;
    server_name your-domain.example;

    ssl_certificate /etc/letsencrypt/live/your-domain.example/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.example/privkey.pem;

    client_max_body_size 110m;

    location / {
        proxy_pass http://127.0.0.1:8080;

        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;

        proxy_connect_timeout 30s;
        proxy_send_timeout 180s;
        proxy_read_timeout 180s;
    }
}
```

Đây là cấu hình khung. Cần bổ sung WebSocket headers nếu ứng dụng có sử dụng WebSocket hoặc giao thức nâng cấp kết nối.

Không ghi log các header nhạy cảm như:

- `Authorization`
- `Cookie`
- Các header chứa access token hoặc refresh token.

Cấu hình log phải được kiểm tra thực tế; không giả định Nginx tự động loại bỏ mọi header nhạy cảm khỏi log.

## 6.3. Cài TLS bằng Certbot

Tham khảo hướng dẫn chính thức:

```text
https://certbot.eff.org/instructions
```

Sau khi có chứng chỉ:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

Kiểm tra HTTPS:

```bash
curl -I https://your-domain.example
```

Chỉ bật HSTS sau khi HTTPS, domain, redirect và các subdomain liên quan đã được xác minh.

Không bật `includeSubDomains` nếu chưa chắc tất cả subdomain đều hỗ trợ HTTPS.

## 6.4. Proxy trust và bảo vệ IP

Backend phải cấu hình Express `trust proxy` phù hợp với topology thực tế.

Không sử dụng cấu hình tin cậy tất cả proxy một cách tùy tiện.

Yêu cầu:

- Chỉ tin proxy nằm trong hạ tầng được kiểm soát.
- Xác minh IP thực tế được dùng trong rate limiting.
- Không cho phép client giả mạo `X-Forwarded-For` để vượt rate limit.
- Nếu có Cloudflare proxy phía trước, cấu hình trusted proxy theo dải IP chính thức và cập nhật định kỳ.

---

# VII. HEALTHCHECK VÀ GRACEFUL SHUTDOWN

## 7.1. Healthcheck

Ứng dụng nên có các endpoint:

| Endpoint | Mục đích |
|---|---|
| `/health/live` | Kiểm tra tiến trình API còn hoạt động |
| `/health/ready` | Kiểm tra API có sẵn sàng phục vụ request |
| `/health` | Endpoint tổng hợp nếu được định nghĩa rõ |

Quy tắc:

- Liveness không nên thất bại chỉ vì MongoDB tạm thời mất kết nối.
- Readiness phải kiểm tra trạng thái kết nối MongoDB và trạng thái drain.
- Khi shutdown bắt đầu, readiness phải trả trạng thái không sẵn sàng.
- Healthcheck không được trả thông tin nhạy cảm hoặc connection string.

Kiểm tra:

```bash
curl -i http://127.0.0.1:8080/health/live
curl -i http://127.0.0.1:8080/health/ready
```

Các endpoint này phải được expose đúng qua Reverse Proxy hoặc chỉ truy cập nội bộ tùy thiết kế.

## 7.2. Graceful shutdown

Khi nhận SIGTERM hoặc SIGINT:

1. Đặt trạng thái drain.
2. Readiness trả về không sẵn sàng.
3. Ngừng nhận request mới.
4. Chờ request đang xử lý hoàn tất.
5. Đóng HTTP server.
6. Đóng MongoDB connection.
7. Thoát tiến trình trong giới hạn timeout.

Kiểm tra bằng cách restart container trong Staging và theo dõi log, request đang chạy cùng trạng thái healthcheck.

Không chỉ kiểm tra rằng container đã restart thành công; phải xác minh request đang xử lý không bị cắt bất thường.

---

# VIII. BACKUP TỰ ĐỘNG

## 8.1. Nguyên tắc backup

Backup phải:

- Chạy ngoài tiến trình Node.js.
- Có bản lưu off-site.
- Có kiểm tra exit code.
- Có log kết quả.
- Có chính sách retention.
- Có kiểm tra kích thước và khả năng đọc archive.
- Có cảnh báo khi backup thất bại.
- Không ghi secret vào log.

Không coi việc tạo file archive thành công là bằng chứng backup hoàn chỉnh nếu chưa upload và xác minh được bản lưu off-site.

## 8.2. Kết nối backup

Nếu chạy script trên host, URI dạng:

```text
mongodb://backup_user:<ENCODED_PASSWORD>@127.0.0.1:27017/lms_prod?authSource=admin&replicaSet=rs0
```

chỉ hoạt động nếu MongoDB được publish riêng về loopback:

```yaml
ports:
  - "127.0.0.1:27017:27017"
```

Nếu không publish cổng MongoDB, hãy chạy backup từ container hoặc một service backup nằm trong Docker network.

Không mở MongoDB port ra Internet.

## 8.3. Cấu hình backup environment

Tạo file riêng:

```bash
sudo mkdir -p /etc/lms
sudo chmod 700 /etc/lms
sudo nano /etc/lms/backup.env
```

Ví dụ:

```dotenv
MONGODB_URI=<BACKUP_USER_URI>
BACKUP_S3_BUCKET=<BACKUP_BUCKET>
BACKUP_S3_ENDPOINT=<R2_ENDPOINT>
AWS_ACCESS_KEY_ID=<R2_ACCESS_KEY>
AWS_SECRET_ACCESS_KEY=<R2_SECRET_KEY>
AWS_DEFAULT_REGION=auto
```

Tên biến phải khớp chính xác với script backup hiện tại.

Bảo vệ file:

```bash
sudo chmod 600 /etc/lms/backup.env
```

## 8.4. Chạy backup thủ công

```bash
sudo bash -c '
set -a
source /etc/lms/backup.env
set +a
cd /opt/lms
./scripts/backup-mongo.sh
'
```

Kiểm tra:

- Script thoát Exit Code `0`.
- File archive được tạo.
- Archive có kích thước hợp lý.
- Upload lên R2/S3 thành công.
- Object có thể được tải về.
- Log không chứa mật khẩu hoặc URI đầy đủ.

Không tiếp tục cấu hình cron nếu backup thủ công chưa thành công.

## 8.5. Cấu hình cron

Mở crontab:

```bash
sudo crontab -e
```

Ví dụ chạy lúc 02:00 UTC mỗi ngày:

```cron
0 2 * * * /bin/bash -c 'set -a; source /etc/lms/backup.env; set +a; cd /opt/lms && ./scripts/backup-mongo.sh' >> /var/log/lms-backup.log 2>&1
```

Cần cấu hình logrotate cho log backup và có cảnh báo khi cron không tạo backup đúng lịch.

Không ghi trực tiếp secret vào crontab.

## 8.6. Retention

Đề xuất chính sách ban đầu:

- Daily: giữ 7 bản.
- Weekly: giữ 4 bản.
- Monthly: giữ 6 bản.

Đây là chính sách tham khảo, cần điều chỉnh theo dung lượng, chi phí, yêu cầu lưu trữ và quy định dữ liệu.

Không xóa bản backup cũ trước khi xác minh bản mới đã được upload và đọc thành công.

---

# IX. RESTORE DRILL – DIỄN TẬP KHÔI PHỤC

## 9.1. Nguyên tắc an toàn

Restore Drill phải chạy trên MongoDB độc lập.

Database đích ví dụ:

```text
lms_restore_drill
```

Tuyệt đối không dùng:

```text
lms_prod
lms_dev
```

làm database đích trong Restore Drill.

Không chạy restore nếu chưa xác minh URI đích.

## 9.2. Tải bản backup

Tải archive từ R2/S3 về máy test.

Kiểm tra:

```bash
ls -lh <BACKUP_ARCHIVE>
```

Nếu hệ thống tạo checksum:

```bash
sha256sum <BACKUP_ARCHIVE>
```

So sánh checksum với thông tin lưu tại thời điểm backup.

Kiểm tra archive có thể đọc được trước khi restore.

## 9.3. Chuẩn bị database đích

Tạo MongoDB test độc lập, bật Replica Set nếu ứng dụng cần transaction khi kiểm tra sau restore.

Tạo URI:

```text
mongodb://restore_user:<PASSWORD>@<TEST_HOST>:27017/lms_restore_drill?authSource=admin&replicaSet=rs0
```

Không sử dụng hostname hoặc credential Production.

## 9.4. Kiểm tra script Restore

Trước khi chạy `restore-mongo.sh`, phải xác minh:

- Script nhận `TARGET_MONGODB_URI`.
- Script không có giá trị mặc định trỏ Production.
- Script kiểm tra database đích.
- Script từ chối URI có database `lms_prod`.
- Script từ chối `lms_dev`.
- Script chỉ xóa dữ liệu khi được xác nhận rõ ràng.
- Script ghi log kết quả nhưng không ghi password.
- Script trả Exit Code khác 0 khi restore thất bại.

Nếu script hiện tại chưa có các kiểm tra này, phải bổ sung trước khi diễn tập.

## 9.5. Thực hiện Restore Drill

Ví dụ:

```bash
export TARGET_MONGODB_URI="<ISOLATED_TEST_DATABASE_URI>"

./scripts/restore-mongo.sh <BACKUP_ARCHIVE>
```

Cú pháp thực tế phải theo script trong repository. Không chạy lệnh minh họa nếu tham số của script khác.

Sau restore, kiểm tra số lượng document:

- `users`
- `courses`
- `lessons`
- `enrollments`
- `orders`
- `payouts`

Kiểm tra thêm:

- Index và unique index.
- Các quan hệ tham chiếu.
- Trạng thái đơn hàng.
- Trạng thái thanh toán.
- Số dư và reservation của wallet.
- Tiến độ học tập.
- Quyền và role người dùng.

Chạy một số API đọc dữ liệu trên môi trường restore để xác minh ứng dụng có thể sử dụng dữ liệu vừa khôi phục.

## 9.6. Đo RPO và RTO

Mục tiêu ban đầu:

| Chỉ số | Mục tiêu |
|---|---|
| RPO | ≤ 24 giờ |
| RTO | ≤ 30 phút |

Ghi nhận:

- Thời điểm backup gần nhất.
- Thời điểm dữ liệu được khôi phục.
- Thời gian tải archive.
- Thời gian restore.
- Thời gian kiểm tra dữ liệu.
- Tổng thời gian khôi phục dịch vụ.

Chỉ đánh dấu đạt RPO/RTO khi có số liệu thực tế từ Restore Drill.

---

# X. TRIỂN KHAI VÀ CẬP NHẬT PHIÊN BẢN

## 10.1. Trước khi cập nhật

Bắt buộc:

1. Xác định release tag hoặc commit SHA.
2. Kiểm tra CI đã PASS.
3. Kiểm tra migration.
4. Kiểm tra tương thích ngược của schema.
5. Tạo backup gần nhất.
6. Kiểm tra dung lượng đĩa.
7. Ghi lại phiên bản đang chạy.

Không triển khai khi chưa có phương án rollback.

## 10.2. Build và triển khai

Ưu tiên build image trên CI:

```text
lms-api:<RELEASE_VERSION>
lms-web:<RELEASE_VERSION>
```

Triển khai image đã được kiểm thử, tránh build lại mã nguồn khác với bản đã nghiệm thu.

Nếu vẫn build trên máy chủ:

```bash
git fetch --tags
git checkout <RELEASE_TAG>
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build api web
```

Chỉ chạy migration theo đúng quy trình của ứng dụng.

Không tự ý chạy lệnh xóa dữ liệu hoặc reset database.

## 10.3. Kiểm tra sau cập nhật

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail 100 api
docker compose -f docker-compose.prod.yml logs --tail 100 web
```

Kiểm tra:

```bash
curl -fsS https://your-domain.example/health/live
curl -fsS https://your-domain.example/health/ready
```

Kiểm thử nghiệp vụ:

- Đăng nhập.
- Refresh token.
- Xem khóa học.
- Ghi nhận tiến độ.
- Nộp quiz.
- Upload media.
- Tạo đơn hàng test.
- Kiểm tra quyền truy cập.

## 10.4. Rollback

Rollback ứng dụng:

1. Xác định phiên bản trước đó.
2. Kiểm tra migration có tương thích ngược hay không.
3. Checkout release tag cũ hoặc triển khai lại image cũ.
4. Khởi động lại API/Web.
5. Kiểm tra healthcheck.
6. Kiểm tra các luồng nghiệp vụ quan trọng.

Không mặc định rằng rollback ứng dụng sẽ tự động rollback database.

Nếu migration không tương thích ngược, phải có phương án phục hồi dữ liệu đã được kiểm thử và phê duyệt riêng.

Không restore Production chỉ vì một lỗi frontend hoặc API có thể khắc phục bằng rollback image.

---

# XI. SECRET ROTATION VÀ BẢO MẬT

## 11.1. Quy tắc quản lý secret

- Dùng secret riêng cho từng môi trường.
- Không commit secret.
- Không ghi secret vào log.
- Không truyền secret qua URL.
- Không đưa secret vào frontend bundle.
- Hạn chế quyền truy cập file `.env`.
- Thu hồi key khi nhân sự hoặc dịch vụ không còn cần sử dụng.

Ưu tiên Docker secrets hoặc secret manager khi môi trường hỗ trợ. Nếu dùng `.env`, phải giới hạn quyền truy cập và bảo vệ backup của file này.

## 11.2. JWT secret rotation

Thay `JWT_ACCESS_SECRET` hoặc `JWT_REFRESH_SECRET` có thể làm token cũ không còn hợp lệ.

Trước khi rotation:

1. Xác định tác động tới access token và refresh token.
2. Xác định có hỗ trợ nhiều key hoặc key version hay không.
3. Chuẩn bị thông báo người dùng đăng nhập lại nếu cần.
4. Thực hiện rotation trong cửa sổ bảo trì phù hợp.
5. Kiểm tra login, refresh và logout sau rotation.

Không đổi secret tùy tiện chỉ bằng cách sửa `.env` rồi restart.

## 11.3. Media secret rotation

Thay `MEDIA_STREAM_SECRET` có thể làm URL media đã ký không còn hợp lệ.

Cần xác định thời hạn URL, cơ chế ký và khả năng hỗ trợ key cũ trong thời gian chuyển tiếp trước khi rotation.

## 11.4. OTP secret rotation

Thay `OTP_HASH_SECRET` có thể khiến OTP đã lưu trước đó không còn xác minh được.

Cần xác định chính sách hết hạn OTP, yêu cầu người dùng gửi OTP mới và tác động tới các quy trình xác thực đang diễn ra.

---

# XII. GIÁM SÁT VÀ VẬN HÀNH

## 12.1. Kiểm tra định kỳ

Theo dõi:

- CPU và RAM.
- Disk usage.
- MongoDB connection.
- MongoDB Replica Set state.
- API error rate.
- HTTP response time.
- Container restart count.
- Backup success/failure.
- R2 upload failure.
- Authentication failure.
- Payment IPN failure.

## 12.2. Lệnh kiểm tra thường dùng

Danh sách container:

```bash
docker compose -f docker-compose.prod.yml ps
```

Log API:

```bash
docker compose -f docker-compose.prod.yml logs -f --tail 200 api
```

Log MongoDB:

```bash
docker compose -f docker-compose.prod.yml logs -f --tail 200 mongo
```

Tài nguyên:

```bash
docker stats
```

Dung lượng đĩa:

```bash
df -h
```

Dung lượng Docker:

```bash
docker system df
```

Không chạy `docker system prune -a --volumes` trên Production nếu chưa hiểu rõ tác động. Lệnh này có thể xóa dữ liệu hoặc tài nguyên cần thiết.

## 12.3. Xử lý sự cố

### API không khởi động

Kiểm tra:

- Environment variables.
- MongoDB URI.
- MongoDB authentication.
- Replica Set state.
- Secret validation.
- Log khởi động.

Không tắt fail-fast chỉ để ứng dụng khởi động khi thiếu secret bắt buộc.

### MongoDB không kết nối được

Kiểm tra:

- Container có hoạt động không.
- Replica Set có PRIMARY không.
- DNS `mongo` trong Docker network.
- Authentication database.
- URI và quyền user.
- Volume có lỗi hay không.

Không xóa volume để thử khắc phục lỗi kết nối.

### R2 upload thất bại

Kiểm tra:

- R2 endpoint.
- Access key.
- Secret key.
- Bucket name.
- Quyền token.
- Network outbound.
- Log lỗi đã được che thông tin nhạy cảm.

Không bật local storage fallback trong Production để xử lý tạm thời.

### Hệ thống hết dung lượng

Kiểm tra:

- MongoDB volume.
- Docker logs.
- Backup archive.
- File tạm.
- Log hệ thống.

Không xóa MongoDB volume hoặc backup chưa xác minh.

---

# XIII. CHECKLIST NGHIỆM THU TRƯỚC GO-LIVE

## 13.1. Source Code & Build

- [ ] Có release tag hoặc commit SHA rõ ràng.
- [ ] Working tree sạch.
- [ ] Backend typecheck PASS.
- [ ] Backend build PASS.
- [ ] Frontend build PASS.
- [ ] Jest chạy không cần `--forceExit`.
- [ ] P0/P1 security regression PASS.
- [ ] Không có secret trong repository.
- [ ] Dependency audit đã được thực hiện.

## 13.2. Docker & Infrastructure

- [ ] Docker build PASS.
- [ ] Docker Compose config PASS.
- [ ] Container chạy non-root khi phù hợp.
- [ ] Persistent volume hoạt động.
- [ ] MongoDB không public Internet.
- [ ] API và Web chỉ expose cổng cần thiết.
- [ ] MongoDB Replica Set `rs0` PRIMARY.
- [ ] API kết nối MongoDB bằng application user.
- [ ] Healthcheck hoạt động.
- [ ] Graceful shutdown được kiểm thử.

## 13.3. Security

- [ ] `.env` không được commit.
- [ ] Secret được sinh ngẫu nhiên.
- [ ] `JWT_ACCESS_SECRET` và `JWT_REFRESH_SECRET` riêng biệt.
- [ ] `MEDIA_STREAM_SECRET` riêng biệt.
- [ ] `OTP_HASH_SECRET` được cấu hình.
- [ ] `VIETQR_AUTO_APPROVE=false`.
- [ ] Mock payment không hoạt động trong Production.
- [ ] HTTPS hoạt động.
- [ ] CORS đúng domain.
- [ ] Proxy trust được cấu hình chính xác.
- [ ] Rate limiting được kiểm thử.
- [ ] Không lưu access token vào localStorage.
- [ ] Không ghi token, cookie hoặc password vào log.

## 13.4. Storage & Backup

- [ ] R2 upload PASS.
- [ ] R2 download/read PASS.
- [ ] Production không fallback local disk.
- [ ] Backup thủ công PASS.
- [ ] Backup off-site PASS.
- [ ] Backup cron hoạt động.
- [ ] Có cảnh báo backup thất bại.
- [ ] Restore Drill PASS trên database độc lập.
- [ ] Kiểm tra dữ liệu và index sau restore.
- [ ] RPO/RTO được đo thực tế.

## 13.5. Application & Payment

- [ ] Browser E2E PASS.
- [ ] Đăng ký/đăng nhập/refresh/logout PASS.
- [ ] Enroll khóa học PASS.
- [ ] Quiz và progress PASS.
- [ ] Instructor/Admin authorization PASS.
- [ ] Upload/media playback PASS.
- [ ] Payout atomicity PASS.
- [ ] VNPay Sandbox PASS.
- [ ] MoMo Sandbox PASS.
- [ ] SePay/VietQR Sandbox PASS.
- [ ] IPN signature và amount reconciliation PASS.
- [ ] Idempotency được kiểm thử.

## 13.6. Performance & Recovery

- [ ] k6 baseline trên Staging.
- [ ] k6 normal load trên Staging.
- [ ] k6 stress test trên Staging.
- [ ] Không có duplicate payment.
- [ ] Không có duplicate payout.
- [ ] Không có duplicate enrollment.
- [ ] HTTPS certificate hợp lệ.
- [ ] Rollback ứng dụng đã diễn tập.
- [ ] Database migration có phương án rollback/forward recovery.
- [ ] Có người phụ trách xử lý sự cố.

---

# XIV. GO-LIVE DECISION

Chỉ chuyển sang Production khi:

1. Tất cả hạng mục Critical/High đã PASS.
2. OPS-01 được xác minh bằng runtime.
3. Restore Drill thành công.
4. Payment Sandbox được kiểm thử thực tế.
5. Browser E2E và Load Test trên Staging đạt.
6. Rollback đã được diễn tập.
7. Không còn lỗi bảo mật nghiêm trọng chưa xử lý.
8. Có kế hoạch monitoring và backup sau triển khai.

Nếu bất kỳ hạng mục bắt buộc nào chưa được xác minh, quyết định phải là:

**NO-GO FOR PRODUCTION**

Kết quả nghiệm thu cần ghi rõ:

- Release version.
- Commit SHA.
- Ngày giờ triển khai.
- Môi trường.
- Người thực hiện.
- Lệnh kiểm thử.
- Kết quả.
- Log hoặc bằng chứng.
- Rủi ro còn tồn tại.
- Quyết định GO/NO-GO.

---

# XV. TÀI LIỆU THAM KHẢO CHÍNH THỨC

- Docker Engine: https://docs.docker.com/engine/
- Docker Compose: https://docs.docker.com/compose/
- MongoDB Replica Set: https://www.mongodb.com/docs/manual/replication/
- MongoDB Backup: https://www.mongodb.com/docs/database-tools/
- MongoDB Security: https://www.mongodb.com/docs/manual/security/
- Cloudflare R2: https://developers.cloudflare.com/r2/
- Nginx: https://nginx.org/en/docs/
- Certbot: https://certbot.eff.org/instructions

**Kết luận:** Tài liệu này là quy trình chuẩn bị và triển khai, không phải bằng chứng dự án đã được deploy. Mọi hạng mục cần được xác minh trên Staging trước khi áp dụng Production.
