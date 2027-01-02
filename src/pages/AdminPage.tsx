import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getProfile, subscribeProfile, type AuthProfile } from '@/lib/auth';
import { formatChatPreview } from '@/lib/chat';
import { CATEGORY_LABELS, getAllGames } from '@/games/registry';
import {
  createAdminCloudRoot,
  deleteAdminCloudRoot,
  deleteAdminMessage,
  deleteAdminProfile,
  fetchAdminCloudRootItems,
  fetchAdminCloudRoots,
  fetchAdminCloudSyncJob,
  fetchAdminCloudSyncJobs,
  fetchAdminDataRequests,
  fetchAdminDiscoveredMounts,
  fetchAdminHiddenGames,
  fetchAdminLogs,
  fetchAdminMessages,
  fetchAdminReports,
  fetchAdminSearchAiStatus,
  fetchAdminUsers,
  fetchAdminVoiceTurnStatus,
  handleAdminDataRequest,
  purgeAdminCloudRootTrash,
  resolveAdminReport,
  saveAdminSearchAiConfig,
  saveAdminVoiceTurnConfig,
  setAdminGameHidden,
  setAdminUserCfAiEnabled,
  setAdminUserDisabled,
  setAdminUserRole,
  setAdminUserSearchAiEnabled,
  setAdminUserStorageQuota,
  startAdminCloudExportJob,
  startAdminCloudImportJob,
  updateAdminCloudRoot,
  verifyAdminCloudRoot,
  type AdminCloudExportResult,
  type AdminCloudImportResult,
  type AdminCloudRoot,
  type AdminCloudRootItemsResponse,
  type AdminCloudRootVerification,
  type AdminCloudSyncJob,
  type AdminDataRequestRow,
  type AdminDiscoveredMount,
  type AdminHiddenGameRow,
  type AdminLogRow,
  type AdminMessageRow,
  type AdminReportRow,
  type AdminSearchAiStatus,
  type AdminUserRow,
  type AdminVoiceTurnStatus,
} from '@/lib/admin';
import './AdminPage.css';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : mb.toFixed(0)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function isSameOrSubPath(candidate: string, rootPath: string): boolean {
  const c = candidate.trim().replace(/\/+$/, '') || '/';
  const r = rootPath.trim().replace(/\/+$/, '') || '/';
  if (c === r) return true;
  if (r === '/') return false;
  return c.startsWith(`${r}/`);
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
  const location = useLocation();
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
  const [editingRoot, setEditingRoot] = useState<{
    id: string;
    key: string;
    label: string;
    path: string;
  } | null>(null);
  const [inspectedRoot, setInspectedRoot] = useState<AdminCloudRootItemsResponse | null>(null);
  const [forceDeleteConfirm, setForceDeleteConfirm] = useState('');
  const [rootVerify, setRootVerify] = useState<{
    label: string;
    result: AdminCloudRootVerification;
  } | null>(null);
  const [rootChecksById, setRootChecksById] = useState<Record<string, AdminCloudRootVerification>>({});
  const [discoveredMounts, setDiscoveredMounts] = useState<AdminDiscoveredMount[]>([]);
  const [inDockerEnv, setInDockerEnv] = useState(false);
  const [syncDirection, setSyncDirection] = useState<'import' | 'export'>('import');
  const [syncUserId, setSyncUserId] = useState('');
  const [syncRootKey, setSyncRootKey] = useState('home');
  const [syncFolderPath, setSyncFolderPath] = useState('');
  const [syncHostPath, setSyncHostPath] = useState('');
  const [syncMode, setSyncMode] = useState<'copy' | 'move'>('copy');
  const [syncConflict, setSyncConflict] = useState<'skip' | 'overwrite'>('skip');
  const [syncIgnoreQuota, setSyncIgnoreQuota] = useState(false);
  const [syncResult, setSyncResult] = useState<
    | { kind: 'import'; data: AdminCloudImportResult }
    | { kind: 'export'; data: AdminCloudExportResult }
    | null
  >(null);
  const [activeSyncJob, setActiveSyncJob] = useState<AdminCloudSyncJob | null>(null);
  const [searchStatus, setSearchStatus] = useState<AdminSearchAiStatus | null>(null);
  const [searchApiKeyDraft, setSearchApiKeyDraft] = useState('');
  const [showSearchKey, setShowSearchKey] = useState(false);
  const [turnStatus, setTurnStatus] = useState<AdminVoiceTurnStatus | null>(null);
  const [turnMode, setTurnMode] = useState<'cloudflare' | 'static' | 'secret'>('cloudflare');
  const [turnCfTokenId, setTurnCfTokenId] = useState('');
  const [turnCfApiToken, setTurnCfApiToken] = useState('');
  const [turnUrls, setTurnUrls] = useState('');
  const [turnUser, setTurnUser] = useState('');
  const [turnCredential, setTurnCredential] = useState('');
  const [turnSecret, setTurnSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeProfile(setProfile), []);

  useEffect(() => {
    setActiveTab(readInitialAdminTab());
  }, [location.hash]);

  useEffect(() => {
    const onHashChange = () => setActiveTab(readInitialAdminTab());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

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
        .then((list) => {
          setCloudRoots(list);
          setSyncRootKey((prev) =>
            prev && list.some((r) => r.key === prev) ? prev : list[0]?.key ?? 'home',
          );
        })
        .catch(() => undefined);
      fetchAdminDiscoveredMounts()
        .then((res) => {
          setInDockerEnv(res.inDocker);
          setDiscoveredMounts(res.mounts ?? []);
        })
        .catch(() => undefined);
      fetchAdminSearchAiStatus()
        .then(setSearchStatus)
        .catch(() => undefined);
      fetchAdminVoiceTurnStatus()
        .then((res) => {
          setTurnStatus(res);
          if (res.mode) setTurnMode(res.mode);
        })
        .catch(() => undefined);
      fetchAdminHiddenGames()
        .then((res) => setHiddenGameRows(res.rows))
        .catch(() => undefined);
      fetchAdminCloudSyncJobs()
        .then((jobs) => {
          const running = jobs.find((j) => j.status === 'running') ?? null;
          if (running) {
            setActiveSyncJob((prev) => (prev?.status === 'running' ? prev : running));
          }
        })
        .catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load admin data.');
    }
  }, [isAdmin, messageQuery, userQuery]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!activeSyncJob || activeSyncJob.status !== 'running') return;
    let cancelled = false;
    const jobId = activeSyncJob.id;
    const timer = window.setInterval(() => {
      void fetchAdminCloudSyncJob(jobId)
        .then((job) => {
          if (cancelled) return;
          setActiveSyncJob(job);
          if (job.status === 'done') {
            window.clearInterval(timer);
            setBusyId((prev) => (prev === 'cloud-sync-run' ? null : prev));
            const renameNote =
              job.filesRenamed > 0 ? ` · ⚡ ${job.filesRenamed} move tức thì` : '';
            if (job.kind === 'import') {
              setSyncResult({
                kind: 'import',
                data: {
                  ok: job.errors.length === 0,
                  mode: job.mode,
                  sourcePath: job.sourcePath,
                  targetUser: job.username,
                  targetRootKey: job.rootKey,
                  foldersCreated: job.foldersCreated,
                  filesImported: job.filesImported,
                  filesUpdated: job.filesUpdated,
                  filesSkipped: job.filesSkipped,
                  filesRenamed: job.filesRenamed,
                  filesCopied: job.filesCopied,
                  bytesTransferred: job.bytesTransferred,
                  errors: job.errors,
                },
              });
              setNotice(
                `Đã import vào @${job.username}: ${job.filesImported} mới, ${job.filesUpdated} cập nhật, ${job.filesSkipped} bỏ qua${renameNote}.`,
              );
            } else {
              setSyncResult({
                kind: 'export',
                data: {
                  ok: job.errors.length === 0,
                  mode: job.mode,
                  destPath: job.destPath,
                  sourceUser: job.username,
                  sourceRootKey: job.rootKey,
                  foldersCreated: job.foldersCreated,
                  filesExported: job.filesExported,
                  filesSkipped: job.filesSkipped,
                  filesRenamed: job.filesRenamed,
                  filesCopied: job.filesCopied,
                  bytesTransferred: job.bytesTransferred,
                  errors: job.errors,
                },
              });
              setNotice(
                `Đã xuất từ @${job.username} ra ${job.destPath}: ${job.filesExported} file, ${job.filesSkipped} bỏ qua${renameNote}.`,
              );
            }
            void loadAll();
          } else if (job.status === 'error') {
            window.clearInterval(timer);
            setBusyId((prev) => (prev === 'cloud-sync-run' ? null : prev));
            setError(job.error || 'Đồng bộ dữ liệu thất bại.');
          }
        })
        .catch(() => {
          // Transient poll failure; keep trying on next tick
        });
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeSyncJob?.id, activeSyncJob?.status, loadAll]);

  const openInspectRoot = async (rootId: string, opts?: { preserveNotice?: boolean }) => {
    setBusyId(`inspect-${rootId}`);
    setError(null);
    if (!opts?.preserveNotice) setNotice(null);
    try {
      const data = await fetchAdminCloudRootItems(rootId);
      setInspectedRoot(data);
      setForceDeleteConfirm('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách dữ liệu trên ổ.');
    } finally {
      setBusyId(null);
    }
  };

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
        <>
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

        <section className="admin-card" style={{ marginTop: 16 }}>
          <div className="admin-card-head">
            <h2>🎙️ Voice &amp; Screen Share TURN Server (Tùy chọn)</h2>
            <span className={`admin-pill ${turnStatus?.configured ? 'is-ok' : ''}`}>
              {turnStatus?.configured
                ? `Đã cấu hình (${turnStatus.mode ?? 'custom'})`
                : 'Đang dùng Relay tự động'}
            </span>
          </div>
          <p className="admin-muted admin-ai-desc">
            Voice chat tự động chuyển sang <strong>Server Relay</strong> tích hợp sẵn khi P2P bị chặn
            bởi NAT/firewall (4G/Wi-Fi/VPN) — không cần cấu hình thêm vẫn nói chuyện được. Cấu hình
            TURN server bên dưới chỉ cần khi bạn muốn ưu tiên độ trễ thấp hơn hoặc chia sẻ màn hình
            (video) xuyên mạng 4G/VPN. Thông tin được mã hóa AES-256-GCM trong SQLite.
          </p>

          {turnStatus?.configured && turnStatus.summary && (
            <p className="admin-muted" style={{ marginTop: 8 }}>
              Hiện tại: <code>{turnStatus.summary}</code>{' '}
              {turnStatus.source === 'env' ? '(từ biến môi trường server)' : '(lưu trong database)'}
            </p>
          )}

          {turnStatus?.source === 'env' ? (
            <p className="admin-muted" style={{ marginTop: 12 }}>
              TURN đang được nạp từ biến môi trường (<code>TURN_URLS</code> hoặc{' '}
              <code>CLOUDFLARE_TURN_TOKEN_ID</code>).
            </p>
          ) : (
            <form
              className="admin-ai-form"
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  'voice-turn-config',
                  async () => {
                    const next =
                      turnMode === 'cloudflare'
                        ? await saveAdminVoiceTurnConfig({
                            mode: 'cloudflare',
                            cfTokenId: turnCfTokenId.trim(),
                            cfApiToken: turnCfApiToken.trim(),
                          })
                        : turnMode === 'static'
                          ? await saveAdminVoiceTurnConfig({
                              mode: 'static',
                              turnUrls: turnUrls.trim(),
                              username: turnUser.trim(),
                              credential: turnCredential.trim(),
                            })
                          : await saveAdminVoiceTurnConfig({
                              mode: 'secret',
                              turnUrls: turnUrls.trim(),
                              secret: turnSecret.trim(),
                            });
                    setTurnStatus(next);
                    setTurnCfTokenId('');
                    setTurnCfApiToken('');
                    setTurnCredential('');
                    setTurnSecret('');
                  },
                  'Đã lưu cấu hình TURN server (mã hóa AES-256-GCM).',
                );
              }}
            >
              <label className="admin-ai-field">
                <span>Loại TURN Server</span>
                <select
                  value={turnMode}
                  onChange={(e) => setTurnMode(e.target.value as 'cloudflare' | 'static' | 'secret')}
                >
                  <option value="cloudflare">Cloudflare Calls TURN (Token ID + API Token)</option>
                  <option value="static">Custom TURN (Username + Credential)</option>
                  <option value="secret">Custom TURN (coturn Shared Secret)</option>
                </select>
              </label>

              {turnMode === 'cloudflare' && (
                <>
                  <label className="admin-ai-field">
                    <span>Cloudflare TURN Token ID</span>
                    <input
                      type="text"
                      value={turnCfTokenId}
                      onChange={(e) => setTurnCfTokenId(e.target.value)}
                      placeholder="Nhập TURN Token ID từ Cloudflare Calls…"
                    />
                  </label>
                  <label className="admin-ai-field">
                    <span>Cloudflare TURN API Token</span>
                    <input
                      type="password"
                      value={turnCfApiToken}
                      onChange={(e) => setTurnCfApiToken(e.target.value)}
                      placeholder="Nhập TURN API Token…"
                    />
                  </label>
                </>
              )}

              {turnMode === 'static' && (
                <>
                  <label className="admin-ai-field">
                    <span>TURN URLs (phân cách bằng dấu phẩy)</span>
                    <input
                      type="text"
                      value={turnUrls}
                      onChange={(e) => setTurnUrls(e.target.value)}
                      placeholder="turn:example.com:3478?transport=udp, turns:example.com:5349"
                    />
                  </label>
                  <label className="admin-ai-field">
                    <span>Username</span>
                    <input
                      type="text"
                      value={turnUser}
                      onChange={(e) => setTurnUser(e.target.value)}
                      placeholder="TURN username…"
                    />
                  </label>
                  <label className="admin-ai-field">
                    <span>Credential</span>
                    <input
                      type="password"
                      value={turnCredential}
                      onChange={(e) => setTurnCredential(e.target.value)}
                      placeholder="TURN password / credential…"
                    />
                  </label>
                </>
              )}

              {turnMode === 'secret' && (
                <>
                  <label className="admin-ai-field">
                    <span>TURN URLs (phân cách bằng dấu phẩy)</span>
                    <input
                      type="text"
                      value={turnUrls}
                      onChange={(e) => setTurnUrls(e.target.value)}
                      placeholder="turn:example.com:3478?transport=udp, turns:example.com:5349"
                    />
                  </label>
                  <label className="admin-ai-field">
                    <span>Shared Secret (coturn static-auth-secret)</span>
                    <input
                      type="password"
                      value={turnSecret}
                      onChange={(e) => setTurnSecret(e.target.value)}
                      placeholder="Shared secret…"
                    />
                  </label>
                </>
              )}

              <div className="admin-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busyId === 'voice-turn-config'}
                >
                  {busyId === 'voice-turn-config' ? 'Đang lưu…' : 'Lưu cấu hình TURN'}
                </button>
                {turnStatus?.configured && turnStatus.source === 'db' && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busyId === 'voice-turn-config'}
                    onClick={() => {
                      if (!window.confirm('Xóa cấu hình TURN server khỏi database?')) return;
                      void runAction(
                        'voice-turn-config',
                        async () => {
                          const next = await saveAdminVoiceTurnConfig({ clear: true });
                          setTurnStatus(next);
                        },
                        'Đã xóa cấu hình TURN server.',
                      );
                    }}
                  >
                    Xóa TURN
                  </button>
                )}
              </div>
            </form>
          )}
        </section>
        </>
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
        <>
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
        </>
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
        <>
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>Ổ cứng Cloud ({cloudRoots.length})</h2>
            <form
              className="admin-search"
              onSubmit={(e) => {
                e.preventDefault();
                if (!rootDraft.key.trim() || !rootDraft.label.trim() || !rootDraft.path.trim()) return;
                void (async () => {
                  setBusyId('cloud-root-new');
                  setError(null);
                  setNotice(null);
                  try {
                    const res = await createAdminCloudRoot({
                      key: rootDraft.key.trim(),
                      label: rootDraft.label.trim(),
                      path: rootDraft.path.trim(),
                    });
                    if (res.verification) {
                      setRootVerify({
                        label: `/${res.root.key === 'home' ? 'root' : res.root.key}`,
                        result: res.verification,
                      });
                      setRootChecksById((prev) => ({ ...prev, [res.root.id]: res.verification! }));
                    }
                    setRootDraft({ key: '', label: '', path: '' });
                    const parts = [
                      `Đã thêm ổ /${res.root.key === 'home' ? 'root' : res.root.key} và xác minh ghi/đọc thành công`,
                      res.verification?.mount.fsType ? res.verification.mount.fsType : null,
                      res.verification?.space.availableGb != null
                        ? `trống ${res.verification.space.availableGb.toFixed(2)} GB`
                        : null,
                      res.verification ? `${res.verification.latencyMs}ms` : null,
                    ].filter(Boolean);
                    setNotice(`${parts.join(' · ')}.`);
                    await loadAll();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Không thể thêm ổ cứng.');
                  } finally {
                    setBusyId(null);
                  }
                })();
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
              <button
                type="button"
                className="btn"
                disabled={busyId === 'cloud-root-verify' || !rootDraft.path.trim()}
                onClick={() =>
                  void (async () => {
                    setBusyId('cloud-root-verify');
                    setError(null);
                    setNotice(null);
                    try {
                      const result = await verifyAdminCloudRoot({ path: rootDraft.path.trim() });
                      const mountName = rootDraft.key.trim().toLowerCase() || 'preview';
                      setRootVerify({ label: `/${mountName}`, result });
                      if (result.ok) {
                        setNotice(
                          `Kiểm tra ${rootDraft.path.trim()} thành công (${result.latencyMs}ms${result.space.availableGb != null ? ` · trống ${result.space.availableGb.toFixed(2)} GB` : ''}).`,
                        );
                      } else {
                        setError(result.error || 'Kiểm tra đường dẫn thất bại.');
                      }
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Không thể kiểm tra đường dẫn.');
                    } finally {
                      setBusyId(null);
                    }
                  })()
                }
              >
                {busyId === 'cloud-root-verify' ? 'Đang kiểm tra…' : '🔍 Kiểm tra'}
              </button>
              <button type="submit" className="btn btn-primary" disabled={busyId === 'cloud-root-new'}>
                {busyId === 'cloud-root-new' ? 'Đang xác minh…' : 'Thêm ổ'}
              </button>
            </form>
          </div>
          <p className="admin-muted" style={{ margin: '0 0 10px', fontSize: '0.82rem' }}>
            Đường dẫn mount dự kiến:{' '}
            <code>/{rootDraft.key.trim().toLowerCase() || 'name'}</code> · Khi bấm{' '}
            <strong>Thêm ổ</strong> hoặc <strong>Kiểm tra</strong>, server sẽ tạo tệp thử, đọc lại
            khớp 100%, xóa tệp tạm, kiểm tra mount point / Docker overlay và dung lượng trống.
          </p>

          <div className="admin-mounts-box">
            <div className="admin-mounts-head">
              <strong>💡 Ổ cứng / phân vùng đã mount (tự phát hiện)</strong>
              <button
                type="button"
                className="btn"
                disabled={busyId === 'cloud-mounts-scan'}
                onClick={() =>
                  void (async () => {
                    setBusyId('cloud-mounts-scan');
                    try {
                      const res = await fetchAdminDiscoveredMounts();
                      setInDockerEnv(res.inDocker);
                      setDiscoveredMounts(res.mounts ?? []);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Không quét được ổ mount.');
                    } finally {
                      setBusyId(null);
                    }
                  })()
                }
              >
                {busyId === 'cloud-mounts-scan' ? 'Đang quét…' : '↻ Quét ổ mount'}
              </button>
            </div>
            {discoveredMounts.length > 0 ? (
              <div className="admin-mounts-list">
                {discoveredMounts.map((m) => (
                  <div
                    key={m.path}
                    className={`admin-mount-chip ${m.alreadyAdded ? 'is-added' : ''}`}
                  >
                    <div className="admin-mount-info">
                      <strong>
                        💾 <code>{m.path}</code>
                      </strong>
                      <span>
                        {m.fsType}
                        {m.availableGb != null && m.totalGb != null
                          ? ` · trống ${m.availableGb.toFixed(1)} / ${m.totalGb.toFixed(1)} GB`
                          : ''}
                        {m.readOnly ? ' · ⚠ Chỉ đọc (ro)' : ''}
                        {m.containsDefaultRoot ? ' · chứa /root' : ''}
                      </span>
                    </div>
                    {m.alreadyAdded ? (
                      <span className="admin-badge">
                        ✓ /{m.existingKey === 'home' ? 'root' : m.existingKey}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          setRootDraft({
                            key: m.suggestedKey,
                            label: m.suggestedLabel,
                            path: m.path,
                          })
                        }
                      >
                        Điền vào form
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="admin-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                Chưa phát hiện ổ cứng ngoài nào được mount vào container.
              </p>
            )}
            {inDockerEnv &&
              !discoveredMounts.some((m) => !m.containsDefaultRoot && !m.alreadyAdded) && (
                <details className="admin-mounts-guide">
                  <summary>Cách mount ổ cứng ngoài qua docker-compose.override.yml</summary>
                  <pre>{`services:
  orz-api:
    volumes:
      - /mnt/HDD1/orz-cloud:/disks/hdd1:rw`}</pre>
                </details>
              )}
          </div>

          {rootVerify && (
            <div
              className={`admin-storage-verify ${rootVerify.result.ok ? 'is-ok' : 'is-fail'}`}
              role="status"
            >
              <div className="admin-storage-verify-head">
                <strong>
                  {rootVerify.result.ok ? '✓ Hoạt động tốt' : '✕ Kiểm tra thất bại'} —{' '}
                  {rootVerify.label} ({rootVerify.result.latencyMs} ms)
                </strong>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRootVerify(null)}
                  aria-label="Đóng kết quả kiểm tra"
                >
                  ✕
                </button>
              </div>
              <div className="admin-storage-checks">
                {[
                  { label: 'Đường dẫn hợp lệ', ok: rootVerify.result.checks.validPath },
                  { label: 'Thư mục sẵn sàng', ok: rootVerify.result.checks.directoryReady },
                  { label: 'Ghi tệp thử', ok: rootVerify.result.checks.writeOk },
                  { label: 'Đọc lại khớp 100%', ok: rootVerify.result.checks.readBackOk },
                  { label: 'Xóa tệp tạm', ok: rootVerify.result.checks.deleteOk },
                ].map((item) => (
                  <span
                    key={item.label}
                    className={`admin-storage-check-pill ${item.ok ? 'is-ok' : 'is-fail'}`}
                  >
                    {item.ok ? '✓' : '✕'} {item.label}
                  </span>
                ))}
              </div>
              <div className="admin-storage-meta">
                <span>
                  Thực tế: <code>{rootVerify.result.resolvedPath ?? rootVerify.result.requestedPath}</code>
                </span>
                {rootVerify.result.mount.mountPoint && (
                  <span>
                    Mount: <code>{rootVerify.result.mount.mountPoint}</code> (
                    {rootVerify.result.mount.fsType ?? 'unknown'}
                    {rootVerify.result.mount.device ? ` · ${rootVerify.result.mount.device}` : ''})
                  </span>
                )}
                {rootVerify.result.space.availableGb != null && (
                  <span>
                    Còn trống: <strong>{rootVerify.result.space.availableGb.toFixed(2)} GB</strong>
                    {rootVerify.result.space.totalGb != null
                      ? ` / ${rootVerify.result.space.totalGb.toFixed(2)} GB`
                      : ''}
                  </span>
                )}
              </div>
              {rootVerify.result.error && (
                <p className="admin-storage-err">{rootVerify.result.error}</p>
              )}
              {rootVerify.result.warnings.length > 0 && (
                <ul className="admin-storage-warnings">
                  {rootVerify.result.warnings.map((w, idx) => (
                    <li key={idx}>⚠ {w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Mount / Key</th>
                  <th>Nhãn</th>
                  <th>Đường dẫn</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {cloudRoots.map((root) => {
                  const mountPath = root.key === 'home' ? '/root' : `/${root.key}`;
                  const check = rootChecksById[root.id];
                  const stats = root.stats;
                  const totalFolders = stats ? stats.activeFolders + stats.trashedFolders : 0;
                  const totalFiles = stats ? stats.activeFiles + stats.trashedFiles : 0;
                  const totalTrashed = stats ? stats.trashedFolders + stats.trashedFiles : 0;
                  const hasItems = totalFolders + totalFiles > 0;
                  const isInspecting = inspectedRoot?.root.id === root.id;
                  const isEditing = editingRoot?.id === root.id;
                  return (
                    <tr key={root.id}>
                      <td>
                        <strong>{mountPath}</strong>
                        <div className="admin-muted" style={{ fontSize: '0.75rem' }}>
                          {root.key}
                        </div>
                      </td>
                      <td>{root.label}</td>
                      <td>
                        <span className="admin-muted">{root.path}</span>
                        {stats && (
                          <div className="admin-storage-stats-line">
                            {!hasItems ? (
                              <span className="admin-storage-stat-empty">
                                Trống (0 thư mục · 0 tệp)
                              </span>
                            ) : (
                              <>
                                <span>
                                  {stats.activeFolders} thư mục · {stats.activeFiles} tệp
                                </span>
                                {totalTrashed > 0 && (
                                  <span className="is-trash">
                                    {' '}
                                    · 🗑 {stats.trashedFolders} thư mục, {stats.trashedFiles} tệp
                                    trong Thùng rác
                                  </span>
                                )}
                                {stats.totalBytes > 0 && (
                                  <span> · {formatBytes(stats.totalBytes)}</span>
                                )}
                              </>
                            )}
                          </div>
                        )}
                        {check && (
                          <div className="admin-storage-row-check">
                            <span className={check.ok ? 'is-ok' : 'is-fail'}>
                              {check.ok ? `✓ I/O OK (${check.latencyMs}ms)` : '✕ Lỗi I/O'}
                            </span>
                            {check.space.availableGb != null && (
                              <span> · trống {check.space.availableGb.toFixed(2)} GB</span>
                            )}
                            {check.mount.isContainerEphemeral && (
                              <span className="is-warn"> · ⚠ Chưa mount host</span>
                            )}
                          </div>
                        )}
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
                              void (async () => {
                                setBusyId(root.id);
                                setError(null);
                                setNotice(null);
                                try {
                                  const result = await verifyAdminCloudRoot({ rootId: root.id });
                                  setRootChecksById((prev) => ({ ...prev, [root.id]: result }));
                                  setRootVerify({ label: mountPath, result });
                                  if (result.ok) {
                                    setNotice(
                                      `Ổ ${mountPath} hoạt động tốt (${result.latencyMs}ms${result.space.availableGb != null ? ` · trống ${result.space.availableGb.toFixed(2)} GB` : ''}).`,
                                    );
                                  } else {
                                    setError(result.error || `Ổ ${mountPath} kiểm tra thất bại.`);
                                  }
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : `Không thể kiểm tra ổ ${mountPath}.`);
                                } finally {
                                  setBusyId(null);
                                }
                              })()
                            }
                          >
                            🔍 Kiểm tra
                          </button>
                          <button
                            type="button"
                            className={`btn${isInspecting ? ' btn-primary' : ''}`}
                            disabled={busyId === `inspect-${root.id}`}
                            onClick={() => {
                              if (isInspecting) {
                                setInspectedRoot(null);
                                setForceDeleteConfirm('');
                              } else {
                                void openInspectRoot(root.id);
                              }
                            }}
                          >
                            {busyId === `inspect-${root.id}` ? 'Đang tải…' : '📂 Xem dữ liệu'}
                          </button>
                          <button
                            type="button"
                            className={`btn${isEditing ? ' btn-primary' : ''}`}
                            disabled={busyId === root.id || busyId === `edit-${root.id}`}
                            onClick={() => {
                              if (isEditing) {
                                setEditingRoot(null);
                              } else {
                                setEditingRoot({
                                  id: root.id,
                                  key: root.key,
                                  label: root.label,
                                  path: root.path,
                                });
                              }
                            }}
                          >
                            ✏️ Sửa
                          </button>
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
                            disabled={busyId === root.id || root.key === 'home'}
                            title={
                              root.key === 'home'
                                ? 'Không thể xóa ổ gốc mặc định (/root)'
                                : hasItems
                                  ? 'Xem dữ liệu đang vướng hoặc Dọn sạch & Xóa ổ'
                                  : `Xóa ổ ${mountPath}`
                            }
                            onClick={() => {
                              if (hasItems) {
                                setNotice(
                                  `Ổ ${mountPath} vẫn còn dữ liệu — xem chi tiết bên dưới để dọn thùng rác hoặc xác nhận "Dọn sạch & Xóa ổ".`,
                                );
                                void openInspectRoot(root.id, { preserveNotice: true });
                                return;
                              }
                              if (window.confirm(`Xóa ổ "${mountPath}"?`)) {
                                void runAction(
                                  root.id,
                                  async () => {
                                    await deleteAdminCloudRoot(root.id);
                                    if (inspectedRoot?.root.id === root.id) {
                                      setInspectedRoot(null);
                                      setForceDeleteConfirm('');
                                    }
                                    if (editingRoot?.id === root.id) {
                                      setEditingRoot(null);
                                    }
                                  },
                                  `Đã xóa ổ ${mountPath}.`,
                                );
                              }
                            }}
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {cloudRoots.length === 0 && (
                  <tr>
                    <td colSpan={5}>Chưa có ổ cứng nào.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {editingRoot && (
            <div className="admin-storage-edit-box">
              <div className="admin-mounts-head">
                <strong>
                  ✏️ Sửa ổ{' '}
                  <code>{editingRoot.key === 'home' ? '/root' : `/${editingRoot.key}`}</code> (
                  {editingRoot.key})
                </strong>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditingRoot(null)}
                  style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                >
                  ✕ Đóng
                </button>
              </div>
              <form
                className="admin-storage-edit-grid"
                onSubmit={(e) => {
                  e.preventDefault();
                  const nextLabel = editingRoot.label.trim();
                  const nextPath = editingRoot.path.trim();
                  if (!nextLabel || !nextPath) return;
                  const mountLabel =
                    editingRoot.key === 'home' ? '/root' : `/${editingRoot.key}`;
                  void (async () => {
                    setBusyId(`edit-${editingRoot.id}`);
                    setError(null);
                    setNotice(null);
                    try {
                      const res = await updateAdminCloudRoot(editingRoot.id, {
                        label: nextLabel,
                        path: nextPath,
                      });
                      if (res.verification) {
                        setRootVerify({ label: mountLabel, result: res.verification });
                        setRootChecksById((prev) => ({
                          ...prev,
                          [res.root.id]: res.verification!,
                        }));
                      }
                      setEditingRoot(null);
                      setNotice(
                        `Đã cập nhật ổ ${mountLabel} → ${res.root.path}${res.verification ? ` (${res.verification.latencyMs}ms)` : ''}.`,
                      );
                      await loadAll();
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : `Không thể cập nhật ổ ${mountLabel}.`,
                      );
                    } finally {
                      setBusyId(null);
                    }
                  })();
                }}
              >
                <label className="admin-storage-edit-field">
                  <span>Nhãn hiển thị</span>
                  <input
                    type="text"
                    value={editingRoot.label}
                    onChange={(e) =>
                      setEditingRoot((prev) => (prev ? { ...prev, label: e.target.value } : null))
                    }
                    placeholder="Nhãn hiển thị"
                    required
                  />
                </label>
                <label className="admin-storage-edit-field">
                  <span>Đường dẫn tuyệt đối</span>
                  <input
                    type="text"
                    value={editingRoot.path}
                    onChange={(e) =>
                      setEditingRoot((prev) => (prev ? { ...prev, path: e.target.value } : null))
                    }
                    placeholder="vd /disks/hdd"
                    required
                  />
                </label>
                <div className="admin-storage-edit-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={
                      busyId === `edit-verify-${editingRoot.id}` || !editingRoot.path.trim()
                    }
                    onClick={() =>
                      void (async () => {
                        const mountLabel =
                          editingRoot.key === 'home' ? '/root' : `/${editingRoot.key}`;
                        setBusyId(`edit-verify-${editingRoot.id}`);
                        setError(null);
                        setNotice(null);
                        try {
                          const result = await verifyAdminCloudRoot({
                            path: editingRoot.path.trim(),
                          });
                          setRootVerify({ label: `${mountLabel} (dự kiến)`, result });
                          if (result.ok) {
                            setNotice(
                              `Đường dẫn ${result.resolvedPath || editingRoot.path} hoạt động tốt (${result.latencyMs}ms).`,
                            );
                          } else {
                            setError(result.error || 'Kiểm tra đường dẫn thất bại.');
                          }
                        } catch (err) {
                          setError(
                            err instanceof Error ? err.message : 'Không thể kiểm tra đường dẫn.',
                          );
                        } finally {
                          setBusyId(null);
                        }
                      })()
                    }
                  >
                    {busyId === `edit-verify-${editingRoot.id}`
                      ? 'Đang kiểm tra…'
                      : '🔍 Kiểm tra đường dẫn'}
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busyId === `edit-${editingRoot.id}`}
                  >
                    {busyId === `edit-${editingRoot.id}` ? 'Đang lưu…' : '💾 Lưu thay đổi'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setEditingRoot(null)}
                  >
                    Hủy
                  </button>
                </div>
              </form>
              {discoveredMounts.length > 0 && (
                <div className="admin-sync-picks">
                  <span className="admin-muted">Chọn nhanh mount:</span>
                  {discoveredMounts.map((m) => (
                    <button
                      key={m.path}
                      type="button"
                      className="btn"
                      style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                      onClick={() =>
                        setEditingRoot((prev) => (prev ? { ...prev, path: m.path } : null))
                      }
                    >
                      {m.path}
                      {m.availableGb != null ? ` (${m.availableGb.toFixed(1)} GB)` : ''}
                    </button>
                  ))}
                </div>
              )}
              <p className="admin-muted" style={{ margin: 0, fontSize: '0.76rem' }}>
                Lưu ý: Đổi đường dẫn chỉ cập nhật thư mục lưu trữ mới (không tự di chuyển tệp đã
                lưu ở đường dẫn cũ).
              </p>
            </div>
          )}

          {inspectedRoot && (() => {
            const { root: iRoot, summary, byUser, folders, files, truncated } = inspectedRoot;
            const iMount = iRoot.key === 'home' ? '/root' : `/${iRoot.key}`;
            const iTotalTrashed = summary.trashedFolders + summary.trashedFiles;
            const iTotalItems =
              summary.activeFolders + summary.activeFiles + summary.trashedFolders + summary.trashedFiles;
            const combinedRows = [
              ...folders.map((f) => ({
                rowKey: `fld-${f.id}`,
                type: 'folder' as const,
                path: f.path,
                username: f.username,
                trashed: f.trashed,
                sizeBytes: null as number | null,
              })),
              ...files.map((f) => ({
                rowKey: `file-${f.id}`,
                type: 'file' as const,
                path: f.path,
                username: f.username,
                trashed: f.trashed,
                sizeBytes: f.sizeBytes,
              })),
            ].sort((a, b) => {
              if (a.trashed !== b.trashed) return a.trashed ? 1 : -1;
              return a.path.localeCompare(b.path, 'vi', { sensitivity: 'base' });
            });

            return (
              <div className="admin-storage-inspect-box">
                <div className="admin-mounts-head" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <strong>
                      📂 Dữ liệu trên ổ <code>{iMount}</code>
                    </strong>{' '}
                    <span className="admin-muted" style={{ fontSize: '0.78rem' }}>
                      ({iRoot.path})
                    </span>
                  </div>
                  <div className="admin-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={busyId === `inspect-${iRoot.id}`}
                      onClick={() => void openInspectRoot(iRoot.id)}
                      style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                    >
                      ↻ Tải lại
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setInspectedRoot(null);
                        setForceDeleteConfirm('');
                      }}
                      style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                    >
                      ✕ Đóng
                    </button>
                  </div>
                </div>

                <div className="admin-storage-meta">
                  <span>
                    Đang dùng: <strong>{summary.activeFolders}</strong> thư mục ·{' '}
                    <strong>{summary.activeFiles}</strong> tệp
                  </span>
                  <span>
                    Thùng rác: <strong>{summary.trashedFolders}</strong> thư mục ·{' '}
                    <strong>{summary.trashedFiles}</strong> tệp
                  </span>
                  <span>
                    Dung lượng DB/file: <strong>{formatBytes(summary.totalBytes)}</strong>
                  </span>
                  <span>
                    Số user: <strong>{summary.userCount}</strong>
                  </span>
                </div>

                {byUser.length > 0 && (
                  <div className="admin-storage-user-chips">
                    {byUser.map((u) => (
                      <span key={u.userId} className="admin-storage-user-chip">
                        <strong>@{u.username}</strong>: {u.activeFolders + u.trashedFolders} thư
                        mục · {u.activeFiles + u.trashedFiles} tệp
                        {u.trashedFolders + u.trashedFiles > 0
                          ? ` (🗑 ${u.trashedFolders + u.trashedFiles})`
                          : ''}
                        {u.totalBytes > 0 ? ` · ${formatBytes(u.totalBytes)}` : ''}
                      </span>
                    ))}
                  </div>
                )}

                <div className="admin-storage-inspect-list">
                  {combinedRows.length === 0 ? (
                    <p className="admin-muted" style={{ margin: '10px 12px', fontSize: '0.82rem' }}>
                      Ổ này đang trống trong database (không có thư mục hoặc tệp nào).
                    </p>
                  ) : (
                    <table className="admin-table" style={{ fontSize: '0.8rem' }}>
                      <thead>
                        <tr>
                          <th>Loại</th>
                          <th>Đường dẫn</th>
                          <th>Chủ sở hữu</th>
                          <th>Trạng thái</th>
                          <th>Dung lượng</th>
                        </tr>
                      </thead>
                      <tbody>
                        {combinedRows.map((row) => (
                          <tr key={row.rowKey}>
                            <td>{row.type === 'folder' ? '📁 Thư mục' : '📄 Tệp'}</td>
                            <td>
                              <code style={{ wordBreak: 'break-all' }}>{row.path}</code>
                            </td>
                            <td>@{row.username}</td>
                            <td>
                              {row.trashed ? (
                                <span className="admin-badge admin-badge-trash">
                                  🗑 Thùng rác
                                </span>
                              ) : (
                                <span className="admin-badge">Đang dùng</span>
                              )}
                            </td>
                            <td>{row.sizeBytes != null ? formatBytes(row.sizeBytes) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {truncated && (
                  <p className="admin-muted" style={{ margin: 0, fontSize: '0.76rem' }}>
                    Đang hiển thị tối đa 200 thư mục và 200 tệp đầu tiên.
                  </p>
                )}

                <div className="admin-storage-inspect-footer">
                  {iTotalTrashed > 0 && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busyId === `purge-${iRoot.id}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Xóa vĩnh viễn toàn bộ ${summary.trashedFolders} thư mục và ${summary.trashedFiles} tệp trong Thùng rác của ổ ${iMount}?`,
                          )
                        ) {
                          void (async () => {
                            setBusyId(`purge-${iRoot.id}`);
                            setError(null);
                            setNotice(null);
                            try {
                              const res = await purgeAdminCloudRootTrash(iRoot.id);
                              setNotice(
                                `Đã dọn sạch Thùng rác trên ổ ${iMount} (${res.purgedFolders} thư mục · ${res.purgedFiles} tệp).`,
                              );
                              await Promise.all([
                                loadAll(),
                                openInspectRoot(iRoot.id, { preserveNotice: true }),
                              ]);
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'Không thể dọn sạch Thùng rác.',
                              );
                            } finally {
                              setBusyId(null);
                            }
                          })();
                        }
                      }}
                    >
                      {busyId === `purge-${iRoot.id}`
                        ? 'Đang dọn…'
                        : `🗑 Dọn sạch Thùng rác trên ổ này (${iTotalTrashed})`}
                    </button>
                  )}

                  {iRoot.key !== 'home' && iTotalItems === 0 && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busyId === iRoot.id}
                      onClick={() => {
                        if (window.confirm(`Xóa ổ "${iMount}"?`)) {
                          void runAction(
                            iRoot.id,
                            async () => {
                              await deleteAdminCloudRoot(iRoot.id);
                              setInspectedRoot(null);
                              setForceDeleteConfirm('');
                              if (editingRoot?.id === iRoot.id) setEditingRoot(null);
                            },
                            `Đã xóa ổ ${iMount}.`,
                          );
                        }
                      }}
                    >
                      Xóa ổ &quot;{iRoot.key}&quot;
                    </button>
                  )}
                </div>

                {iRoot.key !== 'home' && iTotalItems > 0 && (
                  <div className="admin-storage-danger-box">
                    <p style={{ margin: 0, fontSize: '0.82rem' }}>
                      <strong>⚠️ Dọn sạch &amp; Xóa ổ {iMount}:</strong> Sẽ xóa vĩnh viễn{' '}
                      <strong>{summary.activeFolders + summary.trashedFolders}</strong> thư mục,{' '}
                      <strong>{summary.activeFiles + summary.trashedFiles}</strong> tệp, link chia
                      sẻ và các file nhị phân/cache LaTeX do ORZ Cloud quản lý trên ổ này, rồi gỡ ổ
                      khỏi danh sách. Các thư mục/tệp bên ngoài ORZ Cloud trên ổ cứng{' '}
                      <strong>không bị động tới</strong>.
                    </p>
                    <div className="admin-storage-danger-row">
                      <input
                        type="text"
                        value={forceDeleteConfirm}
                        onChange={(e) => setForceDeleteConfirm(e.target.value)}
                        placeholder={`Nhập "${iRoot.key}" để xác nhận`}
                        aria-label={`Nhập ${iRoot.key} để xác nhận xóa ổ`}
                      />
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={
                          busyId === `force-del-${iRoot.id}` ||
                          forceDeleteConfirm.trim().toLowerCase() !== iRoot.key.toLowerCase()
                        }
                        onClick={() => {
                          void (async () => {
                            setBusyId(`force-del-${iRoot.id}`);
                            setError(null);
                            setNotice(null);
                            try {
                              const res = await deleteAdminCloudRoot(iRoot.id, {
                                force: true,
                                confirmKey: forceDeleteConfirm.trim(),
                              });
                              setInspectedRoot(null);
                              setForceDeleteConfirm('');
                              if (editingRoot?.id === iRoot.id) setEditingRoot(null);
                              setNotice(
                                `Đã dọn sạch (${res.purgedFolders ?? 0} thư mục · ${res.purgedFiles ?? 0} tệp) và xóa ổ ${iMount}.`,
                              );
                              await loadAll();
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : 'Không thể xóa ổ cứng.',
                              );
                            } finally {
                              setBusyId(null);
                            }
                          })();
                        }}
                      >
                        {busyId === `force-del-${iRoot.id}`
                          ? 'Đang xóa…'
                          : '⚠️ Dọn sạch & Xóa ổ'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </section>

        <section className="admin-card" style={{ marginTop: 16 }}>
          <div className="admin-card-head">
            <h2>⇄ Đồng bộ / Di chuyển dữ liệu (Ổ cứng ↔ Cloud User)</h2>
            <div className="admin-sync-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={syncDirection === 'import'}
                className={`btn ${syncDirection === 'import' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setSyncDirection('import');
                  setSyncResult(null);
                }}
              >
                📥 Ổ cứng → Cloud User
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={syncDirection === 'export'}
                className={`btn ${syncDirection === 'export' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setSyncDirection('export');
                  setSyncResult(null);
                }}
              >
                📤 Cloud User → Ổ cứng
              </button>
            </div>
          </div>
          <p className="admin-muted admin-ai-desc">
            {syncDirection === 'import'
              ? 'Quét tệp hoặc cả cây thư mục từ ổ cứng (có thể cùng ổ mount như /disks/hdd/Images → /hdd, tự bỏ qua thư mục dữ liệu nội bộ của user) rồi nạp vào Cloud của user. Khi chọn Move cùng ổ/mount sẽ dùng rename tức thì (zero-copy).'
              : 'Xuất hoặc di chuyển toàn bộ/một thư mục trong Cloud của user ra ổ cứng theo đúng tên file và cấu trúc thư mục thật. Khi chọn Move cùng ổ/mount (vd /hdd → /disks/hdd/Export) sẽ dùng rename tức thì (zero-copy).'}
          </p>

          <form
            className="admin-sync-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const userId = syncUserId || users[0]?.id || '';
              if (!userId) {
                setError('Hãy chọn tài khoản user.');
                return;
              }
              if (!syncHostPath.trim()) {
                setError('Hãy nhập đường dẫn trên ổ cứng (trong container).');
                return;
              }
              const targetUser = users.find((u) => u.id === userId);
              if (syncMode === 'move') {
                const msg =
                  syncDirection === 'import'
                    ? `DI CHUYỂN (xóa file gốc sau khi nạp xong) từ "${syncHostPath.trim()}" vào Cloud của @${targetUser?.username ?? userId}?`
                    : `DI CHUYỂN (xóa khỏi Cloud sau khi xuất xong) từ Cloud của @${targetUser?.username ?? userId} ra "${syncHostPath.trim()}"?`;
                if (!window.confirm(msg)) return;
              }
              void (async () => {
                setBusyId('cloud-sync-run');
                setError(null);
                setNotice(null);
                setSyncResult(null);
                try {
                  if (syncDirection === 'import') {
                    const job = await startAdminCloudImportJob({
                      sourcePath: syncHostPath.trim(),
                      targetUserId: userId,
                      targetRootKey: syncRootKey,
                      targetFolderPath: syncFolderPath.trim() || undefined,
                      mode: syncMode,
                      conflict: syncConflict,
                      ignoreQuota: syncIgnoreQuota,
                    });
                    setActiveSyncJob(job);
                    setNotice('Đã bắt đầu tác vụ đồng bộ nền — theo dõi tiến độ ngay bên dưới.');
                  } else {
                    const job = await startAdminCloudExportJob({
                      sourceUserId: userId,
                      sourceRootKey: syncRootKey,
                      sourceFolderPath: syncFolderPath.trim() || undefined,
                      destPath: syncHostPath.trim(),
                      mode: syncMode,
                      conflict: syncConflict,
                    });
                    setActiveSyncJob(job);
                    setNotice('Đã bắt đầu tác vụ xuất dữ liệu nền — theo dõi tiến độ ngay bên dưới.');
                  }
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Đồng bộ dữ liệu thất bại.');
                  setBusyId(null);
                }
              })();
            }}
          >
            <label className="admin-ai-field">
              <span>{syncDirection === 'import' ? 'User nhận' : 'User nguồn'}</span>
              <select
                value={syncUserId || users[0]?.id || ''}
                onChange={(e) => setSyncUserId(e.target.value)}
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    @{u.username}
                    {u.displayName ? ` (${u.displayName})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="admin-ai-field">
              <span>Ổ Cloud ({syncDirection === 'import' ? 'đích' : 'nguồn'})</span>
              <select value={syncRootKey} onChange={(e) => setSyncRootKey(e.target.value)}>
                {cloudRoots.map((r) => (
                  <option key={r.id} value={r.key}>
                    /{r.key === 'home' ? 'root' : r.key} — {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="admin-ai-field">
              <span>
                Thư mục trong Cloud {syncDirection === 'import' ? '(tự tạo nếu chưa có)' : '(để trống = toàn bộ ổ)'}
              </span>
              <input
                type="text"
                value={syncFolderPath}
                onChange={(e) => setSyncFolderPath(e.target.value)}
                placeholder="/DoAn (tùy chọn)"
              />
            </label>

            <label className="admin-ai-field">
              <span>
                {syncDirection === 'import'
                  ? 'Đường dẫn nguồn trên ổ cứng'
                  : 'Đường dẫn đích trên ổ cứng'}
              </span>
              <input
                type="text"
                value={syncHostPath}
                onChange={(e) => setSyncHostPath(e.target.value)}
                placeholder="/disks/hdd1/incoming"
              />
            </label>

            <label className="admin-ai-field">
              <span>Thao tác</span>
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value === 'move' ? 'move' : 'copy')}
              >
                <option value="copy">Copy (giữ bản gốc)</option>
                <option value="move">
                  Move (di chuyển tức thì nếu cùng ổ/mount, ngược lại copy rồi xóa gốc)
                </option>
              </select>
            </label>

            <label className="admin-ai-field">
              <span>Nếu trùng tên</span>
              <select
                value={syncConflict}
                onChange={(e) => setSyncConflict(e.target.value === 'overwrite' ? 'overwrite' : 'skip')}
              >
                <option value="skip">Bỏ qua file trùng</option>
                <option value="overwrite">Ghi đè file trùng</option>
              </select>
            </label>

            <div className="admin-sync-actions">
              {syncDirection === 'import' && (
                <label className="admin-sync-check">
                  <input
                    type="checkbox"
                    checked={syncIgnoreQuota}
                    onChange={(e) => setSyncIgnoreQuota(e.target.checked)}
                  />
                  Bỏ qua giới hạn quota của user
                </label>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  busyId === 'cloud-sync-run' ||
                  activeSyncJob?.status === 'running' ||
                  !syncHostPath.trim()
                }
              >
                {activeSyncJob?.status === 'running' || busyId === 'cloud-sync-run'
                  ? 'Đang xử lý…'
                  : syncDirection === 'import'
                    ? syncMode === 'move'
                      ? '📥 Move vào Cloud'
                      : '📥 Copy vào Cloud'
                    : syncMode === 'move'
                      ? '📤 Move ra ổ cứng'
                      : '📤 Copy ra ổ cứng'}
              </button>
            </div>
          </form>

          {syncMode === 'move' &&
            syncHostPath.trim() &&
            (() => {
              const hostPath = syncHostPath.trim();
              const selectedRoot = cloudRoots.find((r) => r.key === syncRootKey);
              if (!selectedRoot) return null;
              if (isSameOrSubPath(hostPath, selectedRoot.path)) {
                return (
                  <div className="admin-sync-hint is-fast">
                    ⚡ Cùng mount (<code>{selectedRoot.path}</code>) — Move sẽ dùng{' '}
                    <strong>rename tức thì</strong> (zero-copy).
                  </div>
                );
              }
              const matchingRoot = cloudRoots.find((r) => isSameOrSubPath(hostPath, r.path));
              return (
                <div className="admin-sync-hint is-slow">
                  <span>
                    ⚠ Khác mount (<code>{hostPath}</code> ↔ <code>{selectedRoot.path}</code>) —
                    Linux phải Copy rồi xóa gốc (chậm hơn).
                  </span>
                  {matchingRoot && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSyncRootKey(matchingRoot.key)}
                    >
                      Chuyển sang ổ /{matchingRoot.key === 'home' ? 'root' : matchingRoot.key} để
                      Move tức thì ⚡
                    </button>
                  )}
                </div>
              );
            })()}

          {activeSyncJob?.status === 'running' && (
            <div className="admin-sync-progress" role="status" aria-live="polite">
              <div className="admin-sync-progress-head">
                <strong>
                  {activeSyncJob.phase === 'scanning'
                    ? activeSyncJob.totalFiles > 0
                      ? `Đang quét thư mục… (${activeSyncJob.totalFiles} tệp)`
                      : 'Đang quét thư mục…'
                    : activeSyncJob.phase === 'pruning'
                      ? 'Đang dọn thư mục rỗng…'
                      : `Đang xử lý tệp (${activeSyncJob.processedFiles} / ${activeSyncJob.totalFiles})`}
                </strong>
                <span className="admin-muted">
                  {activeSyncJob.mode.toUpperCase()} · @{activeSyncJob.username}
                </span>
              </div>
              <div className="admin-sync-progress-bar">
                <div
                  className="admin-sync-progress-fill"
                  style={{
                    width:
                      activeSyncJob.totalFiles > 0
                        ? `${Math.min(100, Math.round((activeSyncJob.processedFiles / activeSyncJob.totalFiles) * 100))}%`
                        : '12%',
                  }}
                />
              </div>
              {activeSyncJob.currentFile && (
                <div className="admin-sync-progress-file" title={activeSyncJob.currentFile}>
                  {activeSyncJob.currentFile}
                </div>
              )}
              <div className="admin-storage-meta">
                <span>
                  ⚡ Move tức thì: <strong>{activeSyncJob.filesRenamed}</strong>
                </span>
                <span>
                  Copy: <strong>{activeSyncJob.filesCopied}</strong>
                </span>
                <span>
                  Bỏ qua: <strong>{activeSyncJob.filesSkipped}</strong>
                </span>
                <span>
                  Dung lượng: <strong>{formatBytes(activeSyncJob.bytesTransferred)}</strong>
                </span>
              </div>
            </div>
          )}

          {discoveredMounts.length > 0 && (
            <div className="admin-sync-picks">
              <span className="admin-muted">Chọn nhanh mount:</span>
              {discoveredMounts.map((m) => (
                <button
                  key={m.path}
                  type="button"
                  className="btn"
                  onClick={() => setSyncHostPath(m.path)}
                >
                  {m.path}
                </button>
              ))}
            </div>
          )}

          {syncResult && (
            <div
              className={`admin-storage-verify ${syncResult.data.ok ? 'is-ok' : 'is-fail'}`}
              style={{ marginTop: 12 }}
              role="status"
            >
              <strong>
                {syncResult.data.ok ? '✓ Hoàn tất đồng bộ' : '⚠ Hoàn tất với lỗi'} (
                {syncResult.data.mode.toUpperCase()})
              </strong>
              <div className="admin-storage-meta">
                <span>Thư mục tạo mới: <strong>{syncResult.data.foldersCreated}</strong></span>
                {syncResult.kind === 'import' ? (
                  <>
                    <span>Đã thêm: <strong>{syncResult.data.filesImported}</strong></span>
                    <span>Cập nhật: <strong>{syncResult.data.filesUpdated}</strong></span>
                  </>
                ) : (
                  <span>Đã xuất: <strong>{syncResult.data.filesExported}</strong></span>
                )}
                <span>Bỏ qua: <strong>{syncResult.data.filesSkipped}</strong></span>
                {(syncResult.data.filesRenamed ?? 0) > 0 && (
                  <span>
                    ⚡ Move tức thì (rename): <strong>{syncResult.data.filesRenamed}</strong>
                  </span>
                )}
                {syncResult.data.mode === 'move' && (syncResult.data.filesCopied ?? 0) > 0 && (
                  <span>
                    Copy + xóa gốc: <strong>{syncResult.data.filesCopied}</strong>
                  </span>
                )}
                <span>
                  Dung lượng:{' '}
                  <strong>
                    {syncResult.data.bytesTransferred >= 1024 * 1024
                      ? `${(syncResult.data.bytesTransferred / (1024 * 1024)).toFixed(2)} MB`
                      : `${(syncResult.data.bytesTransferred / 1024).toFixed(1)} KB`}
                  </strong>
                </span>
              </div>
              {syncResult.data.errors.length > 0 && (
                <ul className="admin-storage-warnings">
                  {syncResult.data.errors.map((errMsg, idx) => (
                    <li key={idx}>✕ {errMsg}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
        </>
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
