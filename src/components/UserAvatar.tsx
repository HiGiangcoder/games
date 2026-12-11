import { findAvatarPreset, isImageAvatar } from '@/lib/avatar';
import './UserAvatar.css';

interface UserAvatarProps {
  label: string;
  avatar?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isGroup?: boolean;
  active?: boolean;
  speaking?: boolean;
}

export function UserAvatar({
  label,
  avatar,
  size = 'sm',
  isGroup = false,
  active = false,
  speaking = false,
}: UserAvatarProps) {
  const preset = !isGroup ? findAvatarPreset(avatar) : null;
  const imageSrc = !isGroup && !preset && isImageAvatar(avatar) ? avatar : null;

  return (
    <span className={`user-avatar-wrap user-avatar-${size}`} aria-hidden="true">
      {imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          className={`user-avatar user-avatar-img ${speaking ? 'user-avatar-speaking' : ''}`}
          draggable={false}
        />
      ) : preset ? (
        <span
          className={`user-avatar user-avatar-preset ${speaking ? 'user-avatar-speaking' : ''}`}
          style={{ background: preset.bg, borderColor: preset.border }}
        >
          {preset.emoji}
        </span>
      ) : (
        <span
          className={`user-avatar ${isGroup ? 'user-avatar-group' : ''} ${speaking ? 'user-avatar-speaking' : ''}`}
        >
          {isGroup ? '👥' : (label.trim().slice(0, 1) || '?').toUpperCase()}
        </span>
      )}
      {active && <span className="user-avatar-dot" />}
    </span>
  );
}
