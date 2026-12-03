import React from 'react';
import type { EventInfo, PlanState } from '../../shared/types.js';
import { api, fmtTime, timeLeft } from '../lib.js';

export function HomePage(props: { events: EventInfo[]; plans: Record<number, PlanState | null>; onEventChange: (id: number) => void }) {
  const { events, plans } = props;
  return React.createElement(
    'div',
    { className: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))' } },
    events.map((ev) => {
      const plan = plans[ev.id];
      const v = plan?.validation;
      const late = Date.now() > new Date(ev.signupDeadline).getTime();
      return React.createElement(
        'div',
        { className: 'card', key: ev.id },
        React.createElement(
          'div',
          { className: 'row between' },
          React.createElement('h2', { style: { margin: 0 } }, ev.name),
          React.createElement('span', { className: `badge ${late ? 'warn' : 'ok'}` }, late ? '已截止' : timeLeft(ev.signupDeadline)),
        ),
        React.createElement(
          'div',
          { className: 'small muted', style: { margin: '6px 0 12px' } },
          `${ev.location} · ${fmtTime(ev.startAt)} · ${ev.boat.raceDivision === 'mixed' ? `混合组（女≥${ev.boat.minWomen}）` : '男子组'}`,
        ),
        v
          ? React.createElement(
              'div',
              null,
              React.createElement(
                'div',
                { className: 'row between', style: { marginBottom: 6 } },
                React.createElement('span', { className: 'small muted' }, '左右重量差'),
                React.createElement('span', { className: `badge ${v.weightDiffKg <= v.toleranceKg ? 'ok' : 'bad'}` }, `${v.weightDiffKg}kg / 上限 ${v.toleranceKg}kg`),
              ),
              React.createElement(
                'div',
                { className: 'row small' },
                React.createElement('span', { className: 'chip' }, `桨手 ${v.paddlerCount}/20`),
                React.createElement('span', { className: 'chip' }, `第 ${plan.planVersion} 版`),
                v.womenRequired > 0 ? React.createElement('span', { className: 'chip' }, `女 ${v.womenCount}/${v.womenRequired}`) : null,
              ),
            )
          : React.createElement('div', { className: 'muted small' }, '尚未排座'),
        React.createElement('div', { className: 'sep' }),
        React.createElement(
          'div',
          { className: 'row' },
          React.createElement('a', { className: 'btn', href: `/signup?id=${ev.id}` }, '报名'),
          React.createElement('a', { className: 'btn', href: `/coach?id=${ev.id}` }, '排座'),
          React.createElement('a', { className: 'btn', href: `/board?id=${ev.id}` }, '公示'),
        ),
      );
    }),
  );
}
