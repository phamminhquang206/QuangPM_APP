# Dịch vụ lịch thử nghiệm

**Phương án dự phòng** — Bản đang dùng chạy trên [Cloudflare Worker](../_worker/README.md). Worker dùng chung `sync.js` và `google.js` trong thư mục này. Hướng dẫn Firebase Functions bên dưới dành cho một triển khai độc lập. Không bật hai dịch vụ cùng lúc cho cùng tài khoản.

## Triển khai thử riêng

1. Dùng dự án Firebase thử có Authentication, Firestore, Functions thế hệ 2, Scheduler và Secret Manager. Kiểm tra chi phí trước khi bật. Chọn vùng gần Firestore, mặc định `asia-southeast1`. Dùng Node 22, chạy `npm ci --prefix _calendar`. Cấu hình riêng trong `firebase.calendar.json` chỉ chứa codebase calendar.
2. Bật Google Calendar API. Tạo OAuth client loại Web, cấu hình consent và người thử. Redirect phải khớp chính xác URL HTTPS của function `calendar` thêm `/callback`. Mặc định xin openid, email và [calendar.app.created](https://developers.google.com/workspace/calendar/api/auth). Khi chủ động chọn xem lịch khác mới xin thêm quyền đọc danh sách lịch và sự kiện.
3. Thiết lập biến môi trường của Functions theo bảng dưới đây, tách dự án thử và thật. Dùng Secret Manager cho ba biến bí mật. Không dùng biến trình duyệt hoặc thông tin đăng nhập Firebase thay cho khóa máy chủ. Cấp quyền tối thiểu cho tài khoản dịch vụ. Admin SDK bỏ qua rules nên cần kiểm tra quyền IAM độc lập. Chỉ cho phép trình duyệt gọi function HTTPS, bắt buộc Firebase ID token trừ callback và OPTIONS. Giới hạn log tại gateway, không lưu query callback, nội dung lịch hoặc token.
4. Dùng rules mặc định từ chối truy cập trực tiếp vào `calendarPrivate` và `calendarSessions`. Đặt chính sách TTL cho `calendarSessions.expireAt`. Phiên hết hiệu lực sau 10 phút, bị đánh dấu đã dùng trước khi đổi code. Xác nhận tài khoản trong FlowHub với cùng UID và mã phiên trước khi tạo kết nối. Khi ngắt kết nối, giữ Google subject, calendarId, lịch sử liên kết và bản chung để tránh nhân bản. Chỉ nối lại cùng Google subject. Xóa refresh token và cache sự kiện. Muốn đổi hẳn tài khoản phải đối soát thủ công trước.
5. Đối với tài khoản Web Push hiện có, cấu hình secret và cập nhật Worker trước. Kiểm tra /calendar từ máy chủ với thiết bị thử, có và không có quyền. Đồng bộ danh sách UID ở hai phía. Worker không tự thêm thiết bị, không xin quyền và không gửi thử tới thiết bị thật. Lịch nền dùng phiên bản Firestore kèm thời điểm đồng bộ để loại yêu cầu cũ.
6. Sau khi kiểm tra cấu hình dự án thử, lệnh triển khai riêng là `firebase deploy --config firebase.calendar.json --only functions:calendar --project <project-thử>`. Không triển khai khi chưa có phê duyệt. Đặt URL HTTPS function, không kèm /callback, vào `calendar-config.js` của bản thử. Đổi phiên bản tài nguyên tương ứng trong index và service worker. Trên thiết bị mới, mở Cài đặt → Google Calendar để lấy trạng thái kết nối lần đầu.
7. Kiểm tra từng chiều bằng một việc mới có ngày giờ và lời nhắc. Đổi tên và giờ ở hai phía. Kiểm tra từ chối OAuth, đóng trình duyệt, sự kiện bị xóa, thử lại sau lỗi, bốn kênh nhắc và tài khoản không Freedom. Khi quay lui, ngắt kết nối trong ứng dụng và kiểm tra D1 trước khi tắt chức năng. Việc xóa URL web không dừng Functions đã triển khai.

| Biến | Ý nghĩa |
|---|---|
| CALENDAR_USERS | UID Firebase thử, phân cách bằng dấu phẩy và không có khoảng trắng. Không phụ thuộc Freedom |
| CALENDAR_ORIGINS | Các origin web chính xác, phân cách bằng dấu phẩy. Không gồm đường dẫn hoặc dấu gạch cuối |
| CALENDAR_CLIENT_ID | OAuth Web Client ID |
| CALENDAR_REDIRECT | Ví dụ `https://asia-southeast1-PROJECT.cloudfunctions.net/calendar/callback` |
| CALENDAR_PUSH_UIDS | UID đã hỗ trợ Web Push trong Worker. Để trống khi dự án thử không có Worker |
| CALENDAR_PUSH_URL | URL HTTPS của Worker thử, kết thúc bằng /calendar |
| CALENDAR_CLIENT_SECRET | Secret Manager, bí mật OAuth |
| CALENDAR_KEY | Secret Manager, khóa ngẫu nhiên 32 byte mã hóa Base64 dùng cho AES-GCM. Giữ phiên bản cũ cho đến khi đã mã hóa lại toàn bộ token |
| CALENDAR_PUSH_SECRET | Secret Manager, bí mật ngẫu nhiên riêng dài tối thiểu 32 ký tự. Cài cùng giá trị trong Worker khi dùng Web Push |

## Giới hạn bản thử

- Cố định giờ Việt Nam. Chỉ chia sẻ tên, khoảng thời gian và cấu hình nhắc đã chọn. Không tự xuất việc, không xuất hàng loạt hoặc mô tả. Chưa hỗ trợ khoảng thiếu đầu/cuối, giây lẻ hoặc thời điểm mơ hồ. Nhắc đang hoãn hoặc lặp có thể cần xử lý thủ công khi Google dời giờ.
- Một kết nối mỗi UID. Tối đa 150 liên kết, 650 sự kiện đơn trong cache riêng, tài liệu riêng dưới 800 KB. Cache và hàng đợi gộp theo UID dành cho nhóm thử nhỏ. Đọc theo kỳ tối đa 43 ngày. Lịch khác chỉ xem trong phiên. Chuỗi lặp Google chỉ xem. Mẫu lặp liên tục và lịch sử riêng của FlowHub không xuất sang Google.
- Không tự xóa sự kiện khi xóa task, gỡ liên kết hoặc ngắt kết nối. Có thể còn nhắc bên Google. Chọn Chỉ FlowHub và đồng bộ thành công trước khi gỡ nếu cần dọn nhắc trên Google. Chọn Tắt thông báo chỉ ảnh hưởng việc liên kết.
- Trigger nhận thay đổi To-do. Cron chạy mỗi 2 phút, không phải cam kết thời gian thực. Khi mất quyền, phải kết nối lại. Nếu không xác định được kết quả tạo lịch, kiểm tra lịch trên Google trước khi phục hồi calendarId, không tự tạo lần nữa.
- Chỉ thử với dữ liệu giả trước khi kết nối thật. Chạy `node --test tests/calendar-core.test.cjs tests/calendar-sync.test.cjs` ở thư mục gốc. Đặt FIRESTORE_EMULATOR_HOST trỏ tới Firestore Emulator localhost, dự án demo-freedom, để chạy cả kiểm thử giao dịch. Các kiểm thử không dùng thông tin đăng nhập Google.
