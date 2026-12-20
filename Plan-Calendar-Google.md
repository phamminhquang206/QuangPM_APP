# FlowHub — Lịch tuần, tháng, Gantt và Google Calendar

**Trạng thái hiện tại** — Dịch vụ lịch đã chuyển sang [Cloudflare Worker và D1](./_worker/README.md) dùng chung với Web Push. Google Calendar API đã bật. Không cần nâng Firebase lên Blaze. Bản web local dùng tài khoản thật tại `http://localhost:5190/#calendar`. Các cổng 5181–5183 vẫn dùng dữ liệu giả. Không tự đồng bộ việc cũ. Chưa xác minh kết nối với tài khoản Google cá nhân hoặc phát hành bản web lên GitHub Pages.

**Phạm vi đồng bộ** — Chế độ hiện tại dùng phiên đăng nhập Google của Firebase. Khi tải lại hoặc hết phiên, người dùng cần cấp lại quyền. Google giữ lịch và nhắc đã đặt, còn thay đổi chỉ được đối chiếu khi có phiên hoạt động. Các phần Firebase Functions bên dưới là phương án ban đầu, không được triển khai.

### Phạm vi đang chạy local

- Tất cả → Dòng thời gian có Tuần, Tháng và Gantt. Có thể chọn ngày hoặc kéo khoảng giờ trong tuần để mở biểu mẫu. Việc chưa có ngày nằm trong khay riêng. Trên màn hình nhỏ, chọn số ngày để xem chi tiết.
- Tạo nhanh → Lặp lại → Hằng ngày, Hằng tuần hoặc Hằng tháng → Chọn lịch lặp → Lưu. Mẫu dùng giờ Việt Nam, có thể đặt ngày kết thúc. Từng kỳ có trạng thái riêng trong Hôm nay và lịch Tuần/Tháng. Gantt vẫn dùng các To-do độc lập.
- Worker xử lý kết nối, đối chiếu hai chiều, chọn kênh nhắc và xem lịch khác khi cấp thêm quyền. Đã thử với Firestore Emulator, Google giả lập và Miniflare. Phiên bản Worker thật đã được kiểm tra endpoint và cấu hình. Chưa gửi nhắc thử đến thiết bị thật.
- To-do mới có lịch được chọn đồng bộ mặc định sau khi kết nối. Có thể bỏ chọn khi tạo hoặc tắt mặc định trong cài đặt. Việc cũ chưa liên kết cần chọn thủ công. Chưa xuất theo khoảng hoặc chia sẻ mô tả. Dùng múi giờ Việt Nam. Cấu trúc bản ghi bên dưới là thiết kế mở rộng. Bản thử gộp trạng thái và liên kết vào một tài liệu riêng mỗi UID.

## 1. Quyết định sản phẩm

Phát hành lịch nội bộ trước. Khi lịch đã ổn định, bật kết nối Google theo từng tài khoản, thử đồng bộ trên lịch riêng **FlowHub**. Mặc định chưa kết nối, chưa xuất dữ liệu cũ. Người dùng có thể ngắt kết nối và tiếp tục dùng lịch nội bộ.

| Vị trí | Hành vi |
|---|---|
| To-do → Hôm nay → Dòng thời gian | Giữ lịch 24 giờ, cột chưa xếp giờ, thao tác 15 phút, Focus, kiểm tra hoàn thành và lịch cục bộ. Thêm lớp sự kiện Google nếu đã kết nối. |
| To-do → Tất cả → Dòng thời gian | Bộ chọn **Tuần / Tháng / Gantt**, nút hôm nay, kỳ trước/sau, chọn ngày và bộ lọc nguồn. Không thêm tab chính. |
| Gantt | Giữ biểu đồ 7 ngày, 14 ngày, tháng, tiến độ, việc con và nhóm ngoài kỳ. Kéo hai mép sửa ngày, kéo thân dời cả khoảng, xem trước và Lưu/Hủy như hiện tại. |
| Bảng thẻ và Danh sách | Dùng chung To-do. Chỉ hiện sự kiện Google ở đây sau khi chuyển thành task có liên kết. |
| Cài đặt → Lịch | Kết nối, tài khoản Google đang dùng, lịch nguồn, phạm vi, lần đồng bộ thành công, hàng đợi, lỗi, xung đột, đồng bộ ngay, tạm dừng, ngắt kết nối. |

Giữ Gantt cho người đang dùng Dòng thời gian cũ khi chưa có lựa chọn mới. Tài khoản mới mặc định Tháng. Lưu kiểu xem, bộ lọc theo UID trên thiết bị, giữ ngày đang xem khi đổi Tuần ↔ Tháng ↔ Gantt. Không ghi đè `flowhub_todo_view`, `flowhub_layout_*` hoặc lựa chọn thu gọn thanh bên.

### Tuần

- Bắt đầu thứ Hai, kết thúc Chủ nhật. Tiêu đề ngày và hàng cả ngày cố định. Lưới 24 giờ, vạch giờ hiện tại, làm nổi hôm nay. Tách sự kiện trùng giờ thành các cột, chia đoạn qua nửa đêm nhưng giữ một ID.
- Nhấp ô trống tạo việc 30 phút, kéo chọn khoảng 15 phút, tự điền **ngày của cột** vào popup. Kéo ngang đổi ngày, dọc đổi giờ, kéo cạnh dưới đổi thời lượng. Khi kéo qua mép vùng xem, tự cuộn và hiển thị giờ dự kiến. Escape, mất con trỏ hoặc Hủy phục hồi nguyên trạng.
- Cột chưa xếp giờ hiển thị việc theo ngày được chọn. Việc hoàn toàn chưa có ngày nằm trong khay riêng. Kéo một việc chưa có ngày phải xem trước thay đổi ngày, nhắc nhở và trạng thái xuất Google. Không tự đặt hạn cho việc đã có hạn.
- Nhấp task mở chi tiết, có Focus và checklist. Nhấp sự kiện ngoài mở thông tin và liên kết đến Google. Không biến sự kiện thành task chỉ vì người dùng mở nó.

### Tháng

- Lưới 7 cột, 4–6 hàng theo tháng, ngày liền kề mờ hơn. Hiển thị việc cả ngày và nhiều ngày trước, sau đó việc có giờ. Thanh nhiều ngày chia ở ranh giới tuần, chỉ hai đầu thật có tay kéo.
- Kéo cả thanh giữ nguyên độ dài. Kéo mép thay đổi một đầu. Việc có giờ giữ giờ địa phương. Nếu bị đảo thứ tự, báo lỗi và yêu cầu sửa trước khi lưu. Nhấp ngày mở danh sách ngày và nút tạo nhanh, nhấp vùng trống để tạo việc theo ngày.
- Đo số dòng theo chiều cao ô. Mở “+N việc khác” để xem đủ, kể cả việc đã xong nếu bộ lọc cho phép. Mỗi task chỉ được đếm một lần trong một ngày. Cho phép đi từ ngày sang Tuần hoặc Hôm nay nếu đúng ngày hiện tại.

### Thiết bị và khả năng sử dụng

- Đo theo chiều rộng vùng lịch sau sidebar. Trên PC lớn, tận dụng chiều rộng cho 7 cột và khay bên. MacBook 13 inch và Y700 ngang cho phép thu gọn khay thành ngăn mở theo yêu cầu. Không ép thanh công cụ tràn trang.
- Màn hình hẹp hiện đang bị ép về Danh sách trong `TodoPlanner.render()`. Mở riêng lựa chọn Lịch trên điện thoại. Tháng dùng chấm màu, số việc và danh sách dưới ngày đang chọn. Tuần hiển thị 1–3 ngày với dải chọn đủ 7 ngày. Gantt giữ cột tên cố định, cuộn ngang trong biểu đồ.
- Chạm để mở, nhấn giữ để kéo, cuộn bình thường khi chưa giữ. Có cách chỉnh bằng biểu mẫu cho mọi thao tác kéo. Hỗ trợ bàn phím, focus rõ, nhãn nguồn và trạng thái bằng chữ, sáng/tối. Popup thành bảng trượt trên điện thoại.

### Một việc lặp theo ngày, tuần, tháng

- Tách ba khái niệm trong giao diện. Việc lặp liên tục có một mẫu và lịch sử từng kỳ. Tạo nhiều bản sao là các To-do độc lập. Nhắc lặp chỉ thay đổi thông báo.
- Dùng mẫu `kind=repeat` trong `activityTemplates`. Hằng ngày, cùng thứ mỗi tuần hoặc cùng ngày mỗi tháng theo ngày bắt đầu. Chọn được ngày kết thúc tính cả ngày đó, bỏ trống để tiếp tục. Ngày 29–31 nếu tháng ngắn thì dùng ngày cuối tháng và quay về mốc gốc ở tháng sau. Giữ riêng các chỉ tiêu X ngày mỗi tuần/tháng cũ.
- Mỗi kỳ dùng khóa ID mẫu và ngày Việt Nam. Chỉ tạo entry khi ghi nhận tiến độ. Xem trước các kỳ ở Tuần, Tháng, mở lại hoặc tích một ngày không ảnh hưởng ngày khác. Sửa tên hoặc giờ từ kỳ tới vẫn giữ thứ/ngày gốc. Dừng lịch bằng lưu trữ phiên bản mới, giữ mọi bản ghi cũ.
- Không đổi các task cũ thành mẫu, không tạo bản sao Google tự động, không cộng XP nếu chưa có liên kết hợp lệ. Nhắc mẫu khi app mở vẫn độc lập với lựa chọn kênh dành cho task đã đồng bộ.

## 2. Các bất biến dữ liệu

| Nguồn hiện tại | Quy tắc bắt buộc |
|---|---|
| `users/{uid}/data/todos` | Giữ `items`, `topics`, ID, thứ tự, ngày, trường lạ, checklist, trạng thái, lịch nhắc, snooze, liên kết và lịch sử hiện có. Không chuyển sang cấu trúc mới. Mở lịch hoặc kết nối không ghi lại tài liệu này. |
| `flow-sync.js`, `TodoPlanner.mergeRows` | Tiếp tục dùng hàng đợi và giao dịch hiện có. Không xóa `flowhub_pending:*`. Không phát lệnh Google từ bản nháp hoặc dữ liệu chưa được Firestore xác nhận. |
| `flowhub_day_plan:{uid}` | Đọc được cả chuỗi giờ và đối tượng giờ/thời lượng. Đây là lịch riêng trên máy cho từng ngày. Không đưa lên Google, không dùng nó để ghi đè ngày gốc. Muốn đồng bộ một khung giờ cục bộ phải chọn lưu thành lịch To-do rõ ràng. |
| `activityTemplates`, `activityEntries` | Tính theo phiên bản quy tắc của từng ngày và sổ ghi nhận hiện có. Không tạo hàng loạt bản ghi cho ngày tương lai. Không sửa thống kê, streak hay dữ liệu Focus. |
| `freedom2027/{uid}` và các nhánh con | Giữ nguyên `planJson`, `days/{date}.done[index]`, ngày nghỉ, tuần, mục tiêu, XP, liên kết, đóng góp. Không tự khởi tạo Freedom, đổi chỉ số nhiệm vụ hoặc ghi từ Google. |
| Sự kiện Google | Lưu riêng. Không cộng vào tiến độ To-do, XP, Focus, thống kê thói quen hoặc kích hoạt nhắc To-do khi chưa chuyển thành việc. |

**Tài khoản thường là trường hợp kiểm thử bắt buộc ở mọi giai đoạn.** Calendar có quyền riêng, độc lập với quyền Freedom, quyền thông báo và nhà cung cấp đăng nhập Firebase. Khi không có Freedom, không phát sinh truy vấn Freedom mới, không có nút, bộ lọc, chỗ trống hay lỗi chờ quyền. Nếu người dùng tắt Freedom, đổi UID hoặc mất quyền trong khi đang xem, hủy listener và bỏ kết quả bất đồng bộ của phiên cũ.

### Freedom và thói quen trên lịch

- Hôm nay tiếp tục dùng `plannerToday(uid)`, tôn trọng chế độ tắt/chỉ đọc/ghi và tùy chọn hiện trong Hôm nay. Nhiệm vụ màu cam có XP. Chỉ thao tác tích hợp lệ mới gọi luồng hoàn thành hiện có.
- Tuần và Tháng có bộ lọc riêng, mặc định ẩn Freedom để tránh lặp quá nhiều. Chỉ dùng sau khi workspace đã xác nhận quyền và người dùng bật. Tách hàm chiếu theo ngày từ `dailyQuests(plan, day, record)`. Đọc trong khoảng nhìn thấy, giữ index gốc, ẩn nhiệm vụ nghỉ, loại bản trùng với thói quen đã liên kết. Không có giờ thì hiện ở hàng cả ngày hoặc tổng số trong ô.
- Ngày quá khứ ưu tiên dữ liệu đã ghi, thiếu dữ liệu lịch sử thì ghi rõ chưa có bản ghi. Ngày tương lai chỉ dự kiến. Chỉ cho xem ngoài hôm nay, mở Freedom để xử lý theo luồng cũ. Nếu lỗi quyền hoặc tải chậm, lịch To-do vẫn dùng được.
- Gantt chỉ quản lý thanh có ngày của To-do. Đợt đầu không xuất Freedom hay thói quen lên Google. Đợt sau có thể cho xuất **bản sao theo ngày đã chọn** với consent riêng, tuyệt đối không suy diễn XP hoặc hoàn thành từ sự kiện.

## 3. Kiến trúc đề xuất

### Trình duyệt

1. Tạo `calendar-core.js` thuần cho ngày dân sự, tuần, tháng, chia đoạn, xếp chồng và chuyển đổi kiểu thời gian. Mỗi mục hiển thị có khóa nguồn ổn định, loại, ngày/giờ, quyền sửa, tham chiếu gốc. Không đưa đối tượng hiển thị vào `app.tasks`.
2. Tạo `calendar-views.js`, `calendar.css` cho Tuần/Tháng. Dùng chung popup, logic chọn giờ, kéo và kiểm tra khoảng hợp lệ từ `todo-planner.js`. Mở rộng `quickAdd` nhận ngày đích thay vì luôn lấy hôm nay. Giữ `timeline()` và `dragBar()` cho Gantt.
3. Tạo `calendar-client.js` cho kết nối, trạng thái, cache trong bộ nhớ theo UID, tải phạm vi theo nhu cầu và xử lý xung đột. Xóa cache giao diện khi đăng xuất. Không lưu token Google ở trình duyệt. Không thêm API OAuth hoặc sự kiện riêng tư vào cache của service worker.
4. `app.js` quản lý vòng đời tài khoản, gọi luồng lưu hiện tại. `index.html` và `sw.js` cập nhật tài nguyên cùng phiên bản. Khi tắt cờ lịch, mọi đường dẫn cũ vẫn hoạt động.

### Backend

Đề xuất một dịch vụ Firebase Functions riêng cho Calendar để nhận thay đổi Firestore ngay khi app đóng. Đây là hạ tầng mới, cần đánh giá chi phí, quyền triển khai và vùng chạy trước khi bật. Worker hiện tại trong `_worker/worker.js` có danh sách UID cho Web Push và không có phiên Firebase của người dùng khi Cron chạy. Giữ Worker nhắc việc độc lập. Nếu chọn Cloudflare, phải bổ sung nguồn thay đổi Firestore đáng tin cậy và xác thực máy chủ tương đương trước khi bật đồng bộ nền.

- Endpoint xác thực Firebase ID token, lấy UID từ token, không nhận UID tùy ý từ client. OAuth bắt đầu bằng POST, callback HTTPS kiểm tra state một lần có hạn dùng, khóa vào UID và phiên, dùng PKCE khi phù hợp. Đổi code ở máy chủ. Hiển thị đúng tài khoản Google đã chọn, cho phép khác email đăng nhập FlowHub. Chỉ cho một kết nối Google hoạt động trên mỗi UID ở bản đầu.
- Bật Calendar API, cấu hình consent screen, redirect URI riêng cho dev và production, người thử nghiệm và xác minh scope theo yêu cầu của Google. Đăng nhập Firebase hiện tại không tự mở quyền lịch. Dùng [OAuth phía máy chủ với offline access](https://developers.google.com/identity/protocols/oauth2/web-server) cho đồng bộ nền. Lưu refresh token mã hóa bằng khóa quản lý riêng, không trả về client, không ghi log. Khi mất quyền, dừng hàng đợi và yêu cầu kết nối lại.
- Chỉ xin [`calendar.app.created`](https://developers.google.com/workspace/calendar/api/auth) để tạo và quản lý lịch riêng. Nếu bật xem lịch khác mới xin `calendar.calendarlist.readonly` và `calendar.events.readonly`. Chỉ đồng bộ lịch người dùng chọn. Không xin quyền sửa lịch chính. Kiểm thử tài khoản từ chối một phần quyền.
- Tách dữ liệu máy chủ khỏi `/users/{uid}/**` vì rules hiện tại cho chính người dùng ghi toàn bộ nhánh đó. Dùng `calendarPrivate/{uid}` chỉ backend, kiểm thử từ chối mọi client. Dữ liệu hiển thị trả qua API có kiểm tra UID. Tài khoản dịch vụ dùng quyền tối thiểu, chỉ cho phép thao tác theo đường dẫn đã định. Không cấp đường dẫn đọc Freedom cho luồng Calendar.
- Firestore trigger trên `users/{uid}/data/todos` kiểm tra kết nối và phạm vi, so projection từng ID, xếp việc vào hàng đợi. Không gọi Google trong transaction. [Trigger có thể lặp hoặc sai thứ tự](https://firebase.google.com/docs/functions/firestore-events), nên đọc lại phiên bản hiện hành trước khi gửi. Cron lấy thay đổi Google, xử lý retry và đối soát liên kết. Mục tiêu bản thử nghiệm 1–5 phút khi dịch vụ bình thường, có nút đồng bộ ngay, đo thực tế trước khi cam kết.

### Trạng thái đồng bộ riêng

| Bản ghi dưới `calendarPrivate/{uid}` | Dữ liệu tối thiểu |
|---|---|
| Kết nối | Google subject, connectionId, thế hệ kết nối, tham chiếu bí mật, scope đã cấp, calendarId do app tạo, múi giờ, trạng thái, lần thành công |
| `calendars/{key}` | calendarId, quyền, lựa chọn hiển thị, cursor, phiên quét, trạng thái phân trang |
| `links/{key}` | taskId, calendarId, eventId, định danh kết nối, phiên bản ETag, bản chung gần nhất của các trường đã đồng bộ, trạng thái, cờ ngăn tái tạo |
| `events/{key}` | Cache tối thiểu của sự kiện, thời gian, loại, trạng thái, phiên bản và ID ngoại lệ lặp. Không lưu danh sách người tham dự nếu không cần. |
| `jobs/{key}` | Khóa chống lặp, loại hành động, phiên bản dự kiến, số lần thử, thời điểm thử lại, thời hạn giữ việc |
| `conflicts/{key}` | Trường xung đột, hai giá trị và phiên bản, trạng thái xử lý, hạn lưu |

Tạo chỉ mục hai hướng theo UID + kết nối + taskId và UID + kết nối + calendarId + eventId. Khóa liên kết được đặt trong giao dịch để một task không sinh hai sự kiện. Bỏ qua và báo lỗi riêng cho ID thiếu hoặc trùng. Không xác định quyền hoặc ghép dữ liệu chỉ bằng email, tiêu đề, ngày giờ hay metadata do Google gửi về.

## 4. Hợp đồng đồng bộ hai chiều

### Kết nối lần đầu

1. Hiện rõ quyền và nội dung sẽ chia sẻ. Sau xác nhận, tạo một lịch riêng tên **FlowHub** và giữ calendarId. Khi kết nối lại cùng tài khoản, kiểm tra ID trước. Nếu mất lịch/quyền, tạm dừng thay vì tự tạo bản khác.
2. Đọc lịch riêng, lập danh sách sự kiện và liên kết đã biết. Chưa gửi việc cũ. Đề xuất mặc định chỉ xuất việc mới có lịch sau thời điểm bật. Người dùng có thể chọn từng task hoặc khoảng ngày, xem trước số lượng, nội dung và việc bỏ qua rồi xác nhận. Không tự xuất việc đã xong, không có ngày, ghi chú hoặc việc trước mốc bật chỉ vì nó được chỉnh sửa.
3. Đối soát trước khi ghi. Sự kiện chưa liên kết được hiển thị một lần trong lớp Google. Cho phép liên kết với task có sẵn hoặc tạo To-do từ sự kiện hợp lệ trong lịch riêng. Không tạo lại sự kiện khi chuyển. Dữ liệu lịch cá nhân bên ngoài chỉ đọc.
4. Mỗi task có tùy chọn “Đồng bộ Google Calendar”. Mặc định chia sẻ tiêu đề và thời gian. Mô tả cần bật riêng và có xem trước. Không đưa checklist, ID nội bộ, chủ đề riêng tư, lịch sử, dữ liệu Notes, Freedom hoặc Focus vào nội dung Google.

### Quy tắc ánh xạ

| Tình huống | Cách xử lý |
|---|---|
| Task có đủ ngày giờ hợp lệ | Dùng start/end dạng dateTime có múi giờ IANA và độ lệch tương ứng. Chuyển ngược theo múi giờ đã chọn, bảo toàn phút, kiểm tra qua đêm và DST. |
| Chỉ có ngày, cả ngày hoặc nhiều ngày | To-do tính cả ngày cuối, [Google loại trừ ngày kết thúc](https://developers.google.com/workspace/calendar/api/v3/reference/events). Ví dụ 10–12/5 thành start.date 10/5 và end.date 13/5. Tính bằng ngày dân sự, không cộng cố định 24 giờ. |
| Chỉ có hạn, chỉ có giờ bắt đầu, khoảng 0 phút hoặc ngày cũ mơ hồ | Không bịa thời lượng hoặc sửa ngày gốc. Cho xem ở khay hạn tương ứng, yêu cầu chọn cả ngày hoặc giờ cụ thể trước khi xuất. Nhận diện ngày đơn thuần và các mốc 00:00/23:59 cũ bằng dữ liệu gốc và ngữ cảnh, cho xác nhận trường hợp mơ hồ. |
| Task đổi tên hoặc giờ ở FlowHub | Gửi đúng trường thay đổi của sự kiện đã liên kết. Gantt, Tuần, Tháng và popup đều dùng chung quy tắc sau khi Lưu. |
| Sự kiện liên kết đổi tên hoặc giờ ở Google | Áp dụng phần không xung đột qua giao dịch đọc tài liệu mới nhất, tìm duy nhất taskId, cập nhật đúng trường. Không thay cả task bằng payload Google. Gửi thông báo làm mới lịch nhắc qua luồng tin cậy. |
| Đánh dấu xong hoặc mở lại | FlowHub làm chủ trạng thái. Có thể hiển thị ✓ ở tiêu đề lịch riêng, lưu dấu do app thêm để bỏ đúng một lần khi mở lại. Không suy diễn hoàn thành từ tên, màu, việc hết giờ hay trạng thái cancelled. |
| Xóa sự kiện trên Google | Giữ task, ngày, checklist, lịch sử và reminder. Đánh dấu mất liên kết, chặn tự xuất lại. Có nút liên kết lại. Xóa cả lịch hoặc mất quyền thì dừng kết nối, không xử lý như hàng loạt lệnh xóa. |
| Xóa task tại FlowHub | Giữ xác nhận xóa task hiện hành. Mặc định gỡ liên kết và giữ sự kiện. Chỉ xóa sự kiện do app quản lý khi người dùng chọn rõ, kiểm tra ETag và quyền. Không hồi sinh task từ sự kiện còn lại. |
| Sự kiện mới trên Google | Hiện trên Tuần, Tháng, Hôm nay. Trong lịch riêng cho phép “Tạo task có liên kết”. Có thể bật tự nhập riêng cho sự kiện đơn thông thường sau giai đoạn thử. Không tự nhập lịch cá nhân. |
| Google lặp và ngoại lệ | Hiển thị các lần trong kỳ qua [instances hoặc singleEvents](https://developers.google.com/workspace/calendar/api/guides/recurringevents). Nhận diện bằng lịch, recurringEventId và originalStartTime, kể cả lần đã dời. Bản đầu chỉ đọc chuỗi lặp, sinh nhật, vắng mặt, sự kiện có khách hoặc loại đặc biệt. Nếu sự kiện liên kết đổi thành chuỗi hay thêm khách thì dừng ghi, báo người dùng. |
| Lặp từ FlowHub | `occurrences()` đã sinh các task ID riêng. Xuất từng ID độc lập, không sinh thêm RRULE. Không chuyển nhắc lặp hoặc thói quen thành chuỗi Google. |

### Nguồn thông báo

Cài đặt → Lịch → Nguồn thông báo. Lưu lựa chọn theo UID và kết nối, áp dụng cho các task liên kết với sự kiện do FlowHub quản lý. Khi kết nối lần đầu, đề xuất **Chỉ Google Calendar** và giải thích các mốc trước khi người dùng xác nhận. Giữ nguyên lựa chọn cũ khi kết nối lại. Chưa kết nối hoặc task chưa liên kết thì giữ nguyên FlowHub, không xuất dữ liệu và không đòi quyền Google. Không thay đổi công tắc Web Push hoặc quyền hệ điều hành của người dùng.

| Lựa chọn | FlowHub | Sự kiện trên lịch riêng của Google |
|---|---|---|
| Chỉ FlowHub | Giữ quy tắc cũ, kể cả mốc trễ | Không đặt nhắc |
| Chỉ Google Calendar | Dừng gửi khi Google đã xác nhận đúng phiên bản | Popup trước giờ theo leadMinutes và đúng giờ |
| Cả hai | Giữ các mốc cũ | Popup trước giờ và đúng giờ, cảnh báo có thể nhận hai lần |
| Tắt thông báo | Không phát với việc đã liên kết, giữ cấu hình task để có thể bật lại | Không đặt nhắc |

- Chỉ gửi nhắc nếu task đã bật nhắc và còn hiệu lực. Không tự bật nhắc cho việc cũ. Áp dụng [reminders.useDefault và overrides](https://developers.google.com/workspace/calendar/api/concepts/reminders) ở từng sự kiện riêng. Không chỉnh mặc định của lịch, không gửi thư mời, không thay đổi nhắc của sự kiện cá nhân hoặc người khác. Google chỉ hỗ trợ [mốc trước hoặc đúng giờ bắt đầu](https://developers.google.com/workspace/calendar/api/v3/reference/events). Nhắc trễ 5 phút và hoãn nhắc vẫn thuộc FlowHub. Không tự đổi nhắc theo hạn chót thành nhắc theo giờ bắt đầu. Với hạn khác giờ bắt đầu, cả ngày, snooze hoặc nhắc lặp chưa ánh xạ được, báo rõ và giữ FlowHub trừ khi chọn tắt.
- Dùng cùng một chính sách cho giao diện, service worker, Worker đẩy và backend. Trạng thái bàn giao lưu riêng theo taskId, connectionId, phiên bản, mốc giờ, cấu hình và ETag. Chỉ ngừng nhắc FlowHub cho chế độ Google sau khi xác minh liên kết còn hiệu lực và Google đã nhận đúng mốc. Khi thay đổi giờ, phải cập nhật cả lịch và hàng đợi D1, hủy timer cũ, không ghi lại các trường stage, lastTriggered hay lịch sử để đổi kênh.
- Khi Google chưa phản hồi, lỗi token hoặc mất quyền, khôi phục FlowHub cho việc còn hiệu lực theo quyền thiết bị hiện có. Tôn trọng lựa chọn tắt khi liên kết còn tồn tại. Không phát lại mốc đã qua. Nếu chưa thể xóa nhắc cũ phía Google, báo khả năng nhắc trùng. Khi ngắt kết nối chủ động, đề nghị dọn nhắc do app tạo trước khi thu hồi quyền, giải thích việc trở về quy tắc FlowHub. Không xóa task hoặc sự kiện.
- Khi Google dời giờ, tái tính theo quy tắc gốc của `calendarBlock`, `leadMinutes`, giờ bắt đầu hoặc hạn. Kiểm tra Worker nhận revision mới khi app đóng. Không bật đồng bộ ghi thật cho đến khi cơ chế bàn giao nhắc nền hoạt động và có thể quay lui. Không cấp quyền push cho tài khoản chưa bật.
- Đợt 0 viết kiểm thử chính sách. Đợt 4 thêm bộ chọn khi cấu hình OAuth khả dụng. Đợt 5–6 kết nối API, xử lý phản hồi và chuyển kênh ở cả ba nơi gửi. Đợt 7 thử đủ bốn lựa chọn với việc có và không có nhắc, Google bị thu hồi quyền, ngắt mạng, đổi UID, thay đổi giờ, hoàn thành/mở lại, app đóng và thiết bị không cho thông báo. Google nhận cấu hình không bảo đảm thiết bị hiển thị khi người dùng đã chặn thông báo.

**Múi giờ** — To-do cũ lưu thời gian địa phương, Freedom và Worker có quy ước giờ Việt Nam. Xác nhận múi giờ lịch khi kết nối, đề xuất Asia/Ho_Chi_Minh cho tài khoản đang dùng giờ Việt Nam. Không đổi hàng loạt ngày cũ khi máy đổi múi giờ. Hiển thị cảnh báo trước khi đồng bộ giờ không tồn tại hoặc bị trùng do DST.

## 5. Tránh nhân bản, ghi đè và mất dữ liệu

- **Chiều đi** — Gộp thay đổi cùng ID sau khi lưu. Giữ một khóa thao tác và [ID sự kiện ổn định khi insert](https://developers.google.com/workspace/calendar/api/guides/create-events). Nếu mạng mất sau khi Google đã tạo, đọc lại ID trước khi thử lại. Khi gặp 409 kiểm tra liên kết hợp lệ, không chiếm sự kiện khác. Chỉ PATCH trường được phép và dùng [If-Match với ETag](https://developers.google.com/workspace/calendar/api/guides/version-resources).
- **Chiều về** — Đồng bộ ban đầu rồi dùng [syncToken](https://developers.google.com/workspace/calendar/api/guides/sync) riêng từng lịch. Lưu cursor cuối sau khi xử lý đủ trang và ghi bền vững các công việc cần làm. Giữ bộ tham số ổn định, không dùng timeMin/timeMax khi [events.list có syncToken](https://developers.google.com/workspace/calendar/api/v3/reference/events/list). Tách truy vấn phạm vi hiển thị khỏi luồng thay đổi. Với lịch ngoài chỉ đọc, ưu tiên tải đúng kỳ và làm mới cache, không sao chép toàn bộ lịch cá nhân.
- **410** — Xây cache mới riêng, giữ nguyên liên kết, hàng đợi, lịch sử và bản chung để đối chiếu. Chỉ đổi cache sau khi quét thành công. Không suy diễn xóa từ trang thiếu dữ liệu hoặc từ sự kiện ngoài phạm vi.
- **Chống vòng lặp** — So sánh projection đã chuẩn hóa với bản chung. Ghi nhận nguồn và revision cùng giao dịch khi cập nhật Firestore. Một thay đổi do Google vừa nhập không tạo lệnh xuất ngược. Bỏ job cũ sau ngắt kết nối bằng thế hệ kết nối.
- **Sửa đồng thời** — So sánh bản chung, To-do hiện tại và Google mới nhất. Trường độc lập thì gộp. Ngày bắt đầu, kết thúc, cả ngày và múi giờ là một nhóm. Nếu cả hai sửa khác nhau, ETag 412 hoặc xóa trong lúc sửa, tải lại rồi hiển thị hai phiên bản. Người dùng chọn giữ FlowHub, giữ Google hoặc tách liên kết. Đọc lại phiên bản trước khi áp dụng. Không dùng “bên mới nhất thắng”.
- **Ngoại tuyến** — Chờ FlowSync xác nhận, giữ trạng thái “Chưa đồng bộ”. Khi reconnect, nếu thay đổi Google đụng bản nháp cục bộ, giữ bản nháp để so sánh hoặc khôi phục. Lỗi một sự kiện không chặn lịch còn lại. 429, 5xx và lỗi mạng thử lại có giãn cách, giới hạn số lần. 401 thử làm mới token, mất quyền thì dừng. Không log nội dung, token hay URL chứa mã xác thực.
- **Ngắt kết nối** — Khóa job mới, vô hiệu hóa phiên, dừng retry, thu hồi quyền OAuth theo lựa chọn, xóa token và cache Google. Giữ task và sự kiện trên Google. Nêu rõ chính sách giữ/xóa metadata chống trùng khi nối lại. Nếu xóa mọi metadata thì lần nối lại phải đối soát thủ công trước khi xuất lại.

## 6. Thứ tự triển khai và điều kiện qua từng giai đoạn

Mỗi giai đoạn là một thay đổi có thể bật/tắt độc lập. Ước lượng theo ngày công của một người đã quen repo, chưa tính chờ xét duyệt Google, cấu hình hạ tầng và phản hồi thử nghiệm.

| Đợt | Công việc và bàn giao | Điều kiện qua đợt | Ước lượng |
|---|---|---|---|
| 0 | Chốt schema cũ, fixture ẩn danh, so sánh trước/sau, kiểm tra khôi phục trên emulator, cờ tính năng mặc định tắt | Mở rồi tắt lịch không ghi dữ liệu nghiệp vụ, khôi phục đúng bản mẫu | 1–2 |
| 1 | Tách phép tính lịch, nguồn dữ liệu và bộ chọn Tuần/Tháng/Gantt. Giữ preference cũ, thêm điều hướng ngày | Test ngày biên, đổi chế độ không nhân đôi và không làm mất việc, Gantt cũ qua kiểm thử | 2–3 |
| 2 | Tuần, khay chưa xếp, cả ngày, kéo chọn, dời, co giãn, popup, việc chồng giờ, mobile | Tạo đúng ngày đích, hủy không ghi, lưu mở lại đúng, không đổi lịch gốc Freedom | 3–5 |
| 3 | Tháng, thanh nhiều ngày, +N, bộ lọc, lịch thói quen và Freedom tùy chọn, rà soát responsive | Demo local cả hai loại tài khoản, không cần Google. Đây là mốc thử UI đầu tiên | 3–5 |
| 4 | Dự án thử độc lập, OAuth, kết nối/ngắt, token, phân quyền, bản xem trước, API và nhật ký tối thiểu | Từ chối quyền vẫn dùng app, đổi UID không lộ sự kiện, chưa ghi Google tự động | 3–5 |
| 5 | Xuất có chọn lọc, trigger, hàng đợi, chống trùng, ETag, cập nhật thời gian/tiêu đề, đồng bộ nhắc đẩy | Chạy lặp, timeout sau tạo và sửa từ hai thiết bị chỉ còn một sự kiện | 3–5 |
| 6 | Nhập lịch riêng, cache gia tăng, xem lịch cá nhân, xử lý xung đột, xóa, chuyển sự kiện thành task, đối soát | Thử cả hai chiều khi app mở/đóng, token hết hạn, lịch mất quyền và dữ liệu xung đột | 5–8 |
| 7 | Thử riêng trên tài khoản Google test, theo dõi lỗi, phục hồi, test hồi quy và phát hành theo nhóm | Không mất task/lịch sử, không rò dữ liệu, có thể tắt riêng hai chiều đồng bộ | 2–4 |

Tổng dự kiến **22–37 ngày công**. Đợt 0–3 khoảng **9–15 ngày công** có thể thử và phát hành độc lập. Chỉ bắt đầu ghi vào lịch Google thật sau khi người dùng đã chủ động kết nối và chọn phạm vi.

### API dự kiến

- `POST /calendar/connect`, `GET /calendar/callback`, `GET /calendar/status` cho vòng đời OAuth. Callback trả về trang đã cho phép, không truyền token qua URL.
- `GET /calendar/sources`, `GET /calendar/events?from=…&to=…` cho nguồn đã chọn và phạm vi giới hạn. Kiểm tra quyền từng lịch.
- `POST /calendar/preview`, `POST /calendar/links`, `POST /calendar/unlink`, `POST /calendar/sync` cho xem trước, liên kết, gỡ và làm mới. Mọi lệnh ghi có khóa chống lặp.
- `GET /calendar/conflicts`, `POST /calendar/conflicts/{id}/resolve`, `POST /calendar/pause`, `POST /calendar/disconnect`. Không có endpoint ghi trực tiếp vào Freedom.

## 7. Kiểm thử và phát hành

### Ma trận bắt buộc

| Nhóm | Kịch bản | Kết quả cần xác minh |
|---|---|---|
| Tài khoản | Không Freedom / có Freedom / tắt Freedom, mỗi loại thử Google bật, tắt, từ chối, hết quyền | Cùng nghiệp vụ To-do. Tài khoản thường không có yêu cầu đọc Freedom do lịch tạo, không hiển thị điều khiển ẩn hoặc lỗi 403. |
| Cách ly | A tải lịch rồi logout, B đăng nhập cùng máy, callback hoặc job A đến muộn | Không hiển thị dữ liệu A trong B, không ghi nhầm tài khoản, không gắn nhầm lịch Google. |
| Dữ liệu cũ | Thiếu ngày, thiếu ID, ID trùng, trường lạ, snooze, checklist, task đã xong, ngày nghỉ, hoạt động liên kết, XP, ngày cục bộ cũ | Mở lịch, đổi kiểu, kết nối không làm thay đổi snapshot cũ. Khi sửa chỉ có các đường dẫn được phép thay đổi. |
| Lịch | 29/2, đổi năm, tháng 6 hàng, tuần qua tháng, 23:45–00:15, DST, các khoảng liền nhau hoặc chồng nhau | Không lệch ngày, không nhân bản thanh hoặc cộng đếm hai lần. Kiểm tra đầu và cuối được kéo độc lập. |
| Hai chiều | Tạo/sửa từ mỗi bên, hoàn thành/mở lại, hủy, xóa lịch, xóa sự kiện, đổi ID, tác vụ chậm và ngoại tuyến | Một liên kết hợp lệ, không vòng lặp, không xóa dây chuyền, có đường xử lý xung đột. |
| Hạ tầng | 401/403/404/409/410/412/429/5xx, lỗi trang thứ hai, mất mạng sau insert, job lặp/sai thứ tự, thu hồi token | Không bỏ qua thay đổi, không ghi đè im lặng, không tạo sự kiện thứ hai, không cấp quyền vượt phạm vi. |
| Nhắc việc | Trước 5/10/15/30 phút, đổi giờ trên Google khi đóng app, snooze, task lặp và hoàn thành | Không phát lịch cũ, không trùng nhắc ngoài cấu hình, giữ các lần đã ghi nhận. |
| UI | 320, 390, 768, 853, 1024, 1280, 1440, 1920, 2560 và 3840 px, scale 125–150%, sáng/tối, xoay màn hình | Chỉ vùng lịch cần thiết được cuộn, nút dùng được bằng chuột, cảm ứng và bàn phím. Kiểm tra thực tế trên MacBook, Y700 và PC 4K khi có thiết bị. |

### Bộ kiểm thử và bằng chứng

- Tạo `tests/calendar-core.test.cjs`, `tests/calendar-sync.test.cjs`, `tests/calendar-browser.cjs`. Dùng Google API giả lập lỗi và Firestore Emulator. Chạy lại `tests/today.test.cjs`, `tests/flow-sync.test.cjs`, `tests/freedom*.test.cjs`, activity, Focus, browser planner và Worker. Chạy môi trường thử Google thật bằng lịch rỗng riêng sau khi giả lập qua.
- Dữ liệu mẫu gồm tài khoản không có bất kỳ tài liệu Freedom nào và tài khoản có lịch sử nhiều tuần. Chụp snapshot trước/sau từng thao tác. So cả nội dung, thứ tự, trường chưa biết và số lần ghi. Chạy kịch bản kết nối → ngắt → kết nối lại hai lần, không được tăng số bản ghi trùng.
- Đo thời gian chờ đồng bộ, số job lỗi, xung đột, trùng lặp và tỷ lệ bị từ chối quyền. Không thu tiêu đề, nội dung, token hoặc dữ liệu lịch cá nhân vào telemetry.

### Triển khai và quay lui

1. Tách cờ lịch nội bộ, lớp Google chỉ đọc, chiều đi và chiều về. Cài backend ở trạng thái dừng ghi trước khi mở client. Kiểm tra bản PWA cũ vẫn giữ trường mới khi lưu task.
2. Trước thử nghiệm thật, sao lưu có kiểm soát To-do, Freedom, hoạt động, liên kết và lịch sử được phép. Xác minh khả năng phục hồi trên môi trường tách biệt. Không đưa bản sao vào Git, log hay thư mục web.
3. Chạy so sánh chỉ đọc, cho xem danh sách khác biệt và yêu cầu chọn rõ trước khi xuất dữ liệu cũ. Bật cho nhóm thử gồm ít nhất một tài khoản thường và một tài khoản Freedom. Sau khi đối soát thành công mới mở rộng.
4. Nếu phát hiện ghi sai tài khoản, mất trường, task trùng hoặc thay đổi XP ngoài ý muốn, dừng cả hai chiều ngay, vô hiệu các job đang chạy, giữ nhật ký tối thiểu và bản chung. Lịch nội bộ vẫn dùng được.
5. Khôi phục có chọn lọc theo ID và phiên bản, đối chiếu thay đổi hợp lệ phát sinh sau bản sao. Không ghi đè toàn bộ snapshot, không tự xóa lịch Google. Chỉ chạy lại hàng đợi sau khi đối soát và xem trước. Nếu lỗi UI, tắt Tuần/Tháng để quay về Gantt.

**Mốc hoàn thành** — Người dùng có thể lên lịch tuần, tháng và Gantt khi chưa có Google. Khi đã kết nối, kéo một việc trên FlowHub rồi sửa giờ trên Google sẽ cập nhật đúng cùng một việc. Sau khi ngắt kết nối, việc vẫn còn đầy đủ, lịch sử Freedom và To-do không bị ảnh hưởng ngoài các chỉnh sửa người dùng đã chọn.
