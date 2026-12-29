import React from 'react';
import Notice from './Notice';
import RequestList, { requestActions } from './RequestList';
import SignInList, { settleSignIn } from './SignInList';
import useOrionList from '../hooks/useOrionList';

/** What an admin still has to look at: sign-ins on new devices and unanswered requests. */
export default function WaitingForYou() {
  const safety = useOrionList('/sign-in-safety'), asked = useOrionList('/requests');
  const signIns = (safety.state?.signIns || []).filter(({ waits }) => waits), requests = (asked.state?.requests || []).filter(({ state, problem }) => state === 'asked' || (state === 'coming' && problem));
  const isRead = safety.state && asked.state;
  return <>
    <Notice notice={safety.notice} onClose={safety.closeNotice} />
    <Notice notice={asked.notice} onClose={asked.closeNotice} />
    <SignInList signIns={signIns} isAdmin busy={safety.busy} onSettle={settleSignIn(safety.change)} />
    <RequestList requests={requests} isAdmin busy={asked.busy} {...requestActions(asked.change)} />
    {isRead && !signIns.length && !requests.length && <p className="watch-hint">Nothing. New requests and sign-ins on new devices show up here.</p>}
  </>;
}
