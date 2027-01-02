import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminServerHealth, type AdminServerHealth } from '@/lib/admin';
import './AdminServerStatus.css';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) {
    const gb = bytes / 1024 ** 3;
    return `${gb >= 100 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
  }
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatDiskBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1e9) {
    const gb = bytes / 1e9;
    return `${gb >= 100 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
  }
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatUptime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

function levelClass(percent: number | null, warnAt: number, critAt: number): string {
  if (percent == null) return 'is-idle';
  if (percent >= critAt) return 'is-critical';
  if (percent >= warnAt) return 'is-warn';
  return 'is-ok';
}

function tempLevelClass(tempC: number | null): string {
  if (tempC == null) return 'is-idle';
  if (tempC >= 85) return 'is-critical';
  if (tempC >= 70) return 'is-warn';
  return 'is-ok';
}

function overallLabel(overall: AdminServerHealth['overall']): string {
  if (overall === 'critical') return 'Nghiêm trọng';
  if (overall === 'warn') return 'Cảnh báo';
  return 'Ổn định';
}

export function AdminServerStatus() {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState(true);
  const [health, setHealth] = useState<AdminServerHealth | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const refresh = useCallback(async (showSpinner = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (showSpinner) setLoading(true);
    try {
      const next = await fetchAdminServerHealth();
      setHealth(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đọc trạng thái server.');
    } finally {
      inFlightRef.current = false;
      if (showSpinner) setLoading(false);
    }
  }, []);

  // Initial fetch + light background polling while popover is closed
  useEffect(() => {
    void refresh(false);
    const id = window.setInterval(() => {
      if (!open && document.visibilityState === 'visible') {
        void refresh(false);
      }
    }, 30_000);
    return () => window.clearInterval(id);
  }, [open, refresh]);

  // Fast live polling while popover is open
  useEffect(() => {
    if (!open) return;
    void refresh(!health);
    if (!live) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh(false);
      }
    }, 3_000);
    return () => window.clearInterval(id);
  }, [open, live, refresh]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const statusTone = health ? `is-${health.overall}` : error ? 'is-critical' : 'is-idle';
  const cpuText = health?.cpu.usagePercent != null ? `${Math.round(health.cpu.usagePercent)}%` : '—';
  const tempText = health?.temperatures.cpuTempC != null ? `${Math.round(health.temperatures.cpuTempC)}°C` : null;
  const ramText = health ? `${Math.round(health.memory.usedPercent)}%` : '—';
  const summaryTooltip = health
    ? `Server (${overallLabel(health.overall)}) · CPU ${cpuText}${tempText ? ` · ${tempText}` : ''} · RAM ${ramText} · ${health.disks.length} ổ cứng`
    : 'Kiểm tra tình trạng Server (CPU, nhiệt độ, RAM, ổ cứng)';

  return (
    <div className="server-status-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`btn btn-ghost header-settings-btn server-status-btn ${open ? 'header-settings-active' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Server status"
        title={summaryTooltip}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className={`server-status-dot ${statusTone}`} aria-hidden="true" />
        <span className="server-status-label">Server</span>
        {health && (
          <span className="server-status-summary">
            <span>{cpuText}</span>
            {tempText && (
              <>
                <span className="server-status-sep">·</span>
                <span>{tempText}</span>
              </>
            )}
            <span className="server-status-sep">·</span>
            <span>RAM {ramText}</span>
          </span>
        )}
      </button>

      {open && (
        <div className="server-status-popover" role="dialog" aria-label="Tình trạng Server">
          <div className="server-status-head">
            <div className="server-status-head-left">
              <strong>🖥 Tình trạng Server</strong>
              {health && (
                <span className={`server-status-pill is-${health.overall}`}>
                  {overallLabel(health.overall)}
                </span>
              )}
            </div>
            <div className="server-status-head-actions">
              <button
                type="button"
                className={`server-status-mini-btn ${live ? 'is-active' : ''}`}
                aria-pressed={live}
                title="Tự động cập nhật mỗi 3 giây"
                onClick={() => setLive((v) => !v)}
              >
                {live ? '● Live 3s' : '○ Tạm dừng'}
              </button>
              <button
                type="button"
                className="server-status-mini-btn"
                title="Làm mới ngay"
                disabled={loading}
                onClick={() => void refresh(true)}
              >
                ↻
              </button>
              <button
                type="button"
                className="server-status-mini-btn"
                aria-label="Đóng"
                onClick={() => setOpen(false)}
              >
                ✕
              </button>
            </div>
          </div>

          {health && (
            <div className="server-status-sysline">
              <span className="server-status-syschip">{health.system.hostname}</span>
              <span className="server-status-syschip">
                {health.system.inDocker ? 'Docker' : 'Host'}
              </span>
              <span className="server-status-syschip">{health.system.platform}</span>
              <span className="server-status-syschip">{health.system.nodeVersion}</span>
            </div>
          )}

          {error && <div className="server-status-error">⚠ {error}</div>}

          {!health && !error && (
            <div className="server-status-loading">Đang đọc thông số hệ thống…</div>
          )}

          {health && (
            <>
              <div className="server-status-cards">
                <div className="server-status-card">
                  <div className="server-status-card-top">
                    <span className="server-status-card-title">CPU</span>
                    <span
                      className={`server-status-card-val ${levelClass(health.cpu.usagePercent, 80, 95)}`}
                    >
                      {health.cpu.usagePercent != null ? `${health.cpu.usagePercent.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                  <div className="server-status-bar">
                    <div
                      className={`server-status-bar-fill ${levelClass(health.cpu.usagePercent, 80, 95)}`}
                      style={{ width: `${Math.min(100, Math.max(0, health.cpu.usagePercent ?? 0))}%` }}
                    />
                  </div>
                  <div className="server-status-card-sub" title={health.cpu.model}>
                    {health.cpu.cores} luồng · Load {health.cpu.loadAvg.map((v) => v.toFixed(2)).join(' / ')}
                  </div>
                  <div className="server-status-card-model" title={health.cpu.model}>
                    {health.cpu.model}
                  </div>
                </div>

                <div className="server-status-card">
                  <div className="server-status-card-top">
                    <span className="server-status-card-title">Nhiệt độ</span>
                    <span
                      className={`server-status-card-val ${tempLevelClass(health.temperatures.cpuTempC)}`}
                    >
                      {health.temperatures.cpuTempC != null
                        ? `${health.temperatures.cpuTempC.toFixed(1)}°C`
                        : '—'}
                    </span>
                  </div>
                  <div className="server-status-bar">
                    <div
                      className={`server-status-bar-fill ${tempLevelClass(health.temperatures.cpuTempC)}`}
                      style={{
                        width:
                          health.temperatures.cpuTempC != null
                            ? `${Math.min(100, Math.max(0, (health.temperatures.cpuTempC / 100) * 100))}%`
                            : '0%',
                      }}
                    />
                  </div>
                  <div className="server-status-card-sub">
                    {health.temperatures.maxTempC != null
                      ? `Cao nhất: ${health.temperatures.maxTempC.toFixed(1)}°C`
                      : 'Không có cảm biến'}
                  </div>
                  <div className="server-status-card-model">
                    {health.temperatures.sensors.length > 0
                      ? `${health.temperatures.sensors.length} cảm biến nhiệt`
                      : 'Container/OS ẩn sysfs thermal'}
                  </div>
                </div>

                <div className="server-status-card">
                  <div className="server-status-card-top">
                    <span className="server-status-card-title">RAM</span>
                    <span
                      className={`server-status-card-val ${levelClass(health.memory.usedPercent, 85, 95)}`}
                    >
                      {health.memory.usedPercent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="server-status-bar">
                    <div
                      className={`server-status-bar-fill ${levelClass(health.memory.usedPercent, 85, 95)}`}
                      style={{ width: `${Math.min(100, Math.max(0, health.memory.usedPercent))}%` }}
                    />
                  </div>
                  <div className="server-status-card-sub">
                    {formatBytes(health.memory.usedBytes)} / {formatBytes(health.memory.totalBytes)}
                  </div>
                  <div className="server-status-card-model">
                    API RSS: {formatBytes(health.memory.processRssBytes)}
                    {health.memory.swapTotalBytes > 0
                      ? ` · Swap ${health.memory.swapUsedPercent.toFixed(0)}%`
                      : ''}
                  </div>
                </div>
              </div>

              {health.temperatures.sensors.length > 0 && (
                <div className="server-status-section">
                  <div className="server-status-section-title">Cảm biến nhiệt độ</div>
                  <div className="server-status-sensors">
                    {health.temperatures.sensors.map((sensor) => (
                      <div key={sensor.id} className="server-status-sensor-chip" title={sensor.label}>
                        <span className="server-status-sensor-icon" aria-hidden="true">
                          {sensor.kind === 'cpu' ? '🧠' : sensor.kind === 'disk' ? '💾' : '🌡'}
                        </span>
                        <span className="server-status-sensor-name">{sensor.label}</span>
                        <strong className={`server-status-sensor-val ${tempLevelClass(sensor.tempC)}`}>
                          {sensor.tempC.toFixed(1)}°C
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="server-status-section">
                <div className="server-status-section-title">
                  Ổ cứng &amp; lưu trữ ({health.disks.length})
                </div>
                <div className="server-status-disks">
                  {health.disks.map((disk) => {
                    const diskTone =
                      disk.status === 'offline' || disk.status === 'critical'
                        ? 'is-critical'
                        : disk.status === 'warn'
                          ? 'is-warn'
                          : 'is-ok';
                    return (
                      <div key={disk.id} className={`server-status-disk ${diskTone}`}>
                        <div className="server-status-disk-top">
                          <div className="server-status-disk-name-wrap">
                            <strong>{disk.name}</strong>
                            {disk.fsType && (
                              <span className="server-status-tag">{disk.fsType}</span>
                            )}
                            {disk.isContainerEphemeral && (
                              <span className="server-status-tag is-warn">⚠ Overlay</span>
                            )}
                            {disk.readOnly && (
                              <span className="server-status-tag">Chỉ đọc</span>
                            )}
                            {disk.isCloudRoot && !disk.enabled && (
                              <span className="server-status-tag">Đã tắt</span>
                            )}
                            {!disk.online && (
                              <span className="server-status-tag is-critical">Offline</span>
                            )}
                          </div>
                          <span className="server-status-disk-space">
                            {disk.online
                              ? `trống ${formatDiskBytes(disk.availableBytes)} / ${formatDiskBytes(disk.totalBytes)}`
                              : 'Không truy cập được'}
                          </span>
                        </div>
                        {disk.online && (
                          <div className="server-status-disk-bar-row">
                            <div className="server-status-bar">
                              <div
                                className={`server-status-bar-fill ${diskTone}`}
                                style={{ width: `${Math.min(100, Math.max(0, disk.usedPercent))}%` }}
                              />
                            </div>
                            <span className={`server-status-disk-pct ${diskTone}`}>
                              {disk.usedPercent.toFixed(1)}%
                            </span>
                          </div>
                        )}
                        <div className="server-status-disk-meta">
                          <code>{disk.path}</code>
                          {disk.device && <span>{disk.device}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="server-status-footer">
                <div className="server-status-uptime">
                  <span>Host: {formatUptime(health.system.hostUptimeSec)}</span>
                  <span>·</span>
                  <span>API: {formatUptime(health.system.apiUptimeSec)}</span>
                </div>
                <Link
                  to="/admin#storage"
                  className="server-status-link"
                  onClick={() => setOpen(false)}
                >
                  Quản lý ổ cứng →
                </Link>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
