import { Link } from 'react-router-dom';
import './PrivacyPage.css';

export function PrivacyPage() {
  return (
    <main className="container privacy-page">
      <header className="privacy-head">
        <div>
          <span className="hero-eyebrow">Privacy &amp; Vietnam Cybersecurity Compliance</span>
          <h1 className="privacy-title">
            Chính sách quyền riêng tư, bảo mật tin nhắn &amp; tuân thủ Luật An ninh mạng Việt Nam
          </h1>
          <div className="privacy-badges" aria-label="Tóm tắt tuân thủ">
            <span className="privacy-badge privacy-badge-vn">🇻🇳 Máy chủ &amp; dữ liệu đặt tại Việt Nam</span>
            <span className="privacy-badge">🔐 Mã hóa AES-256-GCM</span>
            <span className="privacy-badge">📜 Luật ANM 2018 · NĐ 53/2022 · NĐ 147/2024 · Luật BVDLCN 91/2025</span>
          </div>
        </div>
        <Link to="/" className="btn">
          ← Back to Hub
        </Link>
      </header>

      <section className="privacy-card">
        <h2>1. Căn cứ pháp lý áp dụng</h2>
        <p>
          ORZ Games (<code>games.orzntg.id.vn</code>) xây dựng cơ chế lưu trữ, bảo vệ dữ liệu và
          kiểm duyệt nội dung nhằm tuân thủ các quy định pháp luật hiện hành của nước Cộng hòa Xã
          hội Chủ nghĩa Việt Nam:
        </p>
        <ul>
          <li>
            <strong>Luật An ninh mạng 2018 (24/2018/QH14)</strong> &amp;{' '}
            <strong>Nghị định 53/2022/NĐ-CP</strong>: lưu trữ dữ liệu tại Việt Nam (Điều 26), bảo vệ
            an ninh thông tin mạng, phòng ngừa nội dung bị nghiêm cấm tại Điều 8, lưu giữ nhật ký
            truy cập tối thiểu 12 tháng và dữ liệu thuộc diện lưu trữ theo quy định tối thiểu 24
            tháng.
          </li>
          <li>
            <strong>Nghị định 147/2024/NĐ-CP</strong> (quản lý, cung cấp, sử dụng dịch vụ Internet
            và thông tin trên mạng, bao gồm trò chơi điện tử và tương tác trực tuyến): quản lý tài
            khoản, tiếp nhận báo cáo, rà soát và gỡ bỏ kịp thời nội dung vi phạm.
          </li>
          <li>
            <strong>Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15</strong> (có hiệu lực từ
            01/01/2026) &amp; các nguyên tắc kế thừa từ <strong>Nghị định 13/2023/NĐ-CP</strong>:
            sự đồng ý minh bạch (không tích sẵn mặc định), tối thiểu hóa dữ liệu, mã hóa và kiểm
            soát truy cập, bảo đảm quyền truy cập, chỉnh sửa, rút đồng ý và xóa dữ liệu của chủ thể
            dữ liệu.
          </li>
        </ul>
      </section>

      <section className="privacy-card">
        <h2>2. Địa điểm đặt máy chủ &amp; lưu trữ dữ liệu tại Việt Nam</h2>
        <ul>
          <li>
            <strong>Hạ tầng máy chủ nội địa:</strong> Toàn bộ máy chủ ứng dụng (API, realtime SSE)
            và hệ thống lưu trữ dữ liệu người dùng (cơ sở dữ liệu tài khoản, tin nhắn đã mã hóa, tệp
            đính kèm và nhật ký an ninh truy cập) đều được đặt và vận hành trực tiếp tại{' '}
            <strong>Việt Nam</strong>, đáp ứng yêu cầu lưu trữ dữ liệu trong nước theo Điều 26 Luật
            An ninh mạng và Nghị định 53/2022/NĐ-CP.
          </li>
          <li>
            <strong>Không bán và không chuyển dữ liệu cá nhân ra nước ngoài trái phép:</strong> Dữ
            liệu người dùng không được bán, cho thuê hoặc chia sẻ cho bên thứ ba phục vụ quảng cáo.
            Lưu lượng truy cập chỉ đi qua lớp định tuyến/bảo vệ mạng cần thiết để phân phối dịch vụ
            tới trình duyệt người dùng (mã hóa HTTPS/TLS xuyên suốt).
          </li>
          <li>
            <strong>Phối hợp với cơ quan nhà nước có thẩm quyền:</strong> Dữ liệu chỉ được cung cấp
            khi có yêu cầu hợp pháp bằng văn bản từ cơ quan có thẩm quyền của Việt Nam theo đúng
            trình tự, thủ tục pháp luật.
          </li>
        </ul>
      </section>

      <section className="privacy-card">
        <h2>3. Dữ liệu chúng tôi xử lý</h2>
        <ul>
          <li>
            <strong>Thông tin tài khoản:</strong> username, tên hiển thị, avatar tùy chọn, mật khẩu
            được băm bằng <code>scrypt</code> (kèm muối ngẫu nhiên riêng cho từng tài khoản) và mốc
            thời gian bạn chủ động xác nhận đồng ý chính sách khi đăng ký.
          </li>
          <li>
            <strong>Tin nhắn chat 1-1, nhóm và tệp đính kèm:</strong> nội dung tin nhắn, tệp/ảnh tải
            lên, người gửi/nhận và thời gian gửi. Toàn bộ nội dung tin nhắn trong cơ sở dữ liệu và
            tệp đính kèm trên ổ đĩa máy chủ tại Việt Nam được mã hóa bằng{' '}
            <strong>AES-256-GCM</strong> kèm dữ liệu xác thực bổ sung (AAD).
          </li>
          <li>
            <strong>Dữ liệu trận đấu:</strong> trạng thái phòng chơi 1v1, lượt đi và kết quả trận.
          </li>
          <li>
            <strong>Nhật ký an ninh &amp; truy cập:</strong> sự kiện đăng ký, đồng ý chính sách,
            đăng nhập (thành công/thất bại), đổi mật khẩu, thu hồi phiên, gửi tin nhắn (chỉ ghi
            siêu dữ liệu — <em>không</em> ghi nội dung tin nhắn vào nhật ký), báo cáo vi phạm và yêu
            cầu quyền dữ liệu, kèm thời gian, địa chỉ IP và thông tin trình duyệt.
          </li>
          <li>
            <strong>Thoại và chia sẻ màn hình:</strong> âm thanh/hình ảnh được truyền trực tiếp qua
            WebRTC (mã hóa DTLS-SRTP trên đường truyền) giữa các trình duyệt và không được máy chủ
            ghi âm hay ghi hình.
          </li>
        </ul>
      </section>

      <section className="privacy-card">
        <h2>4. Biện pháp bảo mật kỹ thuật (mã hóa &amp; kiểm soát truy cập)</h2>
        <ul>
          <li>
            <strong>Mã hóa trên đường truyền (In-Transit):</strong> bắt buộc HTTPS/TLS cho toàn bộ
            yêu cầu web/API và WebRTC DTLS-SRTP cho luồng thoại/chia sẻ màn hình.
          </li>
          <li>
            <strong>Mã hóa tại nơi lưu trữ (At-Rest — AES-256-GCM):</strong> nội dung tin nhắn
            trong cơ sở dữ liệu và toàn bộ tệp/ảnh đính kèm trên máy chủ Việt Nam được mã hóa bằng
            khóa dẫn xuất HKDF-SHA256 và xác thực toàn vẹn thẻ GCM trước khi giải mã.
          </li>
          <li>
            <strong>Phân quyền nghiêm ngặt theo người tham gia:</strong> tin nhắn, tệp đính kèm và
            các kênh thời gian thực SSE (<code>dm:*</code>, <code>group-inbox:*</code>,{' '}
            <code>voice-dm:*</code>, <code>voice-ring:*</code>, <code>invites:*</code>) đều xác
            thực phiên <code>HttpOnly; SameSite=Lax</code> (kèm cờ <code>Secure</code> trên HTTPS)
            và kiểm tra đúng người tham gia ở phía máy chủ. Tài khoản ngoài cuộc hội thoại nhận mã
            lỗi <code>401/403</code>.
          </li>
          <li>
            <strong>Chống dò mật khẩu &amp; chiếm đoạt phiên:</strong> giới hạn tần suất (rate
            limiting) cho đăng nhập/đăng ký/chat/tải tệp/báo cáo, so sánh băm mật khẩu hằng thời
            gian, tự động thu hồi mọi phiên trên thiết bị khác khi đổi mật khẩu hoặc khi tài khoản
            bị khoá.
          </li>
        </ul>
        <p className="privacy-note">
          <strong>Minh bạch về mô hình mã hóa:</strong> Hệ thống áp dụng mã hóa trên đường truyền
          (TLS) kết hợp mã hóa mạnh tại nơi lưu trữ (AES-256-GCM) do máy chủ đặt tại Việt Nam quản
          lý khóa, <strong>không</strong> áp dụng mã hóa đầu cuối thuần túy (E2EE) mà máy chủ không
          thể giải mã. Mô hình này vừa bảo vệ dữ liệu trước nguy cơ rò rỉ tệp cơ sở dữ liệu/ổ đĩa,
          vừa cho phép xử lý báo cáo nội dung vi phạm theo Điều 8 Luật An ninh mạng và phối hợp cung
          cấp thông tin khi có yêu cầu hợp pháp của cơ quan chức năng. Người dùng không nên chia sẻ
          thông tin ngân hàng, CCCD hoặc bí mật cá nhân nhạy cảm qua khung chat trò chơi.
        </p>
      </section>

      <section className="privacy-card">
        <h2>5. Các hành vi bị nghiêm cấm &amp; cơ chế báo cáo vi phạm</h2>
        <p>
          Theo Điều 8 Luật An ninh mạng 2018 và Nghị định 147/2024/NĐ-CP, nghiêm cấm việc lợi dụng
          chat, voice hoặc chia sẻ màn hình trên ORZ Games để thực hiện các hành vi:
        </p>
        <ul>
          <li>
            Phát tán thông tin xuyên tạc, kích động bạo lực, chia rẽ, đồi trụy, cờ bạc, lừa đảo
            chiếm đoạt tài sản hoặc nội dung vi phạm pháp luật Việt Nam.
          </li>
          <li>
            Quấy rối, xúc phạm danh dự/nhân phẩm, mạo danh cá nhân/tổ chức hoặc phát tán mã độc,
            liên kết lừa đảo (phishing).
          </li>
          <li>
            Tấn công, dò quét trái phép, vượt quyền truy cập hoặc gây gián đoạn hoạt động của máy
            chủ.
          </li>
        </ul>
        <p>
          Người dùng có thể nhấn biểu tượng cờ <strong>⚑</strong> ngay trên tin nhắn đến trong khung
          chat để gửi báo cáo vi phạm. Quản trị viên sẽ tiếp nhận, rà soát, gỡ bỏ nội dung vi phạm
          (kèm tệp đính kèm liên quan) và khoá tài khoản vi phạm theo quy định.
        </p>
      </section>

      <section className="privacy-card">
        <h2>6. Thời hạn lưu trữ &amp; xử lý sự cố dữ liệu</h2>
        <ul>
          <li>
            <strong>Dữ liệu giao tiếp &amp; tệp đính kèm:</strong> được lưu trữ có kiểm soát và mã
            hóa tại máy chủ ở Việt Nam (không tự động xóa sau 24 giờ), gắn hạn lưu trữ tối thiểu{' '}
            <strong>24 tháng</strong> trong phạm vi nghĩa vụ pháp lý áp dụng theo Nghị định
            53/2022/NĐ-CP.
          </li>
          <li>
            <strong>Nhật ký an ninh &amp; truy cập (<code>access_logs</code>):</strong> được lưu giữ
            tối thiểu <strong>12 tháng</strong> phục vụ bảo mật hệ thống, điều tra sự cố và nghĩa vụ
            cung cấp thông tin hợp pháp.
          </li>
          <li>
            <strong>Điều kiện xóa dữ liệu:</strong> dữ liệu chỉ bị xóa khi hết căn cứ lưu trữ, theo
            yêu cầu hợp lệ của chủ thể dữ liệu (đối với phần không thuộc diện lưu giữ bắt buộc), để
            gỡ bỏ nội dung vi phạm, hoặc theo quyết định của cơ quan có thẩm quyền.
          </li>
          <li>
            <strong>Thông báo sự cố an ninh:</strong> trong trường hợp phát hiện sự cố vi phạm bảo
            vệ dữ liệu cá nhân, ban vận hành sẽ áp dụng ngay biện pháp khắc phục, khoá phiên liên
            quan và thực hiện thông báo theo đúng thời hạn quy định của pháp luật Việt Nam (tối đa
            72 giờ theo Luật Bảo vệ dữ liệu cá nhân).
          </li>
        </ul>
      </section>

      <section className="privacy-card">
        <h2>7. Quyền của bạn theo Luật Bảo vệ dữ liệu cá nhân (91/2025/QH15)</h2>
        <ul>
          <li>
            <strong>Quyền được biết &amp; đồng ý minh bạch:</strong> việc tạo tài khoản mới yêu cầu
            xác nhận đồng ý chủ động (ô tích mặc định không chọn sẵn).
          </li>
          <li>
            <strong>Quyền truy cập &amp; xuất dữ liệu:</strong> tải xuống toàn bộ tin nhắn đã giải
            mã, danh sách tệp đã tải lên, lịch sử yêu cầu và thông tin hồ sơ dạng JSON bất cứ lúc
            nào trong Settings.
          </li>
          <li>
            <strong>Quyền chỉnh sửa &amp; kiểm soát phiên đăng nhập:</strong> thay đổi tên hiển thị,
            avatar, username, mật khẩu và chủ động đăng xuất tất cả thiết bị khác chỉ với 1 nút bấm.
          </li>
          <li>
            <strong>Quyền rút lại sự đồng ý &amp; yêu cầu xóa dữ liệu:</strong> gửi yêu cầu xác thực
            bằng mật khẩu trong Settings, kèm tùy chọn ẩn danh hóa ngay tên hiển thị/avatar và thu
            hồi các phiên khác. Yêu cầu hợp lệ được ghi nhận vào hàng đợi xử lý và phản hồi trong
            thời hạn tối đa <strong>72 giờ</strong>.
          </li>
        </ul>
        <p className="privacy-cta">
          <Link to="/settings#account" className="btn btn-primary">
            Mở Settings — Quản lý dữ liệu &amp; quyền riêng tư
          </Link>
        </p>
      </section>

      <p className="privacy-foot">
        Chính sách này phản ánh đúng hạ tầng lưu trữ tại Việt Nam và cơ chế kỹ thuật đang vận hành
        trên ORZ Games (cập nhật theo Luật An ninh mạng 2018, Nghị định 53/2022/NĐ-CP, Nghị định
        147/2024/NĐ-CP và Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15). Mọi thay đổi về hạ tầng lưu
        trữ hoặc quy định pháp luật sẽ được công bố cập nhật tại trang này.
      </p>
    </main>
  );
}
