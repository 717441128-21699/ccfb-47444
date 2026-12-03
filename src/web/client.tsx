import React from 'react';
import { createRoot } from 'react-dom/client';
import type { EventInfo, Member, PlanState, Signup } from '../shared/types.js';
import { api } from './lib.js';
import { SignupPage } from './pages/signup.js';
import { CoachPage } from './pages/coach.js';
import { BoardPage } from './pages/board.js';
import { HomePage } from './pages/home.js';

function pageName(): 'home' | 'signup' | 'coach' | 'board' {
  const p = location.pathname.replace(/\/$/, '');
  if (p === '/signup') return 'signup';
  if (p === '/coach') return 'coach';
  if (p === '/board') return 'board';
  return 'home';
}

function queryEventId(fallback: number): number {
  const v = new URLSearchParams(location.search).get('id');
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function App() {
  const page = pageName();
  const [events, setEvents] = React.useState<EventInfo[] | null>(null);
  const [members, setMembers] = React.useState<Member[]>([]);
  const [eventId, setEventId] = React.useState<number>(0);
  const [signups, setSignups] = React.useState<Signup[]>([]);
  const [plans, setPlans] = React.useState<Record<number, PlanState | null>>({});
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    Promise.all([api.events(), api.members(), api.events().then((evs) => Promise.all(evs.map((e) => api.plan(e.id).catch(() => null))))])
      .then(([evs, mems, allPlans]) => {
        setEvents(evs);
        setMembers(mems);
        const chosen = queryEventId(evs[0]?.id ?? 0);
        setEventId(chosen);
        const map: Record<number, PlanState | null> = {};
        evs.forEach((e, i) => {
          map[e.id] = allPlans[i] ?? null;
        });
        setPlans(map);
      })
      .catch((e) => setError(String(e)));
  }, []);

  React.useEffect(() => {
    if (!eventId) return;
    api.signups(eventId).then(setSignups).catch(() => setSignups([]));
    const url = new URL(location.href);
    const id = url.searchParams.get('id');
    if (id !== String(eventId)) {
      url.searchParams.set('id', String(eventId));
      history.replaceState(null, '', url.toString());
    }
  }, [eventId]);

  if (error) {
    return React.createElement('div', { className: 'card err' }, `加载失败：${error}`);
  }
  if (!events || !eventId) {
    return React.createElement('div', { className: 'card muted' }, '加载中…');
  }

  const onEventChange = (id: number) => {
    // 刷新 events 顺序不变；跳转同一页面带 id
    const base = page === 'home' ? '/' : page === 'signup' ? '/signup' : page === 'coach' ? '/coach' : '/board';
    if (page === 'home') {
      setEventId(id);
    } else {
      location.href = `${base}?id=${id}`;
    }
  };

  if (page === 'signup') {
    return React.createElement(SignupPage, { events, members, eventId, initialSignups: signups, onEventChange });
  }
  if (page === 'coach') {
    return React.createElement(CoachPage, { events, eventId, onEventChange });
  }
  if (page === 'board') {
    return React.createElement(BoardPage, { events, eventId, onEventChange });
  }
  return React.createElement(HomePage, { events, plans, onEventChange });
}

const el = document.getElementById('root');
if (el) createRoot(el).render(React.createElement(App));
