import React from 'react';
import type { PlanRow, Side, SeatValidation } from '../shared/types.js';
import { fmt, fmtKg } from './lib.js';

export interface SeatPerson {
  id: number;
  name: string;
  weightKg: number;
  heightCm: number;
  paddle: 'long' | 'short';
  isLeader: boolean;
  isWoman: boolean;
  eligible: boolean;
  strokeRate: number;
  habitualSide: 'L' | 'R' | 'both';
}

interface BoatViewProps {
  rows: PlanRow[];
  people: Map<number, SeatPerson>;
  editable?: boolean;
  onDropMember?: (memberId: number, seatNo: number, side: Side) => void;
  onClearSeat?: (seatNo: number, side: Side) => void;
  onToggleLeader?: (seatNo: number, side: Side) => void;
  highlightMemberId?: number | null;
  drummer?: SeatPerson | null;
  coxswain?: SeatPerson | null;
}

function paddleLabel(p: 'long' | 'short'): string {
  return p === 'long' ? '长桨' : '短桨';
}

export function BoatView(props: BoatViewProps) {
  const { rows, people, editable } = props;
  const [dragOver, setDragOver] = React.useState<string | null>(null);

  const seatProps = (seatNo: number, side: Side) => ({
    onDragOver: editable
      ? (e: React.DragEvent) => {
          if (e.dataTransfer.types.includes('text/plain')) {
            e.preventDefault();
            setDragOver(`${seatNo}-${side}`);
          }
        }
      : undefined,
    onDragLeave: editable ? () => setDragOver(null) : undefined,
    onDrop: editable
      ? (e: React.DragEvent) => {
          e.preventDefault();
          setDragOver(null);
          const id = Number(e.dataTransfer.getData('text/plain'));
          if (Number.isFinite(id) && id > 0) props.onDropMember?.(id, seatNo, side);
        }
      : undefined,
  });

  const renderSeat = (seatNo: number, side: Side) => {
    const row = rows[seatNo - 1]!;
    const memberId = side === 'L' ? row.leftMemberId : row.rightMemberId;
    const isLeaderSeat = side === 'L' ? row.leftIsLeader : row.rightIsLeader;
    const person = memberId !== null ? people.get(memberId) : undefined;
    const classes = ['seat', side];
    if (person) classes.push('filled');
    if (dragOver === `${seatNo}-${side}`) classes.push('drop-target');
    const hl = props.highlightMemberId !== null && memberId === props.highlightMemberId;
    return React.createElement(
      'div',
      {
        className: classes.join(' '),
        style: hl ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined,
        ...seatProps(seatNo, side),
      },
      person
        ? React.createElement(
            React.Fragment,
            null,
            React.createElement('div', { className: 'nm' }, person.name),
            React.createElement(
              'div',
              { className: 'meta' },
              React.createElement('span', { className: 'mono' }, fmtKg(person.weightKg)),
              React.createElement('span', null, paddleLabel(person.paddle)),
              person.isLeader ? React.createElement('span', { className: 'badge lead' }, '领桨') : null,
              person.isWoman ? React.createElement('span', { className: 'badge w' }, '女') : null,
              isLeaderSeat && !person.isLeader ? React.createElement('span', { className: 'badge warn' }, '领桨位') : null,
              !person.eligible ? React.createElement('span', { className: 'badge bad' }, '替补') : null,
            ),
            editable && props.onClearSeat
              ? React.createElement(
                  'span',
                  {
                    className: 'x',
                    title: '撤下',
                    onClick: (e: React.MouseEvent) => {
                      e.stopPropagation();
                      props.onClearSeat?.(seatNo, side);
                    },
                  },
                  '×',
                )
              : null,
            editable && props.onToggleLeader
              ? React.createElement(
                  'span',
                  {
                    className: 'x leader-mark',
                    style: isLeaderSeat
                      ? { top: 'auto', bottom: 2, color: 'var(--accent)', opacity: 1 }
                      : { top: 'auto', bottom: 2, color: 'var(--muted)', opacity: 0.3 },
                    title: isLeaderSeat ? '取消领桨位' : '标记为领桨位',
                    onClick: (e: React.MouseEvent) => {
                      e.stopPropagation();
                      props.onToggleLeader?.(seatNo, side);
                    },
                  },
                  '★',
                )
              : null,
          )
        : React.createElement(
            React.Fragment,
            null,
            React.createElement('span', { className: 'muted small' }, '空位'),
            isLeaderSeat ? React.createElement('span', { className: 'badge warn small' }, '领桨位') : null,
          ),
    );
  };

  return React.createElement(
    'div',
    { className: 'boat' },
    React.createElement('div', { className: 'bow' }, '◀ 船 头'),
    React.createElement(
      'div',
      { className: 'seat-list' },
      rows.map((r) =>
        React.createElement(
          'div',
          { className: 'seat-row', key: `L${r.seatNo}` },
          React.createElement('span', { className: 'no' }, String(r.seatNo)),
          renderSeat(r.seatNo, 'L'),
          React.createElement('span', { className: 'no' }, ''),
        ),
      ),
    ),
    React.createElement(
      'div',
      { className: 'center-col' },
      React.createElement('div', { className: 'side-label' }, '龙 脊'),
      props.drummer
        ? React.createElement(
            'div',
            { className: 'chip', title: '鼓手' },
            '🥁 ',
            props.drummer.name,
          )
        : React.createElement('div', { className: 'chip muted' }, '🥁 鼓手待定'),
      props.coxswain
        ? React.createElement('div', { className: 'chip', title: '舵手' }, '⛵ ', props.coxswain.name)
        : React.createElement('div', { className: 'chip muted' }, '⛵ 舵手待定'),
      React.createElement('div', { className: 'side-label' }, '1 → 10'),
    ),
    React.createElement(
      'div',
      { className: 'seat-list' },
      rows.map((r) =>
        React.createElement(
          'div',
          { className: 'seat-row', key: `R${r.seatNo}` },
          React.createElement('span', { className: 'no' }, ''),
          renderSeat(r.seatNo, 'R'),
          React.createElement('span', { className: 'no' }, String(r.seatNo)),
        ),
      ),
    ),
    React.createElement('div', { className: 'stern' }, '船 尾 ▶'),
  );
}

export function BalanceBar({ validation }: { validation: SeatValidation }) {
  const left = validation.leftWeightKg;
  const right = validation.rightWeightKg;
  const max = Math.max(left, right, 1);
  const ok = validation.weightDiffKg <= validation.toleranceKg;
  return React.createElement(
    'div',
    { className: 'card', style: { minWidth: 200 } },
    React.createElement('h3', null, '左右平衡'),
    React.createElement(
      'div',
      { className: 'row between' },
      React.createElement(
        'div',
        null,
        React.createElement('div', { className: 'small muted' }, '左舷'),
        React.createElement('div', { className: 'big mono', style: { color: 'var(--left)' } }, `${fmt(left)}kg`),
      ),
      React.createElement(
        'div',
        { style: { textAlign: 'right' } },
        React.createElement('div', { className: 'small muted' }, '右舷'),
        React.createElement('div', { className: 'big mono', style: { color: 'var(--right)' } }, `${fmt(right)}kg`),
      ),
    ),
    React.createElement(
      'div',
      { style: { margin: '8px 0' } },
      React.createElement(
        'div',
        { className: 'mini-bar' },
        React.createElement('div', { style: { width: `${(left / max) * 100}%`, background: 'var(--left)' } }),
      ),
      React.createElement(
        'div',
        { className: 'mini-bar', style: { marginTop: 4 } },
        React.createElement('div', { style: { width: `${(right / max) * 100}%`, background: 'var(--right)' } }),
      ),
    ),
    React.createElement(
      'div',
      { className: 'row between' },
      React.createElement('span', { className: 'small muted' }, `上限 ${validation.toleranceKg}kg`),
      React.createElement(
        'span',
        { className: `badge ${ok ? 'ok' : 'bad'}` },
        ok ? `差 ${validation.weightDiffKg}kg ✓` : `差 ${validation.weightDiffKg}kg ✗`,
      ),
    ),
  );
}

export function IssuesList({ validation }: { validation: SeatValidation }) {
  const errors = validation.issues.filter((i) => i.severity === 'error');
  const warns = validation.issues.filter((i) => i.severity === 'warning');
  return React.createElement(
    'div',
    { className: 'card' },
    React.createElement(
      'div',
      { className: 'row between', style: { marginBottom: 8 } },
      React.createElement('h3', { style: { margin: 0 } }, '规则检查'),
      React.createElement(
        'span',
        { className: `badge ${validation.ok ? 'ok' : 'bad'}` },
        validation.ok ? '全部合规' : `${errors.length} 项不合规`,
      ),
    ),
    React.createElement(
      'div',
      { className: 'row small', style: { marginBottom: 8 } },
      React.createElement('span', { className: 'chip' }, `桨手 ${validation.paddlerCount}/20`),
      React.createElement('span', { className: 'chip' }, `空位 ${validation.emptySeats}`),
      validation.womenRequired > 0
        ? React.createElement(
            'span',
            { className: `chip ${validation.womenCount >= validation.womenRequired ? '' : 'err'}` },
            `女队员 ${validation.womenCount}/${validation.womenRequired}`,
          )
        : null,
    ),
    errors.length === 0 && warns.length === 0
      ? React.createElement('div', { className: 'muted small' }, '没有发现问题。')
      : React.createElement(
          'ul',
          { style: { margin: 0, paddingLeft: 18 } },
          errors.map((e, i) =>
            React.createElement('li', { key: `e${i}`, style: { color: 'var(--danger)' } }, e.message),
          ),
          warns.map((w, i) =>
            React.createElement('li', { key: `w${i}`, style: { color: 'var(--warn)' } }, w.message),
          ),
        ),
  );
}
