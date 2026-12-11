import { Link } from 'react-router-dom';
import './PrivacyPage.css';

export function PrivacyPage() {
  return (
    <main className="container privacy-page">
      <header className="privacy-head">
        <div>
          <span className="hero-eyebrow">Privacy</span>
          <h1 className="privacy-title">Chính sách quyền riêng tư &amp; lưu trữ dữ liệu</h1>
        </div>
        <Link to="/" className="btn">← Back to Hub</Link>
      </header>

      <section className="privacy-card">
        <h2>1. Dữ liệu chúng tôi xử lý</h2>
        <ul>
          <li>
            <strong>Tài khoản:</strong> username, tên hiển thị, avatar tùy chọn và thông tin đăng
            nhập do hệ thống xác thực tự host trên máy chủ của dịch vụ xử lý.
          </li>
          <li>
            <strong>Tin nhắn chat 1-1 và nhóm:</strong> nội dung tin nhắn, người gửi/nhận, thời gian
            gửi và thành viên nhóm. Tin nhắn chỉ những người tham gia mới đọc được theo phân quyền
            phía máy chủ.
          </li>
          <li>
            <strong>Dữ liệu trận đấu:</strong> trạng thái phòng chơi, lượt đi, kết quả và dữ liệu
            cần thiết để đồng bộ 1v1.
          </li>
          <li>
            <strong>Nhật ký truy cập:</strong> sự kiện đăng nhập, thay đổi tài khoản, gửi tin nhắn và
            yêu cầu về dữ liệu, kèm thời gian và thông tin trình duyệt/IP nếu nền tảng cung cấp.
          </li>
          <li>
            <strong>Thoại và chia sẻ màn hình:</strong> âm thanh/hình ảnh được truyền trực tiếp giữa
            các trình duyệt qua WebRTC và không được ứng dụng ghi lại thành bản ghi âm/hình.
          </li>
        </ul>
      </section>

      <section className="privacy-card">
        <h2>2. Mục đích và căn cứ xử lý</h2>
        <p>
          Dữ liệu được xử lý để vận hành tài khoản, cung cấp chat/phòng chơi nhiều người, bảo vệ
          an toàn hệ thống, phòng chống lạm dụng và thực hiện quyền của người dùng theo yêu cầu
          hợp lệ. Tên đăng nhập/mật khẩu do hệ thống xác thực tự host xử lý; mật khẩu không được lưu trong
          mã nguồn ứng dụng.
        </p>
      </section>

      <section className="privacy-card">
        <h2>3. Lưu trữ: không tự xóa theo thời gian</h2>
        <p>
          Tin nhắn chat không còn cơ chế tự động xóa sau 24 giờ. Nội dung được lưu trữ lâu dài có
          kiểm soát để phục vụ dịch vụ. Việc xóa chỉ được thực hiện khi hết căn cứ lưu trữ, theo
          yêu cầu hợp lệ của người dùng, để xử lý vi phạm, hoặc theo yêu cầu của cơ quan có thẩm
          quyền. Nhật ký truy cập phục vụ điều tra được giữ tối thiểu 12 tháng. Dữ liệu thuộc diện
          phải lưu tại Việt Nam được giữ tối thiểu 24 tháng trong phạm vi nghĩa vụ áp dụng.
        </p>
        <p className="privacy-note">
          Vị trí đặt thực tế của cơ sở dữ liệu phụ thuộc vào vùng triển khai của nhà cung cấp hạ
          tầng đang được vận hành. Người dùng không nên gửi thông tin nhạy cảm không cần thiết qua
          chat.
        </p>
      </section>

      <section className="privacy-card">
        <h2>4. Quyền của bạn</h2>
        <ul>
          <li>Xem và tải xuống bản sao tin nhắn của chính bạn trong Settings.</li>
          <li>Chỉnh sửa tên hiển thị, avatar, username và mật khẩu.</li>
          <li>Gửi yêu cầu xóa dữ liệu/tài khoản từ Settings sau khi xác nhận mật khẩu.</li>
          <li>Yêu cầu hạn chế hoặc phản đối xử lý dữ liệu trong trường hợp phù hợp.</li>
        </ul>
        <p>
          Yêu cầu xóa được ghi nhận để xử lý có kiểm soát. Một số bản ghi tối thiểu có thể phải
          được giữ lại khi còn nghĩa vụ pháp lý, để giải quyết tranh chấp/vi phạm, hoặc để bảo mật
          hệ thống.
        </p>
        <p>
          <Link to="/settings#account" className="btn btn-primary">Mở Settings — dữ liệu của bạn</Link>
        </p>
      </section>

      <section className="privacy-card">
        <h2>5. Bảo mật và chia sẻ</h2>
        <ul>
          <li>Chat trực tuyến sử dụng phân quyền theo người tham gia phía máy chủ (RLS).</li>
          <li>Nhật ký truy cập không được hiển thị công khai và chỉ dùng cho vận hành/bảo mật.</li>
          <li>Dữ liệu không được bán. Dữ liệu chỉ được cung cấp cho nhà cung cấp hạ tầng cần thiết
            để vận hành dịch vụ hoặc cho cơ quan có thẩm quyền khi có yêu cầu hợp lệ.</li>
        </ul>
      </section>

      <p className="privacy-foot">
        Trang này mô tả cách ứng dụng hiện đang xử lý dữ liệu. Khi thay đổi nhà cung cấp hạ tầng,
        vùng lưu trữ hoặc chính sách lưu giữ, nội dung tại đây cần được cập nhật tương ứng.
      </p>
    </main>
  );
}
