import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getProfile, subscribeProfile, type AuthProfile } from '@/lib/auth';
import { formatChatPreview } from '@/lib/chat';
import { CATEGORY_LABELS, getAllGames } from '@/games/registry';
import {
  createAdminCloudRoot,
  deleteAdminCloudRoot,
  deleteAdminMessage,
  deleteAdminProfile,
  fetchAdminCloudRoots,
  fetchAdminDataRequests,
  fetchAdminHiddenGames,
  fetchAdminLogs,
  fetchAdminMessages,
  fetchAdminReports,
  fetchAdminSearchAiStatus,
  fetchAdminUsers,
  handleAdminDataRequest,
  resolveAdminReport,
  saveAdminSearchAiConfig,
  setAdminGameHidden,
  setAdminUserCfAiEnabled,
  setAdminUserDisabled,
  setAdminUserRole,
  setAdminUserSearchAiEnabled,
  setAdminUserStorageQuota,
  updateAdminCloudRoot,
  type AdminCloudRoot,
  type AdminDataRequestRow,
  type AdminHiddenGameRow,
  type AdminLogRow,
  type AdminMessageRow,
  type AdminReportRow,
  type AdminSearchAiStatus,
  type AdminUserRow,
} from '@/lib/admin';
import './AdminPage.css';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

type AdminTab = 'users' | 'games' | 'ai' | 'moderation' | 'storage' | 'logs';

function readInitialAdminTab(): AdminTab {
  const hash = window.location.hash.replace(/^#/, '');
  if (
    hash === 'users' ||
    hash === 'games' ||
    hash === 'ai' ||
    hash === 'moderation' ||
    hash === 'storage' ||
    hash === 'logs'
  ) {
    return hash;
  }
  return 'users';
}

export function AdminPage() {
  const [activeTab, setActiveTab] = useState<AdminTab>(readInitialAdminTab);
  const [profile, setProfile] = useState<AuthProfile>(() => getProfile());
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [messages, setMessages] = useState<AdminMessageRow[]>([]);
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [dataRequests, setDataRequests] = useState<AdminDataRequestRow[]>([]);
  const [logs, setLogs] = useState<AdminLogRow[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [messageQuery, setMessageQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [quotaDrafts, setQuotaDrafts] = useState<Record<string, string>>({});
  const [cloudRoots, setCloudRoots] = useState<AdminCloudRoot[]>([]);
  const [hiddenGameRows, setHiddenGameRows] = useState<AdminHiddenGameRow[]>([]);
  const [gameQuery, setGameQuery] = useState('');
  const [gameFilter, setGameFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [rootDraft, setRootDraft] = useState({ key: '', label: '', path: '' });
  const [searchStatus, setSearchStatus] = useState<AdminSearchAiStatus | null>(null);
  const [searchApiKeyDraft, setSearchApiKeyDraft] = useState('');
  const [showSearchKey, setShowSearchKey] = useState(false);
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
      fetchAdminCloudRoots()
        .then(setCloudRoots)
        .catch(() => undefined);
      fetchAdminSearchAiStatus()
        .then(setSearchStatus)
        .catch(() => undefined);
      fetchAdminHiddenGames()
        .then((res) => setHiddenGameRows(res.rows))
        .catch(() => undefined);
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
  const moderationAlertCount = openReportsCount + pendingRequestsCount;
  const cfSharedCount = users.filter((u) => u.role === 'admin' || u.cfAiEnabled).length;
  const searchSharedCount = users.filter((u) => u.role === 'admin' || u.searchAiEnabled).length;
  const allGames = getAllGames();
  const hiddenByGameId = new Map(hiddenGameRows.map((row) => [row.gameId, row]));
  const hiddenGamesCount = allGames.filter((g) => hiddenByGameId.has(g.id)).length;
  const visibleGamesCount = allGames.length - hiddenGamesCount;
  const normalizedGameQuery = gameQuery.trim().toLowerCase();
  const filteredGamesList = allGames.filter((g) => {
    const isHidden = hiddenByGameId.has(g.id);
    if (gameFilter === 'visible' && isHidden) return false;
    if (gameFilter === 'hidden' && !isHidden) return false;
    if (!normalizedGameQuery) return true;
    return (
      g.title.toLowerCase().includes(normalizedGameQuery) ||
      g.id.toLowerCase().includes(normalizedGameQuery) ||
      g.category.toLowerCase().includes(normalizedGameQuery) ||
      g.tagline.toLowerCase().includes(normalizedGameQuery)
    );
  });

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, '', `#${tab}`);
  };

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

      <nav className="admin-taskbar" role="tablist" aria-label="Nhóm cài đặt quản trị">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'users'}
          className={`admin-taskbar-tab ${activeTab === 'users' ? 'is-active' : ''}`}
          onClick={() => selectTab('users')}
        >
          <span aria-hidden="true">👥</span>
          <span>Tài khoản &amp; Quyền</span>
          <span className="admin-taskbar-pill">{users.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'games'}
          className={`admin-taskbar-tab ${activeTab === 'games' ? 'is-active' : ''}`}
          onClick={() => selectTab('games')}
        >
          <span aria-hidden="true">🎮</span>
          <span>Quản lý Game</span>
          <span className={`admin-taskbar-pill ${hiddenGamesCount > 0 ? 'is-alert' : ''}`}>
            {hiddenGamesCount > 0 ? `${hiddenGamesCount} ẩn` : allGames.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ai'}
          className={`admin-taskbar-tab ${activeTab === 'ai' ? 'is-active' : ''}`}
          onClick={() => selectTab('ai')}
        >
          <span aria-hidden="true">⚡</span>
          <span>AI &amp; Search</span>
          <span className={`admin-taskbar-pill ${searchStatus?.configured ? 'is-ok' : ''}`}>
            {searchStatus?.configured ? '✓' : '—'}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'moderation'}
          className={`admin-taskbar-tab ${activeTab === 'moderation' ? 'is-active' : ''}`}
          onClick={() => selectTab('moderation')}
        >
          <span aria-hidden="true">🛡️</span>
          <span>Kiểm duyệt &amp; Tuân thủ</span>
          {moderationAlertCount > 0 ? (
            <span className="admin-taskbar-pill is-alert">{moderationAlertCount}</span>
          ) : (
            <span className="admin-taskbar-pill">{reports.length + dataRequests.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'storage'}
          className={`admin-taskbar-tab ${activeTab === 'storage' ? 'is-active' : ''}`}
          onClick={() => selectTab('storage')}
        >
          <span aria-hidden="true">💾</span>
          <span>Cloud &amp; Ổ cứng</span>
          <span className="admin-taskbar-pill">{cloudRoots.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'logs'}
          className={`admin-taskbar-tab ${activeTab === 'logs' ? 'is-active' : ''}`}
          onClick={() => selectTab('logs')}
        >
          <span aria-hidden="true">📜</span>
          <span>Nhật ký an ninh</span>
          <span className="admin-taskbar-pill">{logs.length}</span>
        </button>
      </nav>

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

      {activeTab === 'games' && (
        <section className="admin-card">
          <div className="admin-card-head">
            <div>
              <h2>Quản lý hiển thị Game</h2>
              <p className="admin-muted" style={{ margin: '4px 0 0', fontSize: '0.84rem' }}>
                Tổng <strong>{allGames.length}</strong> game · Đang hiển thị{' '}
                <strong>{visibleGamesCount}</strong> · Đang ẩn <strong>{hiddenGamesCount}</strong>.
                Game bị ẩn sẽ biến mất khỏi trang chủ và carousel; chỉ tài khoản Admin vẫn mở xem
                trước được.
              </p>
            </div>
            <div className="admin-search">
              <input
                type="search"
                value={gameQuery}
                onChange={(e) => setGameQuery(e.target.value)}
                placeholder="Tìm theo tên, id hoặc thể loại..."
                aria-label="Tìm kiếm game"
              />
            </div>
          </div>

          <div className="admin-game-filter-pills" role="group" aria-label="Lọc trạng thái game">
            <button
              type="button"
              className={`pill-btn ${gameFilter === 'all' ? 'active' : ''}`}
              onClick={() => setGameFilter('all')}
            >
              Tất cả ({allGames.length})
            </button>
            <button
              type="button"
              className={`pill-btn ${gameFilter === 'visible' ? 'active' : ''}`}
              onClick={() => setGameFilter('visible')}
            >
              Đang hiển thị ({visibleGamesCount})
            </button>
            <button
              type="button"
              className={`pill-btn ${gameFilter === 'hidden' ? 'active' : ''}`}
              onClick={() => setGameFilter('hidden')}
            >
              Đang ẩn ({hiddenGamesCount})
            </button>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Game</th>
                  <th>Thể loại</th>
                  <th>Trạng thái</th>
                  <th>Hành động</th>
                </tr>
              </thead>
              <tbody>
                {filteredGamesList.map((game) => {
                  const hiddenMeta = hiddenByGameId.get(game.id);
                  const isHidden = Boolean(hiddenMeta);
                  const rowBusy = busyId === `game:${game.id}`;
                  return (
                    <tr key={game.id} className={isHidden ? 'admin-game-row-hidden' : ''}>
                      <td>
                        <div className="admin-game-cell">
                          <span
                            className="admin-game-icon"
                            style={{
                              borderColor: `${game.accentColor}66`,
                              background: `${game.accentColor}1f`,
                            }}
                            aria-hidden="true"
                          >
                            {game.icon}
                          </span>
                          <div>
                            <strong>{game.title}</strong>{' '}
                            <code className="admin-muted" style={{ fontSize: '0.74rem' }}>
                              {game.id}
                            </code>
                            <div className="admin-muted" style={{ fontSize: '0.78rem' }}>
                              {game.tagline}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>{CATEGORY_LABELS[game.category]}</td>
                      <td>
                        {isHidden ? (
                          <div>
                            <span className="admin-badge admin-badge-disabled" style={{ marginLeft: 0 }}>
                              Đang ẩn
                            </span>
                            {(hiddenMeta?.hiddenBy || hiddenMeta?.hiddenAt) && (
                              <div className="admin-muted" style={{ fontSize: '0.72rem', marginTop: 4 }}>
                                {hiddenMeta.hiddenBy ? `@${hiddenMeta.hiddenBy}` : 'admin'} ·{' '}
                                {formatDate(hiddenMeta.hiddenAt ?? null)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="admin-badge" style={{ marginLeft: 0 }}>
                            Đang hiển thị
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="admin-actions">
                          <button
                            type="button"
                            className={isHidden ? 'btn btn-primary' : 'btn btn-danger'}
                            disabled={rowBusy || busyId !== null}
                            onClick={() =>
                              void runAction(
                                `game:${game.id}`,
                                async () => {
                                  await setAdminGameHidden(game.id, !isHidden);
                                },
                                isHidden
                                  ? `Đã hiển thị lại "${game.title}".`
                                  : `Đã ẩn "${game.title}" khỏi sảnh game.`,
                              )
                            }
                          >
                            {rowBusy ? 'Đang lưu…' : isHidden ? 'Hiện lại' : 'Ẩn game'}
                          </button>
                          <Link to={`/play/${game.id}`} className="btn">
                            Mở ↗
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredGamesList.length === 0 && (
                  <tr>
                    <td colSpan={4} className="admin-muted" style={{ textAlign: 'center', padding: 18 }}>
                      Không có game nào khớp bộ lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'ai' && (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>
              Web Search API (Agent Tool){' '}
              <span className={`admin-badge ${searchStatus?.configured ? '' : 'admin-badge-disabled'}`}>
                {searchStatus?.configured
                  ? `Đã cấu hình (${searchStatus.source === 'env' ? '.env' : searchStatus.keyHint ?? 'db'})`
                  : 'Chưa cấu hình'}
              </span>
            </h2>
            <button type="button" className="btn" onClick={() => selectTab('users')}>
              Cấp quyền theo tài khoản →
            </button>
          </div>
          <p className="admin-muted admin-ai-desc">
            Dùng cho chế độ <strong>Agent Mode</strong> trong AI Studio khi model không có tìm kiếm gốc.
            Server gọi <code>{searchStatus?.endpoint ?? 'https://search.orzntg.id.vn/search'}?q=...&amp;format=json</code>{' '}
            với header <code>Authorization: Bearer &lt;API_KEY&gt;</code>. API Key được mã hóa AES-256-GCM tại nơi lưu trữ.
          </p>

          <div className="admin-ai-stats">
            <div className="admin-ai-stat">
              <span className="admin-muted">Tài khoản có Cloudflare AI</span>
              <strong>{cfSharedCount}</strong>
            </div>
            <div className="admin-ai-stat">
              <span className="admin-muted">Tài khoản có Search AI</span>
              <strong>{searchSharedCount}</strong>
            </div>
            <div className="admin-ai-stat">
              <span className="admin-muted">Trạng thái Search API</span>
              <strong>{searchStatus?.configured ? 'Sẵn sàng' : 'Chưa có key'}</strong>
            </div>
          </div>

          {searchStatus?.source === 'env' ? (
            <p className="admin-muted" style={{ marginTop: 12 }}>
              API key đang được nạp từ biến môi trường <code>ORZ_SEARCH_API_KEY</code> trên server.
            </p>
          ) : (
            <form
              className="admin-ai-form"
              onSubmit={(e) => {
                e.preventDefault();
                const key = searchApiKeyDraft.trim();
                if (!key) {
                  setError('Hãy nhập Search API Key trước khi lưu.');
                  return;
                }
                void runAction(
                  'search-ai-config',
                  async () => {
                    const next = await saveAdminSearchAiConfig(key);
                    setSearchStatus(next);
                    setSearchApiKeyDraft('');
                  },
                  'Đã lưu Search API Key (mã hóa AES-256-GCM).',
                );
              }}
            >
              <label className="admin-ai-field">
                <span>Bearer API Key</span>
                <div className="admin-ai-input-row">
                  <input
                    type={showSearchKey ? 'text' : 'password'}
                    value={searchApiKeyDraft}
                    onChange={(e) => setSearchApiKeyDraft(e.target.value)}
                    placeholder={
                      searchStatus?.configured
                        ? 'Nhập key mới để thay thế key hiện tại…'
                        : 'Nhập API Key của search.orzntg.id.vn…'
                    }
                    aria-label="Search API Key"
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowSearchKey((v) => !v)}
                  >
                    {showSearchKey ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </label>
              <div className="admin-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busyId === 'search-ai-config' || !searchApiKeyDraft.trim()}
                >
                  {busyId === 'search-ai-config' ? 'Đang lưu…' : 'Lưu API Key'}
                </button>
                {searchStatus?.configured && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busyId === 'search-ai-config'}
                    onClick={() => {
                      if (!window.confirm('Xóa Search API Key khỏi server?')) return;
                      void runAction(
                        'search-ai-config',
                        async () => {
                          const next = await saveAdminSearchAiConfig('');
                          setSearchStatus(next);
                          setSearchApiKeyDraft('');
                        },
                        'Đã xóa Search API Key.',
                      );
                    }}
                  >
                    Xóa key
                  </button>
                )}
              </div>
            </form>
          )}
        </section>
      )}

      {activeTab === 'moderation' && (
        <>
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
        </>
      )}

      {activeTab === 'users' && (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>
              Tài khoản ({users.length}){' '}
              <span className="admin-badge">⚡ Cloudflare AI: {cfSharedCount}</span>
            </h2>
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
                <th>Cloud (GB)</th>
                <th>Cloudflare AI</th>
                <th>Search AI</th>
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
                      <div className="admin-quota-cell">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          className="admin-quota-input"
                          value={quotaDrafts[user.id] ?? String(user.storageQuotaGb ?? 0)}
                          onChange={(e) =>
                            setQuotaDrafts((prev) => ({ ...prev, [user.id]: e.target.value }))
                          }
                          aria-label={`Cloud quota GB for ${user.username}`}
                        />
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => {
                            const gb = Number(quotaDrafts[user.id] ?? user.storageQuotaGb ?? 0);
                            if (!Number.isFinite(gb) || gb < 0) {
                              setError('Storage quota must be 0 GB or more.');
                              return;
                            }
                            void runAction(
                              user.id,
                              () =>
                                setAdminUserStorageQuota(user, gb).then(() => {
                                  setQuotaDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[user.id];
                                    return next;
                                  });
                                }),
                              `Đã cấp ${gb} GB Cloud cho @${user.username}.`,
                            );
                          }}
                        >
                          Lưu
                        </button>
                      </div>
                    </td>
                    <td>
                      {user.role === 'admin' ? (
                        <span className="admin-badge">Admin (Mặc định)</span>
                      ) : (
                        <button
                          type="button"
                          className={`btn ${user.cfAiEnabled ? 'btn-primary' : ''}`}
                          disabled={busy}
                          onClick={() => {
                            const next = !user.cfAiEnabled;
                            void runAction(
                              user.id,
                              () => setAdminUserCfAiEnabled(user, next),
                              next
                                ? `Đã chia sẻ Cloudflare Workers AI cho @${user.username}.`
                                : `Đã tắt quyền Cloudflare Workers AI của @${user.username}.`,
                            );
                          }}
                        >
                          {user.cfAiEnabled ? '⚡ Đang chia sẻ' : 'Chia sẻ'}
                        </button>
                      )}
                    </td>
                    <td>
                      {user.role === 'admin' ? (
                        <span className="admin-badge">Admin (Mặc định)</span>
                      ) : (
                        <button
                          type="button"
                          className={`btn ${user.searchAiEnabled ? 'btn-primary' : ''}`}
                          disabled={busy}
                          onClick={() => {
                            const next = !user.searchAiEnabled;
                            void runAction(
                              user.id,
                              () => setAdminUserSearchAiEnabled(user, next),
                              next
                                ? `Đã cấp quyền Web Search AI cho @${user.username}.`
                                : `Đã tắt quyền Web Search AI của @${user.username}.`,
                            );
                          }}
                        >
                          {user.searchAiEnabled ? '🔍 Đang chia sẻ' : 'Chia sẻ'}
                        </button>
                      )}
                    </td>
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
                  <td colSpan={9}>Chưa có tài khoản nào khớp tìm kiếm.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {activeTab === 'ai' && (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>
              Web Search API (Agent Tool){' '}
              <span className={`admin-badge ${searchStatus?.configured ? '' : 'admin-badge-disabled'}`}>
                {searchStatus?.configured
                  ? `Đã cấu hình (${searchStatus.source === 'env' ? '.env' : searchStatus.keyHint ?? 'db'})`
                  : 'Chưa cấu hình'}
              </span>
            </h2>
            <button type="button" className="btn" onClick={() => selectTab('users')}>
              Cấp quyền theo tài khoản →
            </button>
          </div>
          <p className="admin-muted admin-ai-desc">
            Dùng cho chế độ <strong>Agent Mode</strong> trong AI Studio khi model không có tìm kiếm gốc.
            Server gọi <code>{searchStatus?.endpoint ?? 'https://search.orzntg.id.vn/search'}?q=...&amp;format=json</code>{' '}
            với header <code>Authorization: Bearer &lt;API_KEY&gt;</code>. API Key được mã hóa AES-256-GCM tại nơi lưu trữ.
          </p>

          <div className="admin-ai-stats">
            <div className="admin-ai-stat">
              <span className="admin-muted">Tài khoản có Cloudflare AI</span>
              <strong>{cfSharedCount}</strong>
            </div>
            <div className="admin-ai-stat">
              <span className="admin-muted">Tài khoản có Search AI</span>
              <strong>{searchSharedCount}</strong>
            </div>
            <div className="admin-ai-stat">
              <span className="admin-muted">Trạng thái Search API</span>
              <strong>{searchStatus?.configured ? 'Sẵn sàng' : 'Chưa có key'}</strong>
            </div>
          </div>

          {searchStatus?.source === 'env' ? (
            <p className="admin-muted" style={{ marginTop: 12 }}>
              API key đang được nạp từ biến môi trường <code>ORZ_SEARCH_API_KEY</code> trên server.
            </p>
          ) : (
            <form
              className="admin-ai-form"
              onSubmit={(e) => {
                e.preventDefault();
                const key = searchApiKeyDraft.trim();
                if (!key) {
                  setError('Hãy nhập Search API Key trước khi lưu.');
                  return;
                }
                void runAction(
                  'search-ai-config',
                  async () => {
                    const next = await saveAdminSearchAiConfig(key);
                    setSearchStatus(next);
                    setSearchApiKeyDraft('');
                  },
                  'Đã lưu Search API Key (mã hóa AES-256-GCM).',
                );
              }}
            >
              <label className="admin-ai-field">
                <span>Bearer API Key</span>
                <div className="admin-ai-input-row">
                  <input
                    type={showSearchKey ? 'text' : 'password'}
                    value={searchApiKeyDraft}
                    onChange={(e) => setSearchApiKeyDraft(e.target.value)}
                    placeholder={
                      searchStatus?.configured
                        ? 'Nhập key mới để thay thế key hiện tại…'
                        : 'Nhập API Key của search.orzntg.id.vn…'
                    }
                    aria-label="Search API Key"
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowSearchKey((v) => !v)}
                  >
                    {showSearchKey ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </label>
              <div className="admin-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busyId === 'search-ai-config' || !searchApiKeyDraft.trim()}
                >
                  {busyId === 'search-ai-config' ? 'Đang lưu…' : 'Lưu API Key'}
                </button>
                {searchStatus?.configured && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busyId === 'search-ai-config'}
                    onClick={() => {
                      if (!window.confirm('Xóa Search API Key khỏi server?')) return;
                      void runAction(
                        'search-ai-config',
                        async () => {
                          const next = await saveAdminSearchAiConfig('');
                          setSearchStatus(next);
                          setSearchApiKeyDraft('');
                        },
                        'Đã xóa Search API Key.',
                      );
                    }}
                  >
                    Xóa key
                  </button>
                )}
              </div>
            </form>
          )}
        </section>
      )}

      {activeTab === 'moderation' && (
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
      )}

      {activeTab === 'storage' && (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>Ổ cứng Cloud ({cloudRoots.length})</h2>
          <form
            className="admin-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (!rootDraft.key.trim() || !rootDraft.label.trim() || !rootDraft.path.trim()) return;
              void runAction(
                'cloud-root-new',
                async () => {
                  await createAdminCloudRoot({
                    key: rootDraft.key.trim(),
                    label: rootDraft.label.trim(),
                    path: rootDraft.path.trim(),
                  });
                  setRootDraft({ key: '', label: '', path: '' });
                },
                'Đã thêm ổ cứng mới.',
              );
            }}
          >
            <input
              value={rootDraft.key}
              onChange={(e) => setRootDraft((d) => ({ ...d, key: e.target.value }))}
              placeholder="key (vd ssd2)"
              aria-label="Disk key"
            />
            <input
              value={rootDraft.label}
              onChange={(e) => setRootDraft((d) => ({ ...d, label: e.target.value }))}
              placeholder="Nhãn hiển thị"
              aria-label="Disk label"
            />
            <input
              value={rootDraft.path}
              onChange={(e) => setRootDraft((d) => ({ ...d, path: e.target.value }))}
              placeholder="Đường dẫn tuyệt đối (vd /mnt/SSD2/cloud)"
              aria-label="Disk path"
              style={{ minWidth: 220 }}
            />
            <button type="submit" className="btn" disabled={busyId === 'cloud-root-new'}>
              Thêm ổ
            </button>
          </form>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Nhãn</th>
                <th>Đường dẫn</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {cloudRoots.map((root) => (
                <tr key={root.id}>
                  <td>
                    <strong>{root.key}</strong>
                  </td>
                  <td>{root.label}</td>
                  <td>
                    <span className="admin-muted">{root.path}</span>
                  </td>
                  <td>
                    {root.enabled ? (
                      <span className="admin-badge">Đang dùng</span>
                    ) : (
                      <span className="admin-badge admin-badge-disabled">Đã tắt</span>
                    )}
                  </td>
                  <td>
                    <div className="admin-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={busyId === root.id}
                          onClick={() =>
                          void runAction(
                            root.id,
                            async () => {
                              await updateAdminCloudRoot(root.id, { enabled: !root.enabled });
                            },
                            root.enabled ? `Đã tắt ổ ${root.key}.` : `Đã bật ổ ${root.key}.`,
                          )
                        }
                      >
                        {root.enabled ? 'Tắt' : 'Bật'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busyId === root.id}
                        onClick={() => {
                          if (window.confirm(`Xóa ổ "${root.key}"? (chỉ khi ổ trống)`)) {
                            void runAction(
                              root.id,
                              () => deleteAdminCloudRoot(root.id),
                              `Đã xóa ổ ${root.key}.`,
                            );
                          }
                        }}
                      >
                        Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {cloudRoots.length === 0 && (
                <tr>
                  <td colSpan={5}>Chưa có ổ cứng nào.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {activeTab === 'logs' && (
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
      )}
    </main>
  );
}
