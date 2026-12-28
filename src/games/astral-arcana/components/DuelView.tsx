import { useEffect, useMemo, useRef, useState } from 'react';
import { InvitePanel } from '@/components/InvitePanel';
import { getCurrentUserId, getProfile } from '@/lib/auth';
import {
  enterMatchAsParticipant,
  parseMatchParams,
  subscribeToMatch,
  updateMatchState,
  type MatchParticipantRole,
  type MatchRow,
} from '@/lib/multiplayer';
import type { Locale, SanctuaryState } from '../engine/types';
import {
  DUEL_SPREAD,
  createDuel,
  pickDuelCard,
  placeDuelCard,
} from '../engine/duelEngine';
import type { DuelState } from '../engine/types';
import { ZODIAC_BY_ID } from '../data/zodiacs';
import { MAJOR_BY_ID } from '../data/majorArcana';
import { TarotCard } from './TarotCard';
import { t } from '../i18n';

interface DuelViewProps {
  locale: Locale;
  sanctuary: SanctuaryState;
  onBack: () => void;
}

function readDuelFromMatch(match: MatchRow | null): DuelState | null {
  const raw = match?.state?.duelState as DuelState | undefined;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pool) || !Array.isArray(raw.placed)) {
    return null;
  }
  return raw;
}

export function DuelView({ locale, sanctuary, onBack }: DuelViewProps) {
  const [duel, setDuel] = useState<DuelState>(() => createDuel());
  const [matchId, setMatchId] = useState<string | null>(() => parseMatchParams().matchId);
  const [onlineMatch, setOnlineMatch] = useState<MatchRow | null>(null);
  const [onlineRole, setOnlineRole] = useState<MatchParticipantRole | null>(null);
  const [localFace, setLocalFace] = useState<'upright' | 'reversed'>('upright');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const initialOnlineDuel = useMemo(() => createDuel(), []);
  const localeRef = useRef(locale);
  localeRef.current = locale;

  useEffect(() => {
    if (!matchId) return;
    let cancelled = false;
    void (async () => {
      const entered = await enterMatchAsParticipant(matchId);
      if (cancelled) return;
      if (!entered.match || !entered.role) {
        setNotice(
          entered.error ??
            (localeRef.current === 'vi'
              ? 'Link phòng không hợp lệ hoặc phòng đã đủ 2 người.'
              : 'Invalid match link or room is already full.'),
        );
        return;
      }
      setNotice(null);
      setOnlineRole(entered.role);
      setOnlineMatch(entered.match);
      const synced = readDuelFromMatch(entered.match);
      if (synced) setDuel(synced);
    })();

    const unsub = subscribeToMatch(matchId, (nextMatch) => {
      if (cancelled) return;
      setOnlineMatch(nextMatch);
      const synced = readDuelFromMatch(nextMatch);
      if (synced) setDuel(synced);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [matchId]);

  const activeActor: 'host' | 'guest' = onlineRole ?? 'host';
  const isMyOnlineTurn = Boolean(matchId && onlineRole !== null && duel.turn === onlineRole);
  const myHand = activeActor === 'host' ? duel.hostHand : duel.guestHand;
  const selectedCard = myHand.find((c) => c.uid === selectedUid) ?? null;

  useEffect(() => {
    if (!selectedCard && myHand[0]) setSelectedUid(myHand[0].uid);
  }, [myHand, selectedCard]);

  const commitDuelUpdate = (next: DuelState) => {
    setDuel(next);
    if (matchId) {
      void updateMatchState(matchId, {
        state: {
          ...(onlineMatch?.state ?? {}),
          duel: true,
          duelState: next,
        },
        status: next.phase === 'done' ? 'finished' : 'playing',
      });
    }
  };

  const handlePick = (uid: string) => {
    if (!isMyOnlineTurn) {
      setNotice(locale === 'vi' ? 'Chưa đến lượt bạn.' : 'Wait for your turn.');
      return;
    }
    const next = pickDuelCard(duel, activeActor, uid);
    if (!next) {
      setNotice(locale === 'vi' ? 'Không chọn được lá này.' : 'Cannot pick that card.');
      return;
    }
    setNotice(null);
    commitDuelUpdate(next);
  };

  const handlePlace = (nodeId: number) => {
    if (!isMyOnlineTurn) {
      setNotice(locale === 'vi' ? 'Chưa đến lượt bạn.' : 'Wait for your turn.');
      return;
    }
    if (!selectedUid) {
      setNotice(locale === 'vi' ? 'Chọn một lá trên tay trước.' : 'Pick a card from your hand first.');
      return;
    }
    const hand = activeActor === 'host' ? duel.hostHand : duel.guestHand;
    const card = hand.find((c) => c.uid === selectedUid);
    if (!card) return;
    const next = placeDuelCard(
      duel,
      activeActor,
      selectedUid,
      nodeId,
      card.face === 'reversed' ? 'reversed' : localFace,
    );
    if (!next) {
      setNotice(locale === 'vi' ? 'Ô đã có bài hoặc lá đã đặt rồi.' : 'That node is occupied or the card is already placed.');
      return;
    }
    setNotice(null);
    setSelectedUid(null);
    commitDuelUpdate(next);
  };

  const profile = useMemo(() => getProfile(), []);
  const username = profile.username ?? getCurrentUserId() ?? 'guest';

  const hostName = onlineMatch?.hostUsername ?? (locale === 'vi' ? 'Người chơi 1' : 'Player 1');
  const guestName = onlineMatch?.guestUsername ?? (locale === 'vi' ? 'Đối thủ' : 'Opponent');

  return (
    <div className="aa-duel">
      <div className="aa-duel-head">
        <h3>⚔️ Duel of Fate · Online 1v1</h3>
        <button type="button" className="btn" onClick={onBack}>
          ← {locale === 'vi' ? 'Vòm Trời' : 'Dome'}
        </button>
      </div>

      <p className="aa-muted">
        {locale === 'vi'
          ? '5 vòng draft online: mỗi vòng bàn mở 4 lá chung, hai người lần lượt chọn 1 lá rồi đặt Xuôi/Ngược lên Vòng Tròn Định Mệnh 6 ô. Ai tổng Ánh Sao cao hơn thắng.'
          : '5 online draft rounds: each round reveals 4 shared cards, both players pick one in turn and place it upright or reversed on the shared 6-node Circle of Fate. Higher total Starlight wins.'}
      </p>

      {notice && <p className="aa-warn-line">{notice}</p>}

      {onlineRole !== 'guest' && !onlineMatch?.guestUsername && (
        <InvitePanel
          gameId="astral-arcana"
          initialState={{ duel: true, host: username, duelState: initialOnlineDuel }}
          onMatchCreated={(createdId: string) => {
            setMatchId(createdId);
            setOnlineRole('host');
            setDuel(initialOnlineDuel);
            setNotice(
              locale === 'vi'
                ? `Phòng ${createdId.slice(0, 8)}… đã sẵn sàng. Gửi link cho bạn bè để đấu online.`
                : `Room ${createdId.slice(0, 8)}… ready. Share the link to duel online.`,
            );
          }}
        />
      )}

      <div className="aa-duel-status">
        <span>
          {locale === 'vi' ? 'Vòng' : 'Round'} {duel.round}/5
        </span>
        {duel.phase !== 'done' && (
          <span>
            {locale === 'vi' ? 'Lượt' : 'Turn'}:{' '}
            <strong>
              {!matchId
                ? locale === 'vi'
                  ? 'Tạo phòng để bắt đầu'
                  : 'Create a room to start'
                : duel.turn === onlineRole
                  ? locale === 'vi'
                    ? `Bạn (${onlineRole === 'host' ? 'Host' : 'Guest'})`
                    : `You (${onlineRole === 'host' ? 'Host' : 'Guest'})`
                  : duel.turn === 'host'
                    ? `@${hostName}`
                    : `@${guestName}`}
            </strong>
          </span>
        )}
        <span>
          ✨ {duel.hostScore} — {duel.guestScore}
        </span>
      </div>

      <div className="aa-duel-board">
        {DUEL_SPREAD.nodes.map((node) => {
          const here = duel.placed.filter((p) => p.nodeId === node.id);
          return (
            <button
              key={node.id}
              type="button"
              className={`aa-duel-node ${here.length > 0 ? 'aa-duel-node-filled' : ''}`}
              style={{ left: `${node.x * 100}%`, top: `${node.y * 100}%` }}
              onClick={() => handlePlace(node.id)}
              aria-label={t(locale, node.label)}
            >
              {here.length > 0 ? (
                <span className="aa-duel-node-stack">
                  {here.map((placed) => (
                    <span
                      key={`${placed.owner}-${placed.card.uid}`}
                      className={`aa-duel-placed ${placed.owner === 'host' ? 'aa-owner-host' : 'aa-owner-guest'}`}
                    >
                      <span className="aa-duel-placed-face">
                        {placed.card.face === 'upright' ? '☀' : '☾'}
                      </span>
                      <span>
                        {placed.card.zodiacId
                          ? locale === 'vi'
                            ? ZODIAC_BY_ID[placed.card.zodiacId]?.nameVi ?? placed.card.zodiacId
                            : ZODIAC_BY_ID[placed.card.zodiacId]?.nameEn ?? placed.card.zodiacId
                          : placed.card.majorId
                            ? locale === 'vi'
                              ? MAJOR_BY_ID[placed.card.majorId]?.nameVi ?? placed.card.majorId
                              : MAJOR_BY_ID[placed.card.majorId]?.nameEn ?? placed.card.majorId
                            : '✦'}
                      </span>
                    </span>
                  ))}
                </span>
              ) : (
                <span className="aa-duel-node-empty">{t(locale, node.label)}</span>
              )}
            </button>
          );
        })}
      </div>

      {duel.phase !== 'done' ? (
        <>
          <h4>{locale === 'vi' ? 'Bài chung trên bàn' : 'Shared pool'}</h4>
          <div className="aa-duel-hand">
            {duel.pool.map((card) => (
              <TarotCard
                key={card.uid}
                card={card}
                locale={locale}
                sanctuary={sanctuary}
                selected={false}
                compact
                onSelect={(c) => handlePick(c.uid)}
              />
            ))}
            {duel.pool.length === 0 && (
              <p className="aa-muted">{locale === 'vi' ? 'Đang đặt bài…' : 'Placing cards…'}</p>
            )}
          </div>

          <h4>
            {locale === 'vi'
              ? `Tay của bạn (${onlineRole === 'guest' ? 'Guest' : 'Host'})`
              : `Your hand (${onlineRole === 'guest' ? 'Guest' : 'Host'})`}
          </h4>
          <div className="aa-duel-controls">
            <label className="aa-face-toggle">
              <input
                type="radio"
                name="duel-face"
                checked={localFace === 'upright'}
                onChange={() => setLocalFace('upright')}
              />{' '}
              ☀ {locale === 'vi' ? 'Xuôi' : 'Upright'}
            </label>
            <label className="aa-face-toggle">
              <input
                type="radio"
                name="duel-face"
                checked={localFace === 'reversed'}
                onChange={() => setLocalFace('reversed')}
              />{' '}
              ☾ {locale === 'vi' ? 'Ngược' : 'Reversed'}
            </label>
            <span className="aa-muted">
              {locale === 'vi'
                ? 'đặt 2 lá đối xứng của chính bạn trên Vòng Tròn (1 Xuôi, 1 Ngược) để kích hoạt Nguyệt Thực ×4'
                : 'place two opposite signs on your own Circle (one upright, one reversed) for an Eclipse ×4'}
            </span>
          </div>
          <div className="aa-duel-hand">
            {myHand.map((card) => (
              <TarotCard
                key={card.uid}
                card={{ ...card, face: localFace }}
                locale={locale}
                sanctuary={sanctuary}
                selected={selectedUid === card.uid}
                onSelect={(c) => setSelectedUid(c.uid)}
                onFlip={() => setLocalFace((f) => (f === 'upright' ? 'reversed' : 'upright'))}
              />
            ))}
            {myHand.length === 0 && (
              <p className="aa-muted">
                {locale === 'vi'
                  ? 'Chưa có lá nào — chọn từ bài chung phía trên.'
                  : 'No cards yet — pick from the shared pool above.'}
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="aa-duel-result" role="status">
          <strong>
            {duel.winner === 'draw'
              ? locale === 'vi'
                ? 'Hòa đỉnh cao!'
                : 'Perfect draw!'
              : duel.winner === 'host'
                ? `@${hostName} ${locale === 'vi' ? 'thắng ✨' : 'wins ✨'}`
                : `@${guestName} ${locale === 'vi' ? 'thắng ✨' : 'wins ✨'}`}
          </strong>
          <p className="aa-muted">
            {duel.hostScore.toLocaleString()} — {duel.guestScore.toLocaleString()} ✨
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => commitDuelUpdate(createDuel())}
          >
            {locale === 'vi' ? 'Đấu lại' : 'Rematch'}
          </button>
        </div>
      )}
    </div>
  );
}
