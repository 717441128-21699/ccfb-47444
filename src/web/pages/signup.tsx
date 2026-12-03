import React from 'react';
import type { EventInfo, Member, PublicBoard, PublicSeat, ServerMessage, Side, Signup } from '../../shared/types.js';
import { api, connectLive, fmtKg, fmtTime, memberInfoFromSignups, seatText, timeLeft } from '../lib.js';

// ---------------------------------------------------------------------------
// 队员报名页
// ---------------------------------------------------------------------------

interface SignupPageProps {
  events: EventInfo[];
  members: Member[];
  eventId: number;
  initialSignups: Signup[];
  onEventChange: (id: number) => void;
}

export function SignupPage(props: SignupPageProps) {
  const { events, members, eventId } = props;
  const event = events.find((e) => e.id === eventId) ?? events[0];
  const [signups, setSignups] = React.useState<Signup[]>(props.initialSignups);
  const [memberId, setMemberId] = React.useState<number>(members[0]?.id ?? 1);
  const [weight, setWeight] = React.useState('');
  const [height, setHeight] = React.useState('');
  const [side, setSide] = React.useState<Side | 'both'>('both');
  const [myName, setMyName] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);
  const [online, setOnline] = React.useState(false);
  const [board, setBoard] = React.useState<PublicBoard | null>(null);
  const [mySeat, setMySeat] = React.useState<PublicSeat | null>(null);

  const selectedMember = members.find((m) => m.id === memberId);

  // 从 localStorage 恢复上次选择的姓名
  React.useEffect(() => {
    try {
      const saved = localStorage.getItem('db.memberName');
      if (saved) {
        const found = members.find((m) => m.name === saved);
        if (found) setMemberId(found.id);
      }
    } catch {
      /* localStorage 不可用 */
    }
  }, [members.length]);

  React.useEffect(() => {
    if (!selectedMember) return;
    setWeight(String(selectedMember.weightKg));
    setHeight(String(selectedMember.heightCm));
    setSide(selectedMember.habitualSide);
    setMyName(selectedMember.name);
  }, [memberId, eventId, signups.length]);

  // 拉 board 用于显示“我的座位”（board 已经包含长/短桨等推导字段）
  const refreshMine = React.useCallback(async (): Promise<PublicBoard | null> => {
    if (!event) return null;
    try {
      const b = await api.board(event.id);
      setBoard(b);
      const seat = b.seats.find((x) => x.memberId === memberId) ?? null;
      setMySeat(seat);
      return b;
    } catch {
      return null;
    }
  }, [event?.id, memberId]);

  React.useEffect(() => {
    void refreshMine();
  }, [refreshMine]);

  React.useEffect(() => {
    if (!event) return;
    const live = connectLive({
      role: 'member',
      eventId: event.id,
      memberId,
      onStatus: setOnline,
      onMessage: (m: ServerMessage) => {
        if (m.type === 'board' || m.type === 'plan:changed' || m.type === 'signups:changed') {
          void refreshMine();
          if (m.type === 'signups:changed') {
            api.signups(event.id).then(setSignups).catch(() => {});
          }
        }
      },
    });
    return () => live.close();
  }, [event?.id, memberId, refreshMine]);

  if (!event) {
    return React.createElement('div', { className: 'card' }, '暂无活动');
  }

  const mySignup = signups.find((s) => s.memberId === memberId);
  const late = Date.now() > new Date(event.signupDeadline).getTime();
  const joined = mySignup && mySignup.attended;

  const submit = async (going: boolean) => {
    setBusy(true);
    try {
      try { localStorage.setItem('db.memberName', selectedMember?.name ?? ''); } catch { /* 忽略 */ }
      if (going) {
        await api.signUp(event.id, {
          memberId,
          weightKg: weight ? Number(weight) : undefined,
          heightCm: height ? Number(height) : undefined,
          habitualSide: side,
        });
        const fresh = await api.signups(event.id);
        setSignups(fresh);
        const wasLate = Date.now() > new Date(event.signupDeadline).getTime();
        setToast(
          wasLate
            ? '已登记为替补：报名已截止，教练会视情况安排'
            : '报名成功，座位公布后会自动更新',
        );
        void refreshMine();
      } else {
        await api.cancel(event.id, memberId);
        setSignups(await api.signups(event.id));
        setToast('已取消本次报名');
        void refreshMine();
      }
    } catch (e) {
      setToast(`操作失败：${(e as Error).message}`);
    } finally {
      setBusy(false);
      setTimeout(() => setToast(null), 3200);
    }
  };

  const others = signups.filter((s) => s.memberId !== memberId);
  const going = signups.filter((s) => s.attended && s.status === 'in').length;
  const subs = signups.filter((s) => !s.attended || s.status === 'sub').length;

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
        React.createElement('span', { className: 'small muted' }, online ? '实时同步中' : '连接中…'),
      ),
      React.createElement(
        'select',
        { value: event.id, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => props.onEventChange(Number(e.target.value)) },
        events.map((ev) => React.createElement('option', { key: ev.id, value: ev.id }, ev.name)),
      ),
    ),
    React.createElement(
      'div',
      { className: 'card' },
      React.createElement(
        'div',
        { className: 'row between' },
        React.createElement('h2', { style: { margin: 0 } }, event.name),
        React.createElement('span', { className: `badge ${late ? 'warn' : 'ok'}` }, timeLeft(event.signupDeadline)),
      ),
      React.createElement(
        'div',
        { className: 'small muted', style: { marginTop: 6 } },
        `${event.location} · ${fmtTime(event.startAt)} 开始 · `,
        event.boat.raceDivision === 'mixed' ? '混合组' : '男子组',
        event.boat.raceDivision === 'mixed' ? `（女队员至少 ${event.boat.minWomen} 人）` : '',
      ),
      React.createElement('div', { className: 'sep' }),
      React.createElement(
        'div',
        { className: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' } },
        React.createElement(
          'div',
          null,
          React.createElement('label', null, '我是'),
          React.createElement(
            'select',
            { value: memberId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setMemberId(Number(e.target.value)), style: { width: '100%' } },
            members.map((m) =>
              React.createElement('option', { key: m.id, value: m.id }, `${m.name}${m.isWoman ? ' ♀' : ''}`),
            ),
          ),
        ),
        React.createElement(
          'div',
          null,
          React.createElement('label', null, '体重 (kg)'),
          React.createElement('input', {
            type: 'number',
            inputMode: 'decimal',
            value: weight,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setWeight(e.target.value),
            style: { width: '100%' },
            step: '0.1',
          }),
        ),
        React.createElement(
          'div',
          null,
          React.createElement('label', null, '身高 (cm)'),
          React.createElement('input', {
            type: 'number',
            inputMode: 'numeric',
            value: height,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setHeight(e.target.value),
            style: { width: '100%' },
          }),
        ),
        React.createElement(
          'div',
          null,
          React.createElement('label', null, '会划哪边'),
          React.createElement(
            'select',
            { value: side, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setSide(e.target.value as Side | 'both'), style: { width: '100%' } },
            React.createElement('option', { value: 'L' }, '只会划左舷'),
            React.createElement('option', { value: 'R' }, '只会划右舷'),
            React.createElement('option', { value: 'both' }, '两边都可以'),
          ),
        ),
      ),
      React.createElement(
        'div',
        { className: 'row', style: { marginTop: 14 } },
        React.createElement(
          'button',
          { className: joined ? 'danger' : 'primary', disabled: busy, onClick: () => submit(!joined) },
          busy ? '提交中…' : joined ? '取消报名' : late ? '报名（将作为替补）' : '报名参加',
        ),
        joined
          ? React.createElement('span', { className: `badge ${mySignup?.status === 'sub' ? 'warn' : 'ok'}` }, mySignup?.status === 'sub' ? '替补中' : '已报名')
          : null,
        React.createElement('span', { className: 'small muted' }, `目前 ${going} 人正选，${subs} 人替补`),
      ),
      event.boat.raceDivision === 'mixed'
        ? React.createElement('p', { className: 'small muted' }, `混合组至少 ${event.boat.minWomen} 名女队员上场；长桨给身高 ≥ ${event.boat.paddleLongMinHeightCm}cm 的队员。`)
        : null,
    ),

    // 我的座位
    React.createElement(
      'div',
      { className: 'card', style: { marginTop: 12 } },
      React.createElement('h2', null, '我的座位'),
      mySeat
        ? React.createElement(
            'div',
            { className: 'row' },
            React.createElement('div', { className: 'big', style: { color: 'var(--accent)' } }, seatText(mySeat.seatNo, mySeat.side)),
            React.createElement('span', { className: 'badge' }, mySeat.paddle === 'long' ? '长桨' : '短桨'),
            mySeat.isLeader ? React.createElement('span', { className: 'badge lead' }, '领桨') : null,
          )
        : joined
          ? React.createElement('p', { className: 'muted' }, '已报名，教练排好座后会显示在这里，并实时更新。')
          : React.createElement('p', { className: 'muted' }, '报名后这里会显示你坐第几排、哪一边。'),
      board
        ? React.createElement(
            'p',
            { className: 'small muted' },
            board.planUpdatedAt
              ? `座位最近更新：${fmtTime(board.planUpdatedAt)}（${board.planUpdatedBy}）`
              : '教练还没有排座',
          )
        : null,
    ),

    // 同场队友
    React.createElement(
      'div',
      { className: 'card', style: { marginTop: 12 } },
      React.createElement('h2', null, '本次报名'),
      others.length === 0
        ? React.createElement('p', { className: 'muted' }, '还没有其他人报名')
        : React.createElement(
            'div',
            { className: 'grid', style: { gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))' } },
            others.map((s) =>
              React.createElement(
                'div',
                { className: 'chip', key: s.id },
                React.createElement('span', null, s.member.name),
                React.createElement('span', { className: 'small muted' }, fmtKg(s.member.weightKg)),
                s.status === 'sub' || !s.attended
                  ? React.createElement('span', { className: 'badge warn' }, '替补')
                  : React.createElement('span', { className: 'badge ok' }, '正选'),
              ),
            ),
          ),
    ),
    toast ? React.createElement('div', { className: 'toast' }, toast) : null,
  );
}
