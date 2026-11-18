---
target: frontend/src/pages/Home.tsx
total_score: 20
max_score: 40
na_heuristics: 
p0_count: 1
p1_count: 2
target_identity: "file:C:\\Users\\Admin\\Desktop\\lms\\frontend\\src\\pages\\Home.tsx"
target_fingerprint: "sha256:d740ff89a71d8a4369e74cb27d3cb259e33b6375da8ab5d4d6407b951e15dbc2"
target_path: "C:\\Users\\Admin\\Desktop\\lms\\frontend\\src\\pages\\Home.tsx"
timestamp: 2026-11-03T15-42-31Z
slug: frontend-src-pages-home-tsx
---
Method: dual-agent (A: c3570e5f-c5e8-4086-a1c7-31635db8d26e · B: c64c8758-04f4-4257-a2b6-aa7d23f46b24)

### Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|:-----:|-----------|
| 1 | Visibility of System Status | 2.0 | Thiếu skeleton loader khi tải danh sách khóa học (dùng text `<p>` gây giật layout CLS); lỗi tải không có phản hồi hướng dẫn. |
| 2 | Match System / Real World | 2.0 | Placeholder tìm kiếm lộ giới hạn kỹ thuật: `"(gõ không dấu)..."`; khẩu hiệu Hero sáo rỗng chưa phản ánh tinh thần học thực chiến. |
| 3 | User Control and Freedom | 2.5 | Nút đăng xuất trần trụi không có xác nhận; trang chủ chưa có bộ lọc nhanh để người dùng chủ động sàng lọc theo chủ đề. |
| 4 | Consistency and Standards | 2.0 | Lỗi mobile nghiêm trọng: thanh tìm kiếm và menu điều hướng bị ẩn hoàn toàn (`hidden md:flex`) trên màn hình nhỏ. |
| 5 | Error Prevention | 2.5 | Thẻ khóa học (`CourseCard`) thiếu ảnh fallback khi URL ảnh hỏng; DOM vi phạm tiêu chuẩn HTML khi lồng `<button>` bên trong thẻ `<a>`. |
| 6 | Recognition Rather Than Recall | 2.5 | Thẻ khóa học hiển thị rõ giá VND và rating, nhưng thiếu nhãn nhận diện cấp độ (Cơ bản/Nâng cao), thời lượng bài học và badge bán chạy. |
| 7 | Flexibility and Efficiency | 2.0 | Học viên đã đăng nhập không có lối tắt "Tiếp tục bài học gần nhất" (Resume learning); thiếu các filter pill để duyệt nhanh. |
| 8 | Aesthetic and Minimalist Design | 2.5 | Cụm Hero bên phải dùng các khối màu rập khuôn với hiệu ứng glow AI mờ nhạt; trang bị cụt đột ngột do thiếu Footer hoàn chỉnh. |
| 9 | Error Recovery | 1.0 | Trạng thái lỗi chỉ hiển thị 1 dòng text đỏ `<p className="text-red-500">`, không có nút "Thử lại" (`refetch`) hay thông tin trợ giúp. |
| 10 | Help and Documentation | 1.0 | Hoàn toàn thiếu mục trợ giúp, hướng dẫn thanh toán VietQR và thông tin liên hệ hỗ trợ nếu xảy ra sự cố chuyển khoản. |
| **Total** | | **20.0/40** | **Needs Improvement (Trung bình - Cần cải thiện)** |

### Design Specificity Verdict

**Authored vs. Category-Interchangeable:** Trang chủ hiện tại đang mang cảm giác một **template wireframe generic rập khuôn**, chưa toát lên được tính đặc thù của một nền tảng đào tạo trực tuyến thương mại điện tử thực chiến tại Việt Nam như được định vị trong `PRODUCT.md`.

* **LLM Assessment:** Khoảng cách lớn nhất là sự vắng bóng hoàn toàn của USP cốt lõi: *"Thanh toán VietQR Napas 247 MB Bank tự động kích hoạt sau vài giây"*. Khẩu hiệu *"Học không giới hạn. Xây dựng tương lai."* quá sáo rỗng. Cụm card bên phải mô phỏng 3 chấm cửa sổ macOS nhưng bên trong chỉ là text tĩnh và icon, thiếu tính chân thực. Không có chân trang (Footer) khiến website trông như một đồ án chưa hoàn thiện.
* **Deterministic Scan (Automated Detector):** Phát hiện 1 vi phạm trực tiếp:
  * `gradient-text` (warning tại line 37: `bg-clip-text + bg-gradient-to-r` trên tiêu đề Hero).
  * Vi phạm lồng DOM: `<Link><Button>...</Button></Link>` sinh ra `<a href><button>`, vi phạm chuẩn tương tác HTML và hỗ trợ Accessibility.
  * Tỷ lệ tương phản chữ nhỏ `text-slate-400` trên nền trắng chỉ đạt **2.4:1** (vi phạm ngưỡng chuẩn WCAG AA 4.5:1).
* **Visual Overlays:** Không chạy script overlay động trên trình duyệt vì server hiện chưa bật live overlay mode.

### Overall Impression
Trang có nền tảng cấu trúc gọn gàng, sử dụng font chữ và màu xanh công nghệ sạch sẽ. Tuy nhiên, giao diện đang thiếu sự kết nối thực tế với học viên Việt Nam, mất toàn bộ điều hướng trên điện thoại di động và kết thúc đột ngột vì thiếu Footer.

### What's Working
1. **Định dạng tiền tệ và nhãn giá chuẩn xác:** `CourseCard` xử lý định dạng `₫` (VND) và badge "Miễn phí" rất chỉn chu, kèm hiệu ứng hover zoom ảnh êm dịu.
2. **Tích hợp React Query bài bản:** Truy vấn `courseService.getPublishedCourses({ sort: 'rating', limit: 8 })` gọn gàng, giới hạn đúng số lượng hiển thị tiêu biểu.
3. **Phân cấp typography cơ bản rõ ràng:** Tỉ lệ kích thước giữa tiêu đề lớn, đoạn mô tả và các trust badge chân Hero hài hòa, dễ đọc.

### Priority Issues

* **[P0] Mất hoàn toàn thanh tìm kiếm & Menu điều hướng trên Mobile**
  * *Why it matters:* Trên màn hình điện thoại (`< md`), cả khối link điều hướng và ô tìm kiếm đều bị ẩn (`hidden md:flex`) mà không có Hamburger Menu thay thế. Học viên truy cập từ smartphone không thể tìm kiếm hay vào các trang khác.
  * *Fix:* Bổ sung Mobile Navigation Drawer / Hamburger menu chứa thanh tìm kiếm và các mục điều hướng.
  * *Suggested command:* `/impeccable adapt frontend/src/components/Header.tsx`
* **[P1] Vắng bóng USP cốt lõi: Thanh toán tự động VietQR Napas 247**
  * *Why it matters:* Người học tại Việt Nam rất e ngại thanh toán online trên các nền tảng mới. Việc không giới thiệu cơ chế quét mã VietQR ngân hàng nội địa (MB Bank) kích hoạt tức thì làm sụt giảm nghiêm trọng niềm tin và tỷ lệ đăng ký.
  * *Fix:* Thêm minh chứng thanh toán VietQR Napas 247 ngay tại Hero và phần giới thiệu quy trình kích hoạt lớp học.
  * *Suggested command:* `/impeccable polish frontend/src/pages/Home.tsx`
* **[P1] Thiếu hoàn toàn Footer và kênh hỗ trợ học viên**
  * *Why it matters:* Trang kết thúc đột ngột sau danh sách khóa học. Không có thông tin bản quyền, tài khoản đối soát, chính sách hay hotline/email hỗ trợ, khiến người dùng nghi ngại về tính hợp pháp của nền tảng.
  * *Fix:* Thêm Footer hoàn chỉnh với thông tin đối soát MB Bank, liên kết chính sách và thông tin liên hệ.
  * *Suggested command:* `/impeccable layout frontend/src/pages/Home.tsx`
* **[P2] Trạng thái tải và lỗi dạng text thô gây giật khung hình (CLS)**
  * *Why it matters:* Dùng text trần `<p>Đang tải dữ liệu...</p>` khiến trang bị giật layout đột ngột khi 8 card khóa học xuất hiện. Khi lỗi mạng, học viên không có nút "Thử lại".
  * *Fix:* Thay bằng Skeleton Grid 4 card nhấp nháy (`animate-pulse`) và khung báo lỗi có nút "Thử lại" gọi `refetch()`.
  * *Suggested command:* `/impeccable polish frontend/src/pages/Home.tsx`
* **[P3] Placeholder tìm kiếm lộ giới hạn kỹ thuật: `"(gõ không dấu)..."`**
  * *Why it matters:* Bắt người dùng phải nhớ bỏ dấu tiếng Việt là phản trực giác và tạo cảm giác hệ thống nghiệp dư.
  * *Fix:* Đổi placeholder tự nhiên: `"Bạn muốn học kỹ năng gì hôm nay?..."` và xử lý normalize chuỗi trong code.
  * *Suggested command:* `/impeccable clarify frontend/src/components/Header.tsx`

### Persona Red Flags
* **Hoàng Long (23 tuổi, Lập trình viên tìm khóa học cấp tốc):** Vào trang chỉ thấy slogan chung chung "Xây dựng tương lai", không biết nền tảng mạnh về công nghệ nào (React, Node, AI hay DevOps?), không có bộ lọc danh mục. Long rời trang sau 15 giây.
* **Thu Hà (27 tuổi, Nhân viên văn phòng, cẩn trọng khi mua khóa học):** Kéo xuống cuối trang để tìm xem trung tâm này ở đâu, thanh toán qua ngân hàng nào, nhưng trang kết thúc cụt ngủn không có Footer hay hotline hỗ trợ. Hà sợ lừa đảo nên không dám bấm mua.
* **Minh Khang (20 tuổi, Sinh viên lướt web trên điện thoại):** Mở web trên smartphone thì thấy thanh tìm kiếm và menu biến mất hoàn toàn. Nghĩ là web bị lỗi vỡ giao diện nên Khang đóng tab ngay.

### Minor Observations
* Nút "Đăng xuất" nên đưa vào Dropdown Menu ở Avatar thay vì để trần cạnh tên tài khoản trên Header.
* Thẻ khóa học nên có ảnh fallback mặc định khi link ảnh thumbnail trên server bị lỗi (404).
* Nút CTA "Khám phá khóa học ngay" đang bị lỗi lồng DOM: `<Link><Button>...</Button></Link>`.

### Questions to Consider
* *"Nếu đưa thanh tìm kiếm khóa học trực tiếp vào trung tâm Hero thì tỷ lệ người dùng bắt đầu học có tăng gấp đôi không?"*
* *"Liệu việc bổ sung một dải bộ lọc nhanh các chuyên mục (Lập trình, Thiết kế, Dữ liệu, Kinh doanh) ngay trên lưới khóa học có giúp học viên tìm đúng bài học trong 3 giây?"*
