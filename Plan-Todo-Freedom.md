# FlowHub — Kế hoạch kết nối To-do, Freedom và Focus Room

**Trạng thái** — Đã triển khai các luồng của đợt 0–6 trên máy phát triển và kiểm tra bằng dữ liệu giả. Chưa phát hành, chưa sao lưu hoặc chuyển đổi dữ liệu thật. Phần 9 ghi rõ cách hoạt động thực tế và các điểm đã điều chỉnh so với thiết kế ban đầu. Tài liệu này bổ sung cho [Plan.md](Plan.md).

## 1. Kết quả mong muốn

Mọi tài khoản có ba tab chính gồm Focus Room, To-do và Notes. Freedom là tab thứ tư tùy chọn cho tài khoản được cấp quyền. To-do quản lý hành động, thói quen và lịch thực hiện. Freedom bổ sung mục tiêu, hành trình và kết quả. Focus Room ghi nhận thời gian. Notes giữ nguyên. Không thêm tab Habit.

Ví dụ, người dùng mở To-do → Hôm nay, chọn “Học tiếng Anh” từ kế hoạch Freedom. Sau hai phiên 25 và 35 phút, cả hai màn hình hiện 60/60 và đánh dấu hoàn thành. Freedom tính XP đúng một lần. Khi xem lại tuần trước, người dùng vẫn thấy đúng nhiệm vụ, ghi chú, điểm và ngày nghỉ như trước khi nâng cấp.

**Điều kiện phát hành quan trọng nhất** — Bật tính năng rồi tắt ngay, chưa thao tác gì, phải cho kết quả giống hệt trước khi bật và không ghi vào tài liệu nghiệp vụ cũ. Khi đã có thao tác mới, tắt tính năng vẫn giữ các thay đổi hợp lệ và mọi bản ghi mới.

## 2. Hiện trạng cần bảo vệ

| Thành phần | Dữ liệu đang có | Ràng buộc khi triển khai |
|---|---|---|
| [To-do](app.js) và [planner](todo-planner.js) | `users/{uid}/data/todos` chứa `items`, `topics`. Mỗi task có thể có ID, trạng thái, thứ tự, chủ đề, ngày, việc con, thông tin nhắc và liên kết trợ lý | Giữ nguyên ID, kiểu dữ liệu, thứ tự, mọi trường kể cả trường chưa biết. Không tự chuyển nhắc lặp thành thói quen |
| [Worker](_worker/worker.js) và [Web Push](todo-push.js) | Worker đọc trực tiếp `items` của tài liệu To-do | Giữ đường dẫn và định dạng. Không chèn nhiệm vụ ảo vào mảng này. Không tạo lịch nhắc thứ hai |
| [Freedom](freedom.js) | `freedom2027/{uid}.planJson` và ba tập con `days`, `weeks`, `goals` | Giữ nguyên chuỗi kế hoạch, vị trí các mục, trạng thái năm/tháng, phút tuần, ngày nghỉ, tâm trạng, giấc ngủ, ghi chú, bản ghi đã nhập và khả năng xuất dữ liệu |
| Nhiệm vụ Freedom | `days/{YYYY-MM-DD}.done[index]` gắn với vị trí trong `plan.daily`. Tiêu đề ở vị trí 2 và 4 có thể đổi theo thứ. Ngày nghỉ loại vị trí 1 khỏi cả điểm đạt và điểm tối đa | Dùng lại `dailyQuests` và `dayScore`. Không ghép theo tên, không đổi thứ tự kế hoạch, không tạo bản ghi cho ngày chưa có dữ liệu |
| [Focus Room](focus-room.js) | `users/{uid}/pomodoro_history/focus-{sessionId}` và `users/{uid}/data/focus_room` được cập nhật trong giao dịch | Bảo toàn lịch sử Garden, phiên đang chạy, số dư, vật phẩm và cách thưởng xu. Không tự gán phiên cũ cho task |
| [Phân quyền](firestore.rules) và [trợ lý](assistant.js) | Freedom có kiểm tra quyền và phiên Firebase riêng. Trợ lý có thể tạo task, đọc và cập nhật nhiệm vụ hôm nay | Không mở rộng quyền Freedom cho toàn bộ tài khoản. Kiểm tra UID và phiên ở cả đọc, ghi, đăng xuất và chuyển tài khoản |

**Giới hạn lịch sử** — To-do đang lưu trạng thái hiện có và có thể thay ngày nhắc trên cùng task. Không mặc định có nhật ký từng lần hoàn thành. Giữ tất cả dữ liệu thực có, không suy đoán ngày hoàn thành từ ngày tạo, hạn chót hoặc lịch nhắc. Nếu thiếu thì hiển thị “Chưa ghi nhận”. Chỉ tính lịch sử chi tiết mới từ ngày bắt đầu theo dõi.

## 3. Trải nghiệm người dùng

### Quyền truy cập và lựa chọn sử dụng

| Trạng thái | Giao diện | Hành vi dữ liệu |
|---|---|---|
| Không có quyền hoặc chưa xác minh | Ba tab chính. Ẩn toàn bộ mục Freedom trong form, bộ lọc, cài đặt, trợ lý, tìm kiếm và điều hướng | Không tạo kế hoạch, liên kết hay điểm. Sau khi xác định không có quyền, không đăng ký listener hoặc thử lại liên tục |
| Có quyền nhưng chưa có kế hoạch | Giữ lối thiết lập/nhập kế hoạch hiện có trong Freedom. To-do hoạt động độc lập | Không tự tạo kế hoạch từ task, không cho liên kết khi chưa có đích |
| Có quyền và đã có kế hoạch | Giữ giao diện và lịch sử Freedom hiện có. Cho phép bật hoặc tắt “Hiện nhiệm vụ Freedom trong Hôm nay” | Hiển thị theo tham chiếu. Việc cá nhân chỉ đóng góp khi người dùng chủ động liên kết |
| Có quyền nhưng chọn tắt Freedom | Ba tab chính, giữ công tắc bật lại trong Cài đặt | Dừng tích hợp và listener Freedom, giữ nguyên kế hoạch, liên kết và lịch sử. Việc cá nhân vẫn hoạt động |
| Đang kiểm tra hoặc mất mạng | Hiển thị ba tab chính ngay. Không chặn To-do. Chỉ báo trạng thái đồng bộ cho người đã dùng Freedom khi cần | Không coi lỗi mạng là mất quyền hoặc kế hoạch rỗng. Không ghi đè dữ liệu. Thử lại khi kết nối trở lại |

**Mặc định khi nâng cấp** — Giữ Freedom cho người đang dùng. Đề xuất lưu lựa chọn tắt riêng theo UID tại `users/{uid}/preferences/modules`, chỉ ghi khi người dùng đổi cài đặt. Công tắc tắt module và tùy chọn ẩn nhiệm vụ trong Hôm nay là hai việc khác nhau. Ẩn nhiệm vụ không dừng liên kết. Khi tắt hẳn, giải thích trước rằng các thao tác cá nhân tiếp theo không cộng XP Freedom. Bật lại không tự cấp bù, không xóa điểm cũ, không tính ngày tắt là thất bại trong thống kê tích hợp mới.

**Cách kiểm tra** — Giữ Firestore Rules làm nơi quyết định quyền. Với cơ chế hiện hành, tài khoản đã xác minh có thể cần một lần đọc tài liệu gốc từ máy chủ để xác định quyền. Phân biệt bị từ chối, được phép nhưng chưa có tài liệu và lỗi mạng. Không đưa danh sách email vào giao diện. Khi tắt module, chỉ kiểm tra quyền cần thiết để hiện tùy chọn bật lại, không tải các tập con. Khi đổi UID hoặc mất quyền, xóa ngay nội dung Freedom khỏi giao diện, trợ lý và bộ nhớ phiên, chặn đường dẫn trực tiếp và bỏ qua phản hồi cũ.

**Thống kê cho mọi người** — Trong To-do, mở chi tiết thói quen để xem lịch sử, chuỗi, kỷ lục, tỷ lệ hoàn thành và bản đồ nhiệt cá nhân. Tính trực tiếp từ dữ liệu cá nhân. Freedom chỉ tổng hợp các mục đã liên kết và bổ sung XP, mục tiêu, nhật ký. Xu của Focus Room luôn hoạt động độc lập.

### To-do

- Thêm chế độ **Hôm nay** cạnh Bảng thẻ, Dòng thời gian và Danh sách. Giữ lựa chọn đang lưu trong `flowhub_todo_view`. Không đổi màn hình mặc định của người đang sử dụng.
- Hôm nay chia thành Quá hạn, Đến hạn hôm nay, Thói quen và Đã hoàn thành. Task thường xuất hiện khi đến hạn hoặc nằm trong khoảng thực hiện. Thói quen bỏ lỡ ở ngày trước chỉ hiện trong lịch sử. Không dồn thành hàng chục việc quá hạn.
- Mỗi lần thực hiện chỉ xuất hiện một lần. Gắn nhãn mục tiêu, tiến độ, nút mở Focus Room và nguồn Freedom khi thích hợp. Hiện phần To-do ngay cả khi Freedom đang tải, lỗi hoặc tài khoản không có quyền.
- Bảng thẻ và Dòng thời gian giữ cách hoạt động cũ. Ẩn thói quen mặc định. Danh sách lọc theo loại, chủ đề, mục tiêu và trạng thái. Không nhân bản một thói quen thành 365 thẻ.
- Form tạo nhanh giữ thao tác nhập tên rồi lưu. Phần mở rộng cho phép chọn việc thường, việc lặp, thói quen cần làm hoặc cần tránh. Thói quen cần làm có thể dùng checkbox, số lượng hoặc phút. Liên kết mục tiêu, XP và nhắc nhở đều tùy chọn.
- Với nhiệm vụ kế hoạch cũ, cho phép đánh dấu và mở nguồn. Không kéo đổi chủ đề, sửa tiêu đề gốc hoặc xóa nhiệm vụ kế hoạch từ To-do. “Ẩn khỏi Hôm nay” chỉ là tùy chọn hiển thị.

### Freedom

- Giữ Hôm nay, Tuần, Lộ trình, Nhật ký. Giữ nhập, xuất và chỉnh sửa các ngày cũ như hiện tại. Dùng bộ chọn ngày hiện có.
- Tách rõ nhiệm vụ trong kế hoạch và việc liên kết thêm. Chỉ đưa task cá nhân vào Freedom khi người dùng chọn mục tiêu. Việc thông thường liên kết mục tiêu mặc định không có XP.
- Khi liên kết, cho chọn **Gắn vào nhiệm vụ đã có** hoặc **Đóng góp mới cho mục tiêu**. Hiển thị ngày có hiệu lực, nguồn trạng thái, điểm và bản xem trước. Không tự ghép dù tên giống nhau.
- Máy tính rộng dùng hai cột cho nhiệm vụ và mục tiêu. Bên dưới là biểu đồ hoạt động và danh sách thói quen. Tablet ngang ưu tiên nhiệm vụ, màn hình hẹp xếp một cột. Giữ chế độ sáng/tối và điều khiển bàn phím.

### Focus Room và trợ lý

- Cho phép bắt đầu từ một việc hoặc chọn việc khi mở Focus Room. Luôn có “Tập trung tự do”. Hiển thị rõ việc đang gắn, số phút còn lại và trạng thái đồng bộ.
- Trợ lý đọc cùng danh sách với giao diện và dùng cùng lệnh đánh dấu. Giữ API cũ cho nhiệm vụ theo chỉ số. Không tự liên kết, sửa lịch sử hoặc gửi nhật ký cá nhân để phân tích khi chưa có yêu cầu.

## 4. Một trạng thái cho mỗi lần thực hiện

Tạo lớp JavaScript dùng chung, có thể kiểm thử bằng Node như các module hiện có. Giao diện nhận một danh sách hợp nhất. Mỗi thao tác ghi được chuyển về đúng nơi lưu theo nguồn. Không đồng bộ bằng hai listener ghi qua lại.

| Trường hợp | Khóa định danh | Nơi quyết định hoàn thành |
|---|---|---|
| Việc To-do có sẵn | ID task gốc | `items` trong tài liệu To-do. Freedom hiển thị tham chiếu |
| Nhiệm vụ Freedom gốc | ID kế hoạch ổn định + chỉ số + ngày | `days/{day}.done[index]`. To-do hiển thị trực tiếp từ Freedom |
| Thói quen hoặc việc lặp mới | ID mẫu + ngày hoặc kỳ | Bản ghi thực hiện mới. Cả hai màn hình đọc cùng bản ghi |
| Thói quen mới gắn vào một nhiệm vụ Freedom gốc | Khóa nhiệm vụ gốc + ngày | Bản ghi mới lưu tiến độ. Checkbox và XP do `done[index]` quyết định. Không cộng thêm XP |

Một việc To-do cũ và một nhiệm vụ Freedom cũ có thể có lịch sử độc lập. **Không tự hợp nhất hai bản ghi cũ.** Ở bản đầu, chỉ cho liên kết việc cũ với mục tiêu hoặc hiển thị nhiệm vụ Freedom trong To-do. Nếu cần thay thế một cặp trùng, tạo cấu hình áp dụng cho các kỳ tương lai, cho xem trước và giữ cả hai lịch sử cũ. Không cho hai nguồn tự hoàn thành cùng một nhiệm vụ trong cùng kỳ.

### Dữ liệu bổ sung dự kiến

| Đường dẫn tương đối | Nội dung | Quy tắc |
|---|---|---|
| `users/{uid}/activityTemplates/{id}` | Loại, đơn vị, lịch, mục tiêu, múi giờ, ngày hiệu lực, trạng thái lưu trữ | ID ổn định. Lịch và chỉ tiêu có phiên bản hiệu lực theo ngày, không cập nhật ngược |
| `users/{uid}/activityEntries/{key}` | Ngày, ID mẫu, phiên bản, chỉ tiêu tại thời điểm đó, số lượng, trạng thái, nguồn, thời điểm, phiên bản ghi | Tạo khi có thao tác. Không lưu cả năm trong một mảng. Lưu đủ dữ liệu để hiển thị lịch sử sau khi đổi tên hoặc lưu trữ |
| `users/{uid}/activityEvents/{eventId}` | Thao tác mới, ID nguồn, kỳ, thay đổi, thời điểm, tham chiếu hoàn tác | ID ổn định khi gửi lại. Không sao chép nhật ký Freedom sang đây |
| `freedom2027/{uid}/links/{id}` | Nguồn, đích mục tiêu hoặc vị trí nhiệm vụ, hiệu lực từ/đến, XP, phiên bản kế hoạch | Chỉ người có quyền Freedom. Ngắt liên kết bằng ngày kết thúc. Không xóa lịch sử |
| `freedom2027/{uid}/contributions/{key}` | Kết quả theo ngày cho đóng góp mới, điểm tối đa, điểm đạt, tiêu đề và mục tiêu tại thời điểm đó | Một khóa mỗi lần thực hiện. Không ghi cho nhiệm vụ đã được `dayScore` tính |

Đây là lược đồ đề xuất, cần kiểm tra quy tắc và truy vấn trên Emulator trước khi mở ghi. Hai tập con mới của Freedom hiện chưa được cho phép. Bổ sung quyền riêng theo `canUseFreedom(uid)`, kiểm tra trường và loại thao tác. Không thay quyền của kế hoạch gốc. Không đưa dữ liệu riêng của Freedom vào tài liệu To-do hoặc cache dùng chung.

### Quy tắc ghi và đồng bộ

Tách luồng cá nhân và phần tích hợp. To-do, Habit, Focus và trợ lý cơ bản chỉ cần dữ liệu `users/{uid}`. Với nhiệm vụ Freedom gốc, ghi trực tiếp qua phiên Freedom hợp lệ. Với việc cá nhân liên kết, lưu kết quả cá nhân trước, sau đó ghi đóng góp bằng khóa chống trùng khi đủ quyền. Lỗi Freedom không được làm mất thao tác cá nhân hoặc chặn thưởng xu. Chỉ thử lại phần đóng góp đang chờ nếu vẫn đúng UID, quyền và khoảng hiệu lực. Không đưa tên, nội dung hoặc ID nhiệm vụ riêng của Freedom vào nhật ký cá nhân.

1. Đọc đồng thời từ hai nguồn qua phiên tương ứng. To-do hiện dùng `get()` và ghi lại cả mảng. Trước khi mở chỉnh sửa chéo, chuyển các thao tác trên task sang đọc bản mới nhất trong giao dịch, sửa theo ID và giữ mọi trường còn lại. Kiểm tra cả chỉnh chủ đề, kéo thả, trợ lý, nhắc giờ, snooze và hoàn thành từ thông báo.
2. Gửi lệnh đặt trạng thái đích, ví dụ “đã xong”, thay vì đảo trạng thái mỗi lần gửi. Gắn `operationId` và phiên bản kỳ. Gửi lại cùng ID cho kết quả cũ. Khi hai thiết bị sửa trái ngược, tải lại và cho người dùng chọn nếu phiên bản đã đổi.
3. Khi đối chiếu kết quả cá nhân để ghi đóng góp, nếu cần giao dịch đọc cả hai vùng thì tạo các tham chiếu từ cùng một phiên Firestore đã xác thực đúng UID và có quyền. Không ghép tham chiếu từ hai phiên Firebase. Nếu chưa đáp ứng, giữ liên kết chỉ đọc và tiếp tục lưu việc cá nhân độc lập.
4. Khi mất kết nối, không báo đã lưu khi chưa được xác nhận. Cho phép xem dữ liệu có sẵn, hiện trạng thái chờ và thử lại với cùng ID. Với thao tác liên kết chưa hỗ trợ offline, khóa riêng thao tác đó và giải thích. Không làm mất khả năng sử dụng To-do độc lập.
5. Khi thoát tài khoản, hủy listener, dọn dữ liệu trên màn hình, bỏ qua phản hồi từ phiên cũ. Không phát lại lệnh dưới UID khác. Giới hạn truy vấn theo ngày, tháng và khoảng hiển thị. Không tải toàn bộ event khi mở ứng dụng.
6. Kiểm tra bản PWA cũ còn mở có thể ghi đè mảng `items`. Yêu cầu làm mới các thiết bị trước khi thử ghi chéo, phát hiện phiên bản cũ khi có thể. Nếu chưa kiểm soát được xung đột thì chưa mở ghi chéo vào To-do thật.

## 5. Quy tắc tính tiến độ và XP

- **Ngày** — Dùng `Asia/Ho_Chi_Minh` cho kỳ liên kết Freedom. Không đổi ngày hiển thị lịch sử To-do, lịch nhắc hoặc Focus cũ. Phiên qua nửa đêm tính vào ngày kết thúc theo múi giờ mục tiêu, hiển thị quy tắc trước khi bắt đầu.
- **Lịch** — Đợt đầu hỗ trợ hằng ngày, thứ được chọn và mỗi N ngày tính từ ngày bắt đầu. Đợt sau thêm X lần/tuần hoặc tháng. Lịch linh hoạt tính chuỗi theo kỳ đạt mục tiêu, không đánh dấu thất bại ở từng ngày chưa đến hạn.
- **Lặp lại** — Tách quy tắc lặp của việc mới khỏi tần suất nhắc. Giữ nguyên hành vi nhắc cũ. Mỗi kỳ có trạng thái riêng. Sửa lịch mặc định từ kỳ tiếp theo. Ngày nghỉ được miễn, không tăng và không phá chuỗi.
- **Tránh hành vi** — Ghi nhận tái phạm hoặc xác nhận giữ được mục tiêu. Đề xuất ngày chưa xác nhận là chưa có dữ liệu, không tự cấp XP chỉ vì không mở app.
- **Số lượng** — Cộng các lần nhập riêng và phút Focus hợp lệ. Ví dụ 45/60 là 75% tiến độ, chưa cấp XP hoàn thành. Vượt mục tiêu vẫn hiển thị số thực, tỷ lệ tối đa 100%. Hoàn tác chỉ đảo đúng đóng góp đã chọn. Nếu người dùng bỏ dấu hoàn thành thủ công, không để listener tự đánh dấu lại ngay.
- **XP** — Giữ nguyên điểm kế hoạch và mẫu số hiện có. Hiển thị riêng XP bổ sung cho việc mới từ ngày liên kết, tính cả chỉ tiêu đến hạn chưa hoàn thành. Không cộng dồn bằng thao tác tăng biến. Hoàn thành, mở lại, hoàn thành lần nữa vẫn chỉ có một phần thưởng. Không tự quy đổi phút Focus sang `weeks.mins` đã nhập tay.
- **Lịch sử** — Khi đổi điểm, lịch hoặc mục tiêu, giữ phiên bản cũ cho các ngày trước. Nếu xóa task đã liên kết, cảnh báo và đề xuất lưu trữ. Không xóa dây chuyền ngày, điểm, phiên Focus hoặc ghi chú. Liên kết mất nguồn được đánh dấu để xử lý.
- **Thống kê** — Chuỗi hiện tại, kỷ lục, bản đồ nhiệt, ngày hoàn hảo và sức bền. Ngày hoàn hảo cần có ít nhất một nhiệm vụ áp dụng và tất cả đều đạt. Ngày đang diễn ra chưa làm đứt chuỗi. Điểm sức bền đề xuất tính trung bình tỷ lệ hoàn thành có trọng số trong 90 ngày, trọng số giảm một nửa sau 12 ngày, loại ngày miễn và ngày trước khi theo dõi. Không đủ dữ liệu thì hiện “—”. Không nhập điểm giả cho lịch sử thiếu.

## 6. Các đợt triển khai và điều kiện chuyển bước

Từ đợt 1, nghiệm thu riêng hai luồng có và không có Freedom. Phần Habit cá nhân ở đợt 4 và Focus cá nhân ở đợt 5 có thể triển khai độc lập với đợt 3. Cờ bật tính năng cá nhân không phụ thuộc cờ tích hợp Freedom.

| Đợt | Việc cần thực hiện | Tiêu chí nghiệm thu |
|---|---|---|
| 0 · Bảo toàn dữ liệu | Tạo bộ dữ liệu giả lập, công cụ kiểm kê, sao lưu, đối chiếu, khôi phục thử. Ghi nhận lỗi kiểm thử đã có. Thêm cờ tính năng mặc định tắt | Khôi phục trên môi trường tách biệt thành công, không sai khác dữ liệu. Chưa ghi thay đổi vào tài khoản thật |
| 1 · Hôm nay chỉ đọc | Tách hàm tạo danh sách theo ngày, hiển thị nhiệm vụ Freedom trong To-do, giữ bộ lọc và quyền. Dùng lại dữ liệu Freedom đã tải | Mỗi nhiệm vụ xuất hiện đúng một lần. Ngày nghỉ, tiêu đề theo thứ và XP khớp. Mở, đổi ngày, tắt cờ không phát sinh ghi nghiệp vụ |
| 2 · Đánh dấu từ hai nơi | Dùng chung lệnh ghi Freedom từ To-do, Freedom và trợ lý. Chỉ sửa khóa `done[index]` được chọn. Bổ sung kiểm soát xung đột To-do và đồng bộ thiết bị | Tick và bỏ tick từ ba điểm vào cho kết quả giống nhau. Không thay trường khác. Không ảnh hưởng push và task thường |
| 3 · Liên kết mục tiêu | Thêm rules, bộ chọn mục tiêu, xem trước, ngày hiệu lực, ngắt liên kết và lịch sử đóng góp. Chỉ cho gắn task thường vào mục tiêu trước | Hoạt động với và không có quyền Freedom. Liên kết/ngắt không sửa dữ liệu ngày cũ. Không tạo điểm trùng |
| 4 · Thói quen trong To-do | Tạo mẫu, lịch, bản ghi theo kỳ, nhập số lượng, nghỉ, hoàn tác, lưu trữ, bộ lọc. Sau khi lịch cơ bản ổn mới bổ sung tần suất linh hoạt và nhắc riêng | Qua các ca cuối tuần, cuối tháng, năm nhuận, đổi lịch, bỏ lỡ và gửi lại. Mảng task cũ không tăng theo số ngày |
| 5 · Focus Room | Gắn ID mục tiêu vào phiên mới. Hoàn tất lịch sử và xu bằng cơ chế hiện tại. Dùng ID phiên làm khóa ghi nhận phút, cho thử lại nếu ghi tiến độ thất bại | 25 + 35 phút đạt 60. Tải lại, mở hai máy hoặc gửi lại không nhân đôi phút, xu hay XP. Hủy phiên không cộng. Focus tự do vẫn hoạt động |
| 6 · Freedom và trợ lý | Bổ sung phần thống kê, heatmap, sức bền, tổng kết tuần, xuất dữ liệu mới riêng. Giữ các báo cáo và file xuất cũ | Chọn một ngày truy được lý do từng điểm. Mọi số liệu quá khứ đối chiếu đúng. Trợ lý không sửa dữ liệu ngoài yêu cầu |

**Phạm vi cập nhật** — Cả sáu đợt tính năng được triển khai trong cùng bản mã nguồn. Không chạy chuyển đổi hàng loạt trên dữ liệu cũ.

## 7. Quy trình sao lưu, đối chiếu và quay lại

### Trước khi bật ghi

1. Chạy trên Emulator với dữ liệu giả trước. Khi triển khai thật, chờ đồng bộ xong trên các thiết bị, xác nhận đúng tài khoản và chọn khoảng thời gian không có chỉnh sửa. Nếu phát hiện dữ liệu đang thay đổi trong lúc sao lưu, làm lại bản chụp nhất quán.
2. Sao lưu theo UID, gồm đường dẫn, ID tài liệu, kiểu Firestore gốc và toàn bộ trường của To-do, kế hoạch Freedom, từng tài liệu ngày/tuần/mục tiêu, Focus và các tập mới nếu có. Kiểm kê cả các tập con ngoài dự kiến bằng công cụ có quyền phù hợp. Phân biệt tài liệu chưa tồn tại, trường vắng và giá trị rỗng.
3. Lưu bản sao ở vị trí riêng do chủ tài khoản quản lý, không commit, không in nội dung cá nhân vào log. File xuất tiến độ Freedom hiện tại chỉ là bản bổ sung vì không chứa đầy đủ tài liệu gốc và kế hoạch.
4. Lập bảng đối chiếu số lượng, ID, thứ tự, kiểu dữ liệu, nội dung từng trường, điểm đạt/tối đa từng ngày, trạng thái mục tiêu và phút tuần. Khôi phục thử vào môi trường trống rồi so sánh lại. Nếu lệch dù một trường chưa được giải thích, dừng triển khai.

### Trong và sau khi bật

- Bật mỗi đợt bằng cờ riêng cho tài khoản thử nghiệm. Tách bật hiển thị khỏi bật ghi. Kiểm tra sau khi mở lần đầu, sau mỗi thao tác thử, sau tải lại, sau một ngày và sau bảy ngày.
- So sánh theo từng đường dẫn và trường với bản chụp. Ví dụ tick nhiệm vụ thứ ba ngày D chỉ thay `days/D.done.2` trong vùng dữ liệu cũ. Các thay đổi hợp lệ khác của người dùng phải được giữ lại và phân biệt với ghi ngoài dự kiến.
- Tắt ngay phần ghi mới nếu có mất task, lệch XP cũ, sai tài khoản, nhắc trùng hoặc ghi sai ngày. Giữ ứng dụng cũ và các thao tác độc lập hoạt động nếu an toàn.

### Quay lại khi có lỗi

1. Tắt nguồn ghi mới, dừng thử lại tự động, yêu cầu các PWA đang mở tải phiên bản ổn định. Sao lưu thêm hiện trạng lỗi và lệnh đang chờ.
2. Quay về giao diện cũ. Không xóa tập dữ liệu mới. Task và ngày Freedom hợp lệ đã cập nhật vẫn ở nguồn gốc. Dữ liệu chỉ có ở tính năng mới có thể tạm ẩn, phải còn khả năng xuất và mở lại.
3. Nếu dữ liệu cũ bị thay sai, lập bản so sánh ba chiều giữa bản trước triển khai, thay đổi dự kiến và trạng thái hiện tại. Chỉ phục hồi trường sai sau khi xem trước và xác nhận. Với mảng To-do, đối chiếu theo ID và giữ các chỉnh sửa mới. Không ghi đè nguyên bản sao lên tài khoản đang dùng.
4. Chạy lại kiểm kê, đối chiếu XP, kiểm tra push và hai thiết bị. Chỉ bật lại sau khi đã có bài kiểm thử tái hiện lỗi và bản sửa vượt qua bài đó.

## 8. Bộ kiểm thử bắt buộc

| Nhóm | Các ca cần có |
|---|---|
| Tài khoản không dùng Freedom | Thử tài khoản bị từ chối, chưa xác minh, chưa có kế hoạch và tự tắt. Tạo task và thói quen, chạy Focus, xem lịch sử, dùng trợ lý, tải lại. Không phát sinh ghi Freedom, không hiện mục liên kết thừa, không có lỗi quyền lặp |
| Chuyển quyền và tài khoản | Chuyển A có quyền → B không có quyền → A trên cùng thiết bị, thử đường dẫn cũ, thu hồi quyền khi đang mở, bật/tắt rồi bật lại. Không lộ dữ liệu, không mất lịch sử, không cộng bù XP, không chặn tiến độ cá nhân |
| Dữ liệu cũ | Tài khoản trống, không có Freedom, kế hoạch đã nhập, ngày thiếu trường, giá trị false/0/null, task trùng tên khác ID, task thiếu ID, chủ đề đã xóa, subtasks, nhắc lặp, trường lạ. Thiếu hoặc trùng ID thì chặn liên kết, không tự sửa |
| Lịch sử | So từng ngày trước/sau gồm ngày nghỉ tùy chỉnh, thứ 2–chủ nhật, nhãn theo lịch, XP, nhật ký, tuần giao năm, dữ liệu nhập/xuất. Chạy lại thao tác bật nhiều lần vẫn không đổi |
| Đồng bộ | Hai cửa sổ sửa hai task khác nhau, cùng task trái ngược, hai checkbox cùng ngày, mất mạng, tải lại giữa chừng, trợ lý và UI cùng tick, đổi UID khi lệnh đang chờ, quyền Freedom bị thu hồi |
| Focus và nhắc | Phiên qua nửa đêm, khôi phục phiên, ghi xu thành công nhưng ghi phút thất bại, nhắc từ Worker, snooze, hoàn thành từ thông báo, đổi giờ trên thiết bị |
| UI | Điện thoại 390 px, tablet ngang 853 và 1024 px, laptop 1280 và 1440 px, desktop 1920, 2560 ở 150% và 3840 px. Thử cả sidebar thu gọn, sáng/tối và bàn phím |
| Quay lại | Tắt từng cờ sau khi đã có dữ liệu mới, mở phiên bản cũ, sửa một task, bật lại, kiểm tra cả lịch sử cũ và mới. Thử khôi phục có xung đột trên Emulator |

Mở rộng các bài hiện có trong [tests](tests/) và [_worker](_worker/). Thêm kiểm thử riêng cho lịch, danh sách hợp nhất, liên kết, tính điểm, đối chiếu dữ liệu và Firestore Rules trên Emulator. Ghi nhận riêng lỗi chọn toàn bộ ô bảng Notes đã tái hiện trên phiên bản gốc, không bỏ qua các lỗi mới.

## 9. Bản tích hợp trên máy phát triển

- [x] To-do → Hôm nay chạy độc lập. Giữ màn hình đã chọn, lịch nhắc và cách tính XP cũ.
- [x] Hiện nhiệm vụ Freedom khi đủ quyền, bật module, có kế hoạch và đã tải xong. Đánh dấu qua nguồn hiện có. Không sao chép vào mảng To-do.
- [x] Cài đặt riêng theo UID trong localStorage trên trình duyệt hiện tại. Chưa đồng bộ tùy chọn giữa thiết bị để tránh thêm ghi vào tài khoản thật.
- [x] Kiểm tra hai tuần giả lập, ngày nghỉ, đổi tài khoản, độ rộng màn hình, tắt module và kiểm tra quyền trên Emulator.
- [x] Thử sao lưu và khôi phục dữ liệu giả trên Emulator. Đối chiếu từng trường và từ chối khôi phục đè.
- [x] Ghi To-do bằng giao dịch, ghép thay đổi theo ID và giữ trường không liên quan. Không ghi đè nếu cùng trường đã được sửa ở nơi khác. Khi mất mạng, chỉnh sửa qua các màn hình To-do cũ có bản chờ theo UID trên máy. Cần kết nối để xác nhận từ Hôm nay và ghi tiến độ thói quen.
- [x] Liên kết mục tiêu năm, tháng hoặc một nhiệm vụ Freedom gốc. Lưu phiên bản liên kết, bảo vệ từng vị trí nhiệm vụ và tách XP bổ sung.
- [x] Theo dõi thói quen và việc lặp, lịch tùy chỉnh, ngày nghỉ, số lượng, ghi chú, hoàn tác, lưu trữ, thống kê cá nhân và Focus.
- [x] Hiển thị phần liên kết trong Freedom, tổng kết 7 ngày và tạo bản nháp cho trợ lý. Không tự gửi cho AI.
- [ ] Trước khi phát hành thật, sao lưu dữ liệu đã đồng bộ, kiểm tra hai thiết bị và phiên PWA cũ. Triển khai quy tắc Firestore mới trước khi sử dụng liên kết trên tài khoản thật. Không cấp thêm quyền Freedom.

### Cách sử dụng

1. Mở **To-do → Thói quen → Tạo mới**. Chọn loại, mục tiêu, lịch và ngày bắt đầu. Có thể chuyển từ form thêm việc bằng nút **Tạo thói quen hoặc việc lặp**.
2. Trong **Hôm nay**, nhấn tên để xem và sửa tiến độ. Dùng bộ chọn ngày để nhập bù sau ngày bắt đầu, nghỉ hoặc hoàn tác một lần ghi. **Danh sách** có bộ lọc theo loại và mục tiêu. Bảng thẻ giữ các task thông thường.
3. Tài khoản có quyền mở chi tiết việc đã lưu hoặc thói quen → **Liên kết Freedom**. Chọn đích, ngày áp dụng và XP. Chọn **Không liên kết** để ngắt. Khi gắn với nhiệm vụ đã có, chỉ dùng XP gốc. Liên kết được lưu riêng với nút lưu trong hộp thoại liên kết.
4. Với loại **Phút tập trung**, chọn **Tập trung** hoặc chọn trực tiếp trong Focus Room. Hoàn thành phiên mới cộng phút. Khi chọn việc thường, lịch sử ghi tên việc và số phút, không tự đóng việc.
5. **Thói quen → Tổng kết tuần** cho phép xem trước và gửi bản nháp cho trợ lý. **Xuất dữ liệu thói quen** tải các bản ghi mới. **Sao lưu** tải thêm To-do và Focus, kèm kế hoạch và lịch sử Freedom nếu module đang hoạt động. Bản JSON dùng để kiểm tra và lưu trữ. Không nhập đè vào tài khoản thật.

### Chi tiết kỹ thuật và giới hạn

- [activity-core.js](activity-core.js) tính lịch theo giờ Việt Nam. Nhắc riêng cho thói quen hoạt động khi ứng dụng đang chạy. Worker tiếp tục xử lý Web Push của To-do cũ.
- [activity-store.js](activity-store.js) lưu lịch phiên bản trong `activityTemplates`. `activityEntries` giữ thay đổi và mã phiên Focus theo từng ngày, bao gồm dấu hoàn tác. Không cần bản sao thứ hai trong `activityEvents`. Tài khoản thường chỉ cần vùng dữ liệu cá nhân.
- Freedom dùng các tập con `links`, `questSlots`, `contributions`. Mỗi lần thực hiện của thói quen có tối đa một bản ghi điểm. Task thường dùng một bản ghi cho toàn bộ task. Chỉ tính thao tác từ lúc liên kết. Đóng góp chờ được thử lại khi phiên đang mở, không tự cộng bù dữ liệu cũ sau khi tắt tính năng.
- [activities.js](activities.js) tải 400 ngày tiến độ gần nhất. Heatmap hiển thị 84 ngày, sức bền tính trên 90 ngày. Xuất JSON đọc từ máy chủ và lấy cả bản ghi cũ hơn. Bản sao lưu mở rộng đọc hai lần và từ chối xuất nếu thấy dữ liệu thay đổi. Tệp không gồm Notes hoặc dữ liệu của tài khoản khác.
- Thử nghiệm trình duyệt dùng hồ sơ tạm và dữ liệu giả. Chạy `node tests/notes-account-browser.test.cjs --activities` để kiểm tra riêng phần tích hợp. Khi chạy toàn bộ, bài chọn toàn bảng Notes vẫn gặp lỗi đã ghi nhận trước thay đổi.

**Cờ tích hợp** — Trên `#todo-section` trong [index.html](index.html), `data-freedom-today` nhận `write` để đánh dấu, `read` để chỉ xem, `off` để ẩn nhiệm vụ Freedom. Khi tắt, To-do cá nhân và tab Freedom gốc vẫn hoạt động. Đây là cờ giao diện. Firestore Rules vẫn quyết định quyền.

**Kiểm thử** — [today.test.cjs](tests/today.test.cjs) kiểm tra danh sách. [activity-restore.test.cjs](tests/activity-restore.test.cjs) chỉ dùng dữ liệu giả trên Emulator cục bộ, không dùng làm công cụ khôi phục tài khoản thật. Chạy cùng [freedom-rules.test.cjs](tests/freedom-rules.test.cjs) với Firestore Emulator trống, dự án `demo-freedom`, quy tắc của repo và biến `FIRESTORE_EMULATOR_HOST` trỏ tới localhost. [Bài kiểm tra trình duyệt](tests/todo-planner-browser.cjs) được gọi từ `tests/notes-account-browser.test.cjs`.
