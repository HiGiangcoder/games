import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getProfile, subscribeProfile, type AuthProfile } from '@/lib/auth';
import { formatChatPreview } from '@/lib/chat';
import {
  deleteAdminMessage,
  deleteAdminProfile,
  fetchAdminDataRequests,
  fetchAdminLogs,
  fetchAdminMessages,
  fetchAdminReports,
  fetchAdminUsers,
  handleAdminDataRequest,
  resolveAdminReport,
  setAdminUserDisabled,
  setAdminUserRole,
  type AdminDataRequestRow,
  type AdminLogRow,
  type AdminMessageRow,
  type AdminReportRow,
  type AdminUserRow,
} from '@/lib/admin';
import './AdminPage.css';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function AdminPage() {
  const [profile, setProfile] = useState<AuthProfile>(() => getProfile());
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [messages, setMessages] = useState<AdminMessageRow[]>([]);
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [dataRequests, setDataRequests] = useState<AdminDataRequestRow[]>([]);
  const [logs, setLogs] = useState<AdminLogRow[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [messageQuery, setMessageQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeProfile(setProfile), []);

  const isAdmin = profile.role === 'admin' && profile.username;
  const myUsername = profile.username?.trim().toLowerCase() ?? '';

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setError(null);
    try {
      const [nextUsers, nextMessages, nextReports, nextDataRequests, nextLogs] = await Promise.all([
        fetchAdminUsers(userQuery),
        fetchAdminMessages(messageQuery),
        fetchAdminReports().catch(() => [] as AdminReportRow[]),
        fetchAdminDataRequests().catch(() => [] as AdminDataRequestRow[]),
        fetchAdminLogs().catch(() => [] as AdminLogRow[]),
      ]);
      setUsers(nextUsers);
      setMessages(nextMessages);
      setReports(nextReports);
      setDataRequests(nextDataRequests);
      setLogs(nextLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load admin data.');
    }
  }, [isAdmin, messageQuery, userQuery]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runAction = async (id: string, action: () => Promise<void>, success: string) => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Action failed. Check that you are still an active admin.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!profile.username) {
    return (
      <main className="container admin-page">
        <h1>Admin</h1>
        <p>Sign in first, then open this page with an admin account.</p>
        <Link to="/settings#account" className="btn btn-primary">
          Go to Settings
        </Link>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="container admin-page">
        <h1>Admin</h1>
        <p>
          This area is restricted to administrators. Ask an admin to grant your account the admin
          role in the database if needed.
        </p>
        <Link to="/" className="btn">
          Back to Hub
        </Link>
      </main>
    );
  }

  const openReportsCount = reports.filter((r) => r.status === 'open').length;
  const pendingRequestsCount = dataRequests.filter((r) => r.status === 'pending').length;

  return (
    <main className="container admin-page">
      <header className="admin-head">
        <div>
          <span className="hero-eyebrow">Admin &amp; Compliance</span>
          <h1>Quản lý ORZ Games</h1>
          <p>
            Xin chào @{profile.username}. Dữ liệu tin nhắn được mã hóa AES-256-GCM tại nơi lưu trữ;
            mọi thao tác quản trị được ghi nhật ký tối thiểu 12 tháng.
          </p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => void loadAll()}
          disabled={busyId !== null}
        >
          ↻ Tải lại
        </button>
      </header>

      {error && (
        <p className="admin-alert admin-alert-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-alert" role="status">
          {notice}
        </p>
      )}

      <section className="admin-card">
        <div className="admin-card-head">
          <h2>
            Báo cáo vi phạm ({openReportsCount} chờ xử lý / {reports.length} tổng)
          </h2>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Người báo cáo → Đối tượng</th>
                <th>Lý do &amp; Trích đoạn</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((rep) => {
                const busy = busyId === rep.id;
                return (
                  <tr key={rep.id}>
                    <td>{formatDate(rep.createdAt)}</td>
                    <td>
                      @{rep.reporterUsername} → <strong>@{rep.targetUsername ?? 'unknown'}</strong>
                    </td>
                    <td className="admin-message-body">
                      <div>
                        <span className="admin-badge">{rep.reason}</span>
                      </div>
                      {rep.messageSnapshot && (
                        <div className="admin-muted">“{formatChatPreview(rep.messageSnapshot)}”</div>
                      )}
                      {rep.details && <div className="admin-muted">Ghi chú: {rep.details}</div>}
                    </td>
                    <td>
                      {rep.status === 'open' ? (
                        <span className="admin-badge admin-badge-disabled">Chờ xử lý</span>
                      ) : (
                        <span>
                          {rep.status} {rep.resolvedBy ? `(bởi @${rep.resolvedBy})` : ''}
                        </span>
                      )}
                    </td>
                    <td>
                      {rep.status === 'open' ? (
                        <div className="admin-actions">
                          {rep.messageId && (
                            <button
                              type="button"
                              className="btn btn-danger"
                              disabled={busy}
                              onClick={() => {
                                if (window.confirm('Xoá tin nhắn vi phạm và đánh dấu đã xử lý?')) {
                                  void runAction(
                                    rep.id,
                                    () =>
                                      resolveAdminReport(rep.id, 'resolved', {
                                        deleteMessage: true,
                                        resolutionNote: 'Removed violating message',
                                      }),
                                    'Đã xoá tin nhắn và đóng báo cáo.',
                                  );
                                }
                              }}
                            >
                              Xoá tin &amp; Xử lý
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                rep.id,
                                () => resolveAdminReport(rep.id, 'resolved'),
                                'Đã đánh dấu xử lý.',
                              )
                            }
                          >
                            Đã xử lý
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                rep.id,
                                () => resolveAdminReport(rep.id, 'dismissed'),
                                'Đã bỏ qua báo cáo.',
                              )
                            }
                          >
                            Bỏ qua
                          </button>
                        </div>
                      ) : (
                        <span className="admin-muted">{formatDate(rep.resolvedAt)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {reports.length === 0 && (
                <tr>
                  <td colSpan={5}>Chưa có báo cáo vi phạm nào.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <h2>
            Yêu cầu quyền dữ liệu cá nhân ({pendingRequestsCount} chờ / {dataRequests.length} tổng)
          </h2>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Tài khoản</th>
                <th>Loại yêu cầu &amp; Lý do</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {dataRequests.map((reqRow) => {
                const busy = busyId === reqRow.id;
                return (
                  <tr key={reqRow.id}>
                    <td>{formatDate(reqRow.createdAt)}</td>
                    <td>
                      <strong>@{reqRow.username}</strong>
                      {reqRow.anonymizedProfile && (
                        <span className="admin-badge">đã ẩn danh hồ sơ</span>
                      )}
                    </td>
                    <td className="admin-message-body">
                      <div>
                        <strong>
                          {reqRow.requestType === 'withdraw_consent'
                            ? 'Rút đồng ý xử lý dữ liệu'
                            : 'Yêu cầu xoá dữ liệu / tài khoản'}
                        </strong>
                      </div>
                      {reqRow.reason && <div className="admin-muted">{reqRow.reason}</div>}
                    </td>
                    <td>{reqRow.status}</td>
                    <td>
                      {reqRow.status === 'pending' ? (
                        <div className="admin-actions">
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                reqRow.id,
                                () =>
                                  handleAdminDataRequest(
                                    reqRow.id,
                                    'completed',
                                    'Processed per Vietnam PDPL 91/2025',
                                  ),
                                `Đã hoàn tất yêu cầu của @${reqRow.username}.`,
                              )
                            }
                          >
                            Hoàn tất
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                reqRow.id,
                                () =>
                                  handleAdminDataRequest(
                                    reqRow.id,
                                    'rejected',
                                    'Retained under statutory obligation',
                                  ),
                                `Đã từ chối yêu cầu của @${reqRow.username}.`,
                              )
                            }
                          >
                            Từ chối
                          </button>
                        </div>
                      ) : (
                        <span className="admin-muted">{formatDate(reqRow.handledAt)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {dataRequests.length === 0 && (
                <tr>
                  <td colSpan={5}>Chưa có yêu cầu xoá dữ liệu hoặc rút đồng ý nào.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <h2>Tài khoản ({users.length})</h2>
          <form
            className="admin-search"
            onSubmit={(e) => {
              e.preventDefault();
              void loadAll();
            }}
          >
            <input
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Tìm username hoặc tên hiển thị…"
              aria-label="Search users"
            />
            <button type="submit" className="btn">
              Tìm
            </button>
          </form>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Trạng thái</th>
                <th>Đồng ý chính sách</th>
                <th>Ngày tạo</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isSelf = user.username.trim().toLowerCase() === myUsername;
                const busy = busyId === user.id;
                return (
                  <tr key={user.id}>
                    <td>
                      <strong>@{user.username}</strong>
                      {user.displayName && user.displayName !== user.username ? (
                        <span className="admin-muted"> · {user.displayName}</span>
                      ) : null}
                      {isSelf && <span className="admin-badge">you</span>}
                      {user.disabledReason && (
                        <div className="admin-muted">{user.disabledReason}</div>
                      )}
                    </td>
                    <td>{user.role}</td>
                    <td>
                      {user.isDisabled ? (
                        <span className="admin-badge admin-badge-disabled">Đã khoá</span>
                      ) : (
                        'Hoạt động'
                      )}
                    </td>
                    <td>{user.privacyConsentAt ? formatDate(user.privacyConsentAt) : 'Legacy'}</td>
                    <td>{formatDate(user.createdAt)}</td>
                    <td>
                      <div className="admin-actions">
                        {user.isDisabled ? (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy || isSelf}
                            onClick={() =>
                              void runAction(
                                user.id,
                                () => setAdminUserDisabled(user, false),
                                `Đã mở khoá @${user.username}.`,
                              )
                            }
                          >
                            Mở khoá
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy || isSelf}
                            onClick={() =>
                              void runAction(
                                user.id,
                                () => setAdminUserDisabled(user, true, 'Locked by admin'),
                                `Đã khoá @${user.username} và thu hồi toàn bộ phiên đăng nhập.`,
                              )
                            }
                          >
                            Khoá
                          </button>
                        )}
                        {user.role === 'user' ? (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy || isSelf}
                            onClick={() =>
                              void runAction(
                                user.id,
                                () => setAdminUserRole(user, 'admin'),
                                `@${user.username} is now admin.`,
                              )
                            }
                          >
                            Cấp admin
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy || isSelf}
                            onClick={() =>
                              void runAction(
                                user.id,
                                () => setAdminUserRole(user, 'user'),
                                `Đã gỡ admin khỏi @${user.username}.`,
                              )
                            }
                          >
                            Gỡ admin
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={busy || isSelf}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Xoá hồ sơ @${user.username}? Hành động này sẽ xoá tài khoản và phiên đăng nhập của người dùng.`,
                              )
                            ) {
                              void runAction(
                                user.id,
                                () => deleteAdminProfile(user),
                                `Đã xoá hồ sơ @${user.username}.`,
                              );
                            }
                          }}
                        >
                          Xoá hồ sơ
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={6}>Chưa có tài khoản nào khớp tìm kiếm.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <h2>Tin nhắn gần nhất (giải mã AES-256-GCM cho kiểm duyệt)</h2>
          <form
            className="admin-search"
            onSubmit={(e) => {
              e.preventDefault();
              void loadAll();
            }}
          >
            <input
              value={messageQuery}
              onChange={(e) => setMessageQuery(e.target.value)}
              placeholder="Tìm người gửi, người nhận hoặc nội dung…"
              aria-label="Search messages"
            />
            <button type="submit" className="btn">
              Tìm
            </button>
          </form>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Từ → Đến</th>
                <th>Nội dung</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((message) => (
                <tr key={message.id}>
                  <td>{formatDate(message.createdAt)}</td>
                  <td>
                    @{message.senderUsername} → @{message.recipientUsername}
                  </td>
                  <td className="admin-message-body">{formatChatPreview(message.body)}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busyId === message.id}
                      onClick={() => {
                        if (window.confirm('Xoá tin nhắn vi phạm này?')) {
                          void runAction(
                            message.id,
                            () => deleteAdminMessage(message),
                            'Đã xoá tin nhắn.',
                          );
                        }
                      }}
                    >
                      Xoá tin
                    </button>
                  </td>
                </tr>
              ))}
              {messages.length === 0 && (
                <tr>
                  <td colSpan={4}>Chưa có tin nhắn nào khớp tìm kiếm.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-card">
        <h2>Nhật ký quản trị &amp; an ninh truy cập gần nhất (lưu ≥ 12 tháng)</h2>
        {logs.length === 0 ? (
          <p className="admin-muted">
            Chưa tải được nhật ký. Bảng `access_logs` chỉ đọc được bằng quyền vận hành phù hợp.
          </p>
        ) : (
          <ul className="admin-log-list">
            {logs.map((log) => (
              <li key={log.id}>
                <span>{formatDate(log.createdAt)}</span>
                <strong>{log.eventType}</strong>
                <span>@{log.username ?? 'unknown'}</span>
                {log.ipAddress && <span className="admin-muted">IP: {log.ipAddress}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
