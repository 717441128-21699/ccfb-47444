import React from 'react';
import type { EventInfo, PlanRow, PlanState, ServerMessage, Side, SeatValidation } from '../../shared/types.js';
import {
  api,
  connectLive,
  fmtKg,
  fmtTime,
  memberInfoFromSignups,
  placeMember,
  removeMember,
  toggleLeader,
  validateRowsLocal,
  type LocalMemberInfo,
} from '../lib.js';
import { BoatView, BalanceBar, IssuesList, type SeatPerson } from '../components.js';

interface CoachPageProps {
  events: EventInfo[];
  eventId: number;
  onEventChange: (id: number) => void;
}



export function CoachPage(props: CoachPageProps) {
  const event = props.events.find((e) => e.id === props.eventId);
  const [state, setState] = React.useState<PlanState | null>(null);
  const [rows, setRows] = React.useState<PlanRow[]>([]);
  const [online, setOnline] = React.useState(false);
  const [notes, setNotes] = React.useState<string[]>([]);
  const [toast, setToast] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<'auto' | 'save' | null>(null);
  const [drummerId, setDrummerId] = React.useState<number | null>(null);
  const [coxswainId, setCoxswainId] = React.useState<number | null>(null);
  const [dirty, setDirty] = React.useState(false);

  const members = React.useMemo(() => (state ? memberInfoFromSignups(state.signups) : new Map<number, LocalMemberInfo>()), [state]);

  const load = React.useCallback(async (id: number) => {
    try {
      const plan = await api.plan(id);
      setState(plan);
      setRows(plan.rows);
      setDrummerId(plan.drummerId ?? null);
      setCoxswainId(plan.coxswainId ?? null);
      setDirty(false);
    } catch {
      setState(null);
    }
  }, []);

  // 用 ref 跟踪未发布改动，避免 effect 因为 dirty 变化而重连 WebSocket
  const dirtyRef = React.useRef(false);
  React.useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  React.useEffect(() => {
    setState(null);
    setRows([]);
    setDirty(false);
    void load(props.eventId);
    const live = connectLive({
      role: 'coach',
      eventId: props.eventId,
      onStatus: setOnline,
      onMessage: (m: ServerMessage) => {
        if (m.type === 'signups:changed') {
          void load(props.eventId);
        } else if (m.type === 'plan' && m.state.event.id === props.eventId) {
          setState(m.state);
          // 有未发布改动时保留本地草稿，避免另一端覆盖
          if (!dirtyRef.current) {
            setRows(m.state.rows);
            setDrummerId(m.state.drummerId ?? null);
            setCoxswainId(m.state.coxswainId ?? null);
          }
        }
      },
    });
    return () => live.close();
  }, [props.eventId, load]);

  const validation: SeatValidation | null = React.useMemo(() => {
    if (!event) return null;
    return validateRowsLocal(rows, members, event.boat);
  }, [rows, members, event?.id]);

  // 所有到场正式队员
  const attended = React.useMemo(
    () => (state ? state.signups.filter((s) => s.attended && s.status === 'in') : []),
    [state],
  );
  const bench = React.useMemo(() => {
    const ids = new Set<number>();
    for (const r of rows) {
      if (r.leftMemberId) ids.add(r.leftMemberId);
      if (r.rightMemberId) ids.add(r.rightMemberId);
    }
    // 鼓手/舵手不占桨位，因此也不该出现在可拖上船的替补池
    if (drummerId) ids.add(drummerId);
    if (coxswainId) ids.add(coxswainId);
    // 替补 = 到场但不在船上、也不是鼓手/舵手的人
    return (state ? state.signups : []).filter((s) => !ids.has(s.memberId));
  }, [rows, state, drummerId, coxswainId]);

  const people = React.useMemo(() => {
    const map = new Map<number, SeatPerson>();
    if (!state || !event) return map;
    for (const s of state.signups) {
      map.set(s.memberId, {
        id: s.memberId,
        name: s.member.name,
        weightKg: s.member.weightKg,
        heightCm: s.member.heightCm,
        paddle: s.member.heightCm >= event.boat.paddleLongMinHeightCm ? 'long' : 'short',
        isLeader: s.member.canLead,
        isWoman: s.member.isWoman,
        eligible: s.status === 'in' && s.attended,
        strokeRate: s.member.strokeRate,
        habitualSide: s.member.habitualSide,
      });
    }
    return map;
  }, [state, event?.id]);

  const applyRows = (next: PlanRow[]) => {
    setRows(next);
    setDirty(true);
  };

  const handleDrop = (memberId: number, seatNo: number, side: Side) => {
    // 鼓手/舵手被拖上桨位时，取消其船员身份（一人不能同时划桨）
    if (memberId === drummerId) setDrummerId(null);
    if (memberId === coxswainId) setCoxswainId(null);
    applyRows(placeMember(rows, memberId, { seatNo, side }));
  };

  const handleClear = (seatNo: number, side: Side) => {
    const row = rows[seatNo - 1];
    if (!row) return;
    const id = side === 'L' ? row.leftMemberId : row.rightMemberId;
    if (id === null) return;
    applyRows(removeMember(rows, id));
  };

  const handleToggleLeader = (seatNo: number, side: Side) => {
    applyRows(toggleLeader(rows, seatNo, side));
  };

  const autoArrange = async () => {
    if (!event) return;
    setBusy('auto');
    try {
      const result = await api.autoArrange(event.id, {
        actor: '教练',
        ...(drummerId ? { drummerId } : {}),
        ...(coxswainId ? { coxswainId } : {}),
      });
      setState(result);
      setRows(result.rows);
      setDrummerId(result.drummerId ?? null);
      setCoxswainId(result.coxswainId ?? null);
      setNotes(result.notes ?? []);
      setDirty(false);
      setToast('已自动排出一版座位');
    } catch (e) {
      setToast(`自动排座失败：${(e as Error).message}`);
    } finally {
      setBusy(null);
      setTimeout(() => setToast(null), 3000);
    }
  };

  const save = async () => {
    if (!event) return;
    setBusy('save');
    try {
      const saved = await api.savePlan(event.id, { rows, actor: '教练', drummerId, coxswainId });
      setState(saved);
      setRows(saved.rows);
      setDrummerId(saved.drummerId ?? null);
      setCoxswainId(saved.coxswainId ?? null);
      setDirty(false);
      setToast('已发布，队员端已同步更新');
    } catch (e) {
      setToast(`保存失败：${(e as Error).message}`);
    } finally {
      setBusy(null);
      setTimeout(() => setToast(null), 3000);
    }
  };

  // 鼓手/舵手不占桨位：先列未上船的人；已在座位上的现任鼓手/舵手也要能显示
  // 注意：Hook 必须在提前 return 之前调用
  const crewOptions = React.useMemo(() => {
    const opts = state ? [...bench] : [];
    for (const id of [drummerId, coxswainId]) {
      if (id && !opts.some((s) => s.memberId === id) && state) {
        const found = state.signups.find((s) => s.memberId === id);
        if (found) opts.push(found);
      }
    }
    return opts;
  }, [bench, drummerId, coxswainId, state]);

  if (!event || !state || !validation) {
    return React.createElement('div', { className: 'card muted' }, '加载中…');
  }

  const drummerPerson = drummerId ? people.get(drummerId) : null;
  const coxPerson = coxswainId ? people.get(coxswainId) : null;
  const selected = event.boat.raceDivision === 'mixed';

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
        React.createElement('span', { className: 'small muted' }, online ? '实时同步中' : '重连中…'),
        React.createElement('span', { className: 'chip' }, `${attended.length} 人到场`),
        selected ? React.createElement('span', { className: 'badge w' }, `混合组（女 ≥ ${event.boat.minWomen}）`) : React.createElement('span', { className: 'badge' }, '男子组'),
      ),
      React.createElement(
        'div',
        { className: 'row' },
        React.createElement(
          'select',
          { value: event.id, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => props.onEventChange(Number(e.target.value)) },
          props.events.map((ev) => React.createElement('option', { key: ev.id, value: ev.id }, ev.name)),
        ),
        React.createElement('button', { className: 'primary', onClick: autoArrange, disabled: busy !== null }, busy === 'auto' ? '排座中…' : '⚡ 自动排座'),
        React.createElement(
          'button',
          { onClick: save, disabled: busy !== null || !dirty },
          busy === 'save' ? '发布中…' : dirty ? '✓ 发布座位' : '已发布',
        ),
        React.createElement(
          'button',
          {
            title: '切换男子组 / 混合组',
            onClick: async () => {
              const next = event.boat.raceDivision === 'mixed' ? 'men' : 'mixed';
              await api.updateEvent(event.id, { raceDivision: next });
              location.reload();
            },
          },
          event.boat.raceDivision === 'mixed' ? '切到男子组' : '切到混合组',
        ),
      ),
    ),

    React.createElement(
      'div',
      { className: 'coach-layout' },
      React.createElement(
        'div',
        null,
        React.createElement(
          'div',
          { className: 'card', style: { padding: 10 } },
          React.createElement(BoatView, {
            rows,
            people,
            editable: true,
            onDropMember: handleDrop,
            onClearSeat: handleClear,
            onToggleLeader: handleToggleLeader,
            drummer: drummerPerson,
            coxswain: coxPerson,
          }),
          React.createElement(
            'div',
            { className: 'row small muted', style: { marginTop: 8, justifyContent: 'space-between' } },
            React.createElement('span', null, '拖人上座 / 座位间互换；★ 标记领桨位；× 撤下'),
            React.createElement('span', null, dirty ? '有未发布的改动' : `已发布 · 第 ${state.planVersion} 版`),
          ),
        ),

        // 替补池
        React.createElement(
          'div',
          { className: 'card', style: { marginTop: 12 } },
          React.createElement(
            'div',
            { className: 'row between' },
            React.createElement('h3', { style: { margin: 0 } }, `替补池 / 未上船（${bench.length}）`),
            React.createElement('span', { className: 'small muted' }, '拖到船上即可安排'),
          ),
          React.createElement(
            'div',
            { className: 'pool', style: { marginTop: 8 } },
            bench.length === 0
              ? React.createElement('span', { className: 'muted small' }, '没有替补')
              : bench.map((s) =>
                  React.createElement(
                    'span',
                    {
                      key: s.memberId,
                      className: `chip${s.member.canLead ? ' leader' : ''}`,
                      draggable: true,
                      title: `${s.member.weightKg}kg · ${s.member.habitualSide === 'both' ? '两边' : s.member.habitualSide === 'L' ? '只会左' : '只会右'}`,
                      onDragStart: (e: React.DragEvent) => {
                        e.dataTransfer.setData('text/plain', String(s.memberId));
                        e.dataTransfer.effectAllowed = 'move';
                      },
                    },
                    s.member.name,
                    React.createElement('span', { className: 'small muted' }, fmtKg(s.member.weightKg)),
                    s.status === 'sub' ? React.createElement('span', { className: 'badge warn' }, '替补') : null,
                    s.member.isWoman ? React.createElement('span', { className: 'badge w' }, '女') : null,
                    s.member.habitualSide !== 'both'
                      ? React.createElement('span', { className: 'badge' }, s.member.habitualSide === 'L' ? '左' : '右')
                      : null,
                  ),
                ),
          ),
        ),
      ),

      // 右侧面板
      React.createElement(
        'div',
        { className: 'coach-side' },
        React.createElement(BalanceBar, { validation }),
        React.createElement('div', { style: { height: 12 } }),
        React.createElement(IssuesList, { validation }),
        React.createElement(
          'div',
          { className: 'card', style: { marginTop: 12 } },
          React.createElement('h3', null, '鼓手 / 舵手'),
          React.createElement(
            'div',
            { className: 'grid', style: { gap: 8 } },
            React.createElement(
              'div',
              null,
              React.createElement('label', null, '🥁 鼓手'),
              React.createElement(
                'select',
                { value: drummerId ?? '', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => { setDrummerId(e.target.value ? Number(e.target.value) : null); setDirty(true); }, style: { width: '100%' } },
                React.createElement('option', { value: '' }, '未指定'),
                crewOptions.map((x) => React.createElement('option', { key: x.memberId, value: x.memberId }, x.member.name)),
              ),
            ),
            React.createElement(
              'div',
              null,
              React.createElement('label', null, '⛵ 舵手'),
              React.createElement(
                'select',
                { value: coxswainId ?? '', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => { setCoxswainId(e.target.value ? Number(e.target.value) : null); setDirty(true); }, style: { width: '100%' } },
                React.createElement('option', { value: '' }, '未指定'),
                crewOptions.map((x) => React.createElement('option', { key: x.memberId, value: x.memberId }, x.member.name)),
              ),
            ),
          ),
        ),
        notes.length > 0
          ? React.createElement(
              'div',
              { className: 'card', style: { marginTop: 12 } },
              React.createElement('h3', null, '自动排座提示'),
              notes.map((n, i) => React.createElement('p', { key: i, className: 'small muted', style: { margin: '4px 0' } }, `· ${n}`)),
            )
          : null,
        React.createElement(
          'div',
          { className: 'card', style: { marginTop: 12 } },
          React.createElement('h3', null, '规则'),
          React.createElement('ul', { className: 'small muted', style: { margin: 0, paddingLeft: 16 } },
            React.createElement('li', null, `左右重量差 ≤ ${event.boat.weightToleranceKg}kg`),
            React.createElement('li', null, `第 ${event.boat.leaderRows} 排只放领桨`),
            React.createElement('li', null, `桨频 < ${event.boat.slowStrokeRateMax} 不排前 ${event.boat.noSlowFrontRows} 排`),
            selected ? React.createElement('li', null, `混合组女队员 ≥ ${event.boat.minWomen} 人`) : null,
            React.createElement('li', null, `身高 ≥ ${event.boat.paddleLongMinHeightCm}cm 用长桨`),
            React.createElement('li', null, '截止后报名只能当替补'),
          ),
          React.createElement(
            'div',
            { className: 'grid', style: { gridTemplateColumns: '1fr 1fr', marginTop: 10, gap: 8 } },
            React.createElement(
              'div',
              null,
              React.createElement('label', null, '差重上限 (kg)'),
              React.createElement('input', {
                type: 'number',
                defaultValue: event.boat.weightToleranceKg,
                style: { width: '100%' },
                onBlur: async (e: React.FocusEvent<HTMLInputElement>) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v !== event.boat.weightToleranceKg) {
                    await api.updateEvent(event.id, { weightToleranceKg: v });
                    location.reload();
                  }
                },
              }),
            ),
            selected
              ? React.createElement(
                  'div',
                  null,
                  React.createElement('label', null, '混合组女队员下限'),
                  React.createElement('input', {
                    type: 'number',
                    defaultValue: event.boat.minWomen,
                    style: { width: '100%' },
                    onBlur: async (e: React.FocusEvent<HTMLInputElement>) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v !== event.boat.minWomen) {
                        await api.updateEvent(event.id, { mixedMinWomen: v });
                        location.reload();
                      }
                    },
                  }),
                )
              : null,
          ),
        ),
      ),
    ),
    toast ? React.createElement('div', { className: 'toast' }, toast) : null,
  );
}
