# Nhắc Todo qua Cloudflare Workers Free và D1

## Cài lần đầu trên Mac

1. Vào [Cloudflare Dashboard](https://dash.cloudflare.com/), chọn tài khoản Workers Free. Trong Workers & Pages, tạo tên miền con workers.dev nếu tài khoản chưa có. Không cần mua domain hoặc bật Workers Paid.
2. Vào [Firebase Authentication](https://console.firebase.google.com/project/qpm-productivity/authentication/users), tìm đúng tài khoản đăng nhập FlowHub rồi sao chép **User UID**. Giữ nguyên Spark và Firestore Rules.
3. Dùng Node.js 22.18 trở lên. Mở Terminal tại thư mục dự án và chạy lần lượt các lệnh sau.

```sh
cd _worker
npm ci
npx wrangler login
npx wrangler whoami
npx wrangler d1 create flowhub-reminders
npm run setup
```

Trong trình duyệt, cho phép Wrangler truy cập đúng tài khoản Cloudflare. Nếu CLI hỏi tự cập nhật cấu hình khi tạo D1, chọn No. Sao chép UUID của database từ kết quả lệnh tạo. Nếu đã có D1 tên này dành riêng cho FlowHub, dùng `npx wrangler d1 list` lấy UUID, bỏ qua bước tạo. Dùng một Worker mới, vì setup sẽ triển khai vào tên **flowhub-reminders**.

4. Khi setup hỏi, dán UUID của D1, Firebase UID, email liên hệ Web Push và URL website đang dùng. Có thể thêm nhiều UID cách nhau bằng dấu phẩy. Email liên hệ được gửi cho dịch vụ nhận Web Push. Nếu dùng GitHub Pages mặc định của repo này, nhấn Enter ở bước URL website. Nếu dùng domain riêng, nhập URL thực tế. Chỉ một origin được phép gọi Worker.
5. Setup tạo bảng D1, tạo cặp khóa VAPID và triển khai Worker cùng Cron mỗi phút. Dán **URL HTTPS của Worker vừa deploy** dạng `https://flowhub-reminders.<tên-của-bạn>.workers.dev` khi được hỏi. Chỉ dùng Worker của chính bạn vì app sẽ gửi Firebase ID token tới đây. Script kiểm tra khóa công khai rồi cập nhật `push-config.js` tại gốc dự án. Nếu DNS chưa hoạt động, đợi vài phút rồi chạy lại `npm run setup`.
6. Đưa các thay đổi web lên GitHub Pages, bao gồm `push-config.js`, `todo-push.js`, `app.js`, `index.html`, `style.css` và `sw.js`. Có thể lưu toàn bộ mã nguồn Worker trong repo. Cấu hình cá nhân `wrangler.jsonc` đã được bỏ qua trong Git. Khóa riêng được lưu ngoài repo tại `~/.flowhub/reminders.json` và trên Cloudflare dưới dạng Worker Secret. **Không gửi, commit hoặc đưa file khóa lên website.** Sao lưu an toàn nếu chuyển máy. Để cập nhật Worker từ máy này, chạy lại `npm run setup` và giữ nguyên các giá trị cũ.

## Kiểm tra khi đã đóng PWA

- Mở lại bản web mới. Trên iPhone dùng iOS 16.4 trở lên, thêm vào Màn hình chính rồi mở từ biểu tượng. Trên Android/Y700 dùng Chrome hoặc PWA đã cài. Mỗi thiết bị đăng nhập riêng và bật **Setting → Nhắc Todo khi đóng app**, cấp quyền rồi chọn **Gửi thông báo thử**.
- Đợi Cron đồng bộ lần đầu, có thể tới [15 phút](https://developers.cloudflare.com/workers/configuration/cron-triggers/). Tạo việc có bật nhắc, hẹn sau 8 phút. Chờ lưu xong, đóng app và khóa máy. Kiểm tra mốc phút thứ 3, 8 và 13 nếu chưa hoàn thành. Thông báo xác nhận lúc lưu không phải thông báo hẹn giờ.
- Thử đổi giờ hoặc đánh dấu hoàn thành trên thiết bị khác trước mốc tiếp theo. Chờ đồng bộ khi có mạng. Nhấn thông báo để mở Todo. Nút Hoàn thành và Báo lại nằm trong giao diện app.
- Nếu thông báo thử thành công nhưng lịch không chạy, kiểm tra Worker → Triggers và Logs, Cron phải là `* * * * *`. Kiểm tra trạng thái đồng bộ trong Setting. Lỗi 401 cần kiểm tra đăng nhập và giới hạn API key Firebase. Lỗi 403 cần kiểm tra UID và origin. Không mở quyền đọc công khai Firestore để sửa lỗi. Nếu thiết bị không nhận, kiểm tra quyền hệ điều hành, Focus, tiết kiệm pin, rồi tắt và bật lại công tắc.

## Phạm vi và dữ liệu

- Lịch dùng UTC+7, cùng quy ước giờ Việt Nam. Worker đọc trường items của tài liệu Todo bằng phiên người dùng khi đồng bộ. D1 lưu UID, thông tin đăng ký từng thiết bị, tên việc đang bật nhắc, thời điểm và thông tin lặp. Không lưu token Firebase. Tắt thiết bị cuối cùng sẽ xóa lịch của tài khoản trên D1. Đăng xuất khi ngoại tuyến có thể để lại đăng ký cũ tới khi máy chủ push báo hết hạn.
- Khi đang dùng bản web mới, các lần lưu Todo và đăng nhập sẽ đồng bộ lịch. Nếu mạng mất hoặc app đóng trước khi đồng bộ xong, mở lại khi có mạng để cập nhật. Chỉnh trực tiếp trong Firebase Console không tự kích hoạt Worker.
- Cron kiểm tra mỗi phút. Độ trễ còn phụ thuộc mạng, hệ điều hành và hạn mức CPU. Các việc trùng mốc được gộp thành một thông báo, hiển thị tối đa bốn tên. Gửi lỗi tạm thời sẽ thử lại trong cửa sổ 5 phút. Không dùng như báo thức khẩn cấp.
- Xem [giới hạn Workers Free](https://developers.cloudflare.com/workers/platform/limits/) và [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/). Không cần bật thanh toán Firebase.
- Kiểm tra tại máy bằng `npm test` và `npm run check` trong thư mục Worker. Các bài test không gửi thông báo thật.
