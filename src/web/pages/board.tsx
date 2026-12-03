import React from 'react';
import type { EventInfo, PublicBoard } from '../../shared/types.js';
import { api, connectLive, fmtKg, fmtTime } from '../lib.js';
import { BoatView, SeatPerson } from '../components.js';

interface BoardPageProps {
  events: EventInfo[];
  eventId: number;
  onEventChange: (id: number) => void;
}

export function BoardPage(props: BoardPageProps) {
  const [board, setBoard] = React.useState<PublicBoard | null>(null);
  const [online, setOnline] = React.useState(false);
  const [flash, setFlash] = React.useState(false);

  const event = props.events.find((e) => e.id === props.eventId);

  const load = React.useCallback(async (id: number) => {
    try {
      setBoard(await api.board(id));
    } catch {
      setBoard(null);
    }
  }, []);

  React.useEffect(() => {
    void load(props.eventId);
    const live = connectLive({
      role: 'public',
      eventId: props.eventId,
      onStatus: setOnline,
      onMessage: (m) => {
        if (m.type === 'plan:changed') {
          setFlash(true);
          setTimeout(() => setFlash(false), 700);
          void load(props.eventId);
        } else if (m.type === 'board' && m.board.event.id === props.eventId) {
          setBoard(m.board);
        }
      },
    });
    return () => live.close();
  }, [props.eventId, load]);

  if (!board) {
    return React.createElement('div', { className: 'card muted' }, '加载中…');
  }

  const people = new Map<number, SeatPerson>();
  for (const s of board.seats) {
    people.set(s.memberId, {
      id: s.memberId,
      name: s.name,
      weightKg: s.weightKg,
      heightCm: s.heightCm,
      paddle: s.paddle,
      isLeader: s.isLeader,
      isWoman: s.isWoman,
      eligible: true,
      strokeRate: 30,
      habitualSide: 'both',
    });
  }
  const rows = board.rows.map((r) => ({
    seatNo: r.seatNo,
    leftMemberId: r.left?.memberId ?? null,
    rightMemberId: r.right?.memberId ?? null,
    leftIsLeader: r.left?.isLeader ?? false,
    rightIsLeader: r.right?.isLeader ?? false,
  }));

  const drummer = board.drummer
    ? people.get(board.drummer.memberId) ?? {
        id: board.drummer.memberId,
        name: board.drummer.name,
        weightKg: 0,
        heightCm: 0,
        paddle: 'short' as const,
        isLeader: true,
        isWoman: false,
        eligible: true,
        strokeRate: 30,
        habitualSide: 'both' as const,
      }
    : null;
  const coxswain = board.coxswain
    ? people.get(board.coxswain.memberId) ?? {
        id: board.coxswain.memberId,
        name: board.coxswain.name,
        weightKg: 0,
        heightCm: 0,
        paddle: 'short' as const,
        isLeader: false,
        isWoman: false,
        eligible: true,
        strokeRate: 30,
        habitualSide: 'both' as const,
      }
    : null;

  const ok = board.weightDiffKg <= board.event.boat.weightToleranceKg;

  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      'div',
      { className: 'row between', style: { marginBottom: 12 } },
      React.createElement(
        'div',
        { className: 'row' },
        React.createElement('span', { className: `status-dot ${online ? 'online' : ''}` }),
        React.createElement('span', { className: 'small muted' }, online ? '实时同步中 · 教练一改这里就变' : '重连中…'),
      ),
      React.createElement(
        'select',
        { value: props.eventId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => props.onEventChange(Number(e.target.value)) },
        props.events.map((ev) => React.createElement('option', { key: ev.id, value: ev.id }, ev.name)),
      ),
    ),
    React.createElement(
      'div',
      {
        className: 'card',
        style: flash ? { boxShadow: '0 0 0 2px var(--accent)', transition: 'box-shadow .5s' } : { transition: 'box-shadow .5s' },
      },
      React.createElement(
        'div',
        { className: 'row between' },
        React.createElement(
          'div',
          null,
          React.createElement('h2', { style: { margin: 0 } }, board.event.name),
          React.createElement(
            'div',
            { className: 'small muted', style: { marginTop: 4 } },
            `${board.event.location} · ${fmtTime(board.event.startAt)} · `,
            board.event.boat.raceDivision === 'mixed' ? '混合组' : '男子组',
          ),
        ),
        React.createElement(
          'div',
          { style: { textAlign: 'right' } },
          React.createElement('div', { className: 'small muted' }, '左右重量差'),
          React.createElement(
            'div',
            { className: `bal-num ${ok ? 'bal-ok' : 'bal-bad'}` },
            `${board.weightDiffKg}kg`,
          ),
          React.createElement('div', { className: 'small muted' }, `上限 ${board.event.boat.weightToleranceKg}kg`),
        ),
      ),
      React.createElement(
        'div',
        { className: 'row small muted', style: { marginTop: 8 } },
        React.createElement('span', { className: 'chip' }, `第 ${board.planVersion} 版座位`),
        board.planUpdatedAt
          ? React.createElement('span', null, `更新于 ${fmtTime(board.planUpdatedAt)}${board.planUpdatedBy ? `（${board.planUpdatedBy}）` : ''}`)
          : React.createElement('span', null, '教练尚未排座'),
        React.createElement('span', { className: 'chip' }, `左 ${fmtKg(board.leftWeightKg)}`),
        React.createElement('span', { className: 'chip' }, `右 ${fmtKg(board.rightWeightKg)}`),
        board.event.boat.raceDivision === 'mixed'
          ? React.createElement('span', { className: 'chip' }, `女队员 ${board.seats.filter((s) => s.isWoman).length}/${board.event.boat.minWomen}`)
          : null,
      ),
      React.createElement('div', { className: 'sep' }),
      React.createElement(BoatView, { rows, people, drummer, coxswain }),
      React.createElement('div', { className: 'sep' }),
      React.createElement(
        'div',
        { className: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))' } },
        React.createElement(
          'div',
          null,
          React.createElement('h3', null, '替补 / 未上船'),
          board.substitutes.length === 0
            ? React.createElement('div', { className: 'muted small' }, '没有替补')
            : React.createElement(
                'div',
                { className: 'pool' },
                board.substitutes.map((s, i) =>
                  React.createElement(
                    'span',
                    { className: 'chip', key: i },
                    s.name,
                    React.createElement('span', { className: 'small muted' }, s.note),
                  ),
                ),
              ),
        ),
        React.createElement(
          'div',
          null,
          React.createElement('h3', null, '桨位一览'),
          React.createElement(
            'div',
            { style: { maxHeight: 260, overflowY: 'auto' } },
            React.createElement(
              'table',
              null,
              React.createElement(
                'thead',
                null,
                React.createElement(
                  'tr',
                  null,
                  React.createElement('th', null, '排'),
                  React.createElement('th', null, '左舷'),
                  React.createElement('th', null, '右舷'),
                ),
              ),
              React.createElement(
                'tbody',
                null,
                board.rows.map((r) =>
                  React.createElement(
                    'tr',
                    { key: r.seatNo },
                    React.createElement('td', { className: 'mono' }, String(r.seatNo)),
                    React.createElement(
                      'td',
                      null,
                      r.left ? `${r.left.name}${r.left.isLeader ? ' ★' : ''}` : React.createElement('span', { className: 'muted' }, '—'),
                    ),
                    React.createElement(
                      'td',
                      null,
                      r.right ? `${r.right.name}${r.right.isLeader ? ' ★' : ''}` : React.createElement('span', { className: 'muted' }, '—'),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
