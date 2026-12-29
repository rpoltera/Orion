import React, { useEffect, useState } from 'react';
import { ArrowUpCircle, PlusCircle, Clapperboard, Globe, KeyRound, Lock, Download, Mail, MoonStar, Newspaper, PartyPopper, Play, Send, ShieldCheck, Subtitles, Tv2, Users } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import NowWatching from '../components/NowWatching';
import WaitingForYou from '../components/WaitingForYou';
import useUpdates from '../hooks/useUpdates';
import sendJson from '../utils/sendJson';
import './DashboardPage.css';

const counted = (list, one, many = `${one}s`) => `${list.length || 'No'} ${list.length === 1 ? one : many}`;

/** What an admin can set up: where it is, and in words how it stands, from what the server answered (nothing yet: the plain words). */
const TOOLS = [
  { page: 'users:times', Icon: MoonStar, name: 'Bedtimes and daily limits', about: 'When a TV or a kid may not play, or how long a day',
    stands: ({ times }) => times && `${counted(times.rules.filter(rule => rule.on), 'rule')} on` },
  { page: 'users:times', Icon: Lock, name: 'PIN to leave a kid’s profile', about: 'Kids can’t switch to somebody else', stands: ({ times }) => times && (times.hasPin ? 'On' : 'Off') },
  { page: 'users:invite', Icon: Mail, name: 'Invite somebody', about: 'A link by email or text; they choose their own password',
    stands: ({ invited }) => invited && `${counted(invited.invitations, 'open invitation')}` },
  { page: 'users', Icon: Users, name: 'Users', about: 'Who may watch which movies, shows and channels', stands: ({ people }) => people && counted(people.users, 'user') },
  { page: 'users:passwords', Icon: KeyRound, name: 'Passwords', about: 'Reset links by email or text, or set by you' },
  { page: 'requests', Icon: PlusCircle, name: 'Requests', about: 'Movies and shows people ask for', stands: ({ asked }) => asked && `${counted(asked.requests.filter(({ state }) => state === 'asked'), 'open request')}` },
  { page: 'settings:requestlinks', Icon: Send, name: 'Radarr and Sonarr', about: 'Requests you say yes to are passed on to them', stands: ({ links }) => links?.movie && (['movie', 'tv'].filter(type => links[type].isReady).map(type => (type === 'tv' ? 'Sonarr' : 'Radarr')).join(' and ') || 'Not set up') },
  { page: 'safety', Icon: ShieldCheck, name: 'Sign-in safety', about: 'Two-step sign-in, and who signed in on which device', stands: ({ safety }) => safety && `Yours is ${safety.on ? 'on' : 'off'}` },
  { page: 'settings:extras', Icon: Clapperboard, name: 'Trailers and pre-rolls', about: 'What plays before a movie or a show' },
  { page: 'settings:playback', Icon: Play, name: 'Direct play and quality', about: 'Send files as they are, or convert them' },
  { page: 'settings:subtitles', Icon: Subtitles, name: 'Subtitles', about: 'Gets missing ones in your language by itself' },
  { page: 'users:letter', Icon: Newspaper, name: 'Weekly email', about: 'What is new, to everybody with an email address', stands: ({ letter }) => letter && (letter.on ? 'On' : 'Off') },
  { page: 'users:downloads', Icon: Download, name: 'Downloads', about: 'Who may take titles along, how many and which' },
  { page: 'streamforge', Icon: Tv2, name: 'Channel Builder', about: 'Your own channels, with schedules and commercials' },
  { page: 'settings:outside', Icon: Globe, name: 'Outside access', about: 'Whether Orion can be reached away from home, and why not' },
  { page: 'year', Icon: PartyPopper, name: 'Your year', about: 'What you watched this year, month by month' },
  { page: 'updates', Icon: ArrowUpCircle, name: 'Updates', about: 'What is new, and how to get it', stands: ({ news }) => news && (news.isNew ? 'Update available' : 'Up to date') },
];
const ASKED = { times: '/watch-times', invited: '/invitations', people: '/users', asked: '/requests', links: '/request-links', safety: '/sign-in-safety', letter: '/news-letter' };

/** The admin's first page: who is signed in and watching, and the way to everything that can be set up. */
export default function DashboardPage() {
  const { setActiveSection } = useApp();
  const { news } = useUpdates();
  const [known, setKnown] = useState({});
  useEffect(() => {
    for (const [name, path] of Object.entries(ASKED)) sendJson(path, 'GET').then(answer => setKnown(now => ({ ...now, [name]: answer }))).catch(() => {});      // the button works without its words
  }, []);

  return (
    <div className="page dashboard">
      <div className="page-header">
        <div className="page-title">Admin page</div>
        <div className="page-subtitle">Who is watching, and everything you can set up</div>
      </div>
      <section aria-labelledby="dashboard-now">
        <h2 id="dashboard-now">Watching now</h2>
        <NowWatching />
      </section>
      <section aria-labelledby="dashboard-waiting">
        <h2 id="dashboard-waiting">Waiting for you</h2>
        <WaitingForYou />
      </section>
      <section aria-labelledby="dashboard-tools">
        <h2 id="dashboard-tools">Set up</h2>
        <div className="dashboard-tools">
          {TOOLS.map(({ page, Icon, name, about, stands }) => {
            const words = stands?.({ ...known, news });
            return (
              <button type="button" key={name} onClick={() => setActiveSection(page)}>
                <Icon size={20} /><b>{name}</b><span>{about}</span>{words && <em>{words}</em>}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
