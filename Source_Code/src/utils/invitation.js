/** The invitation this page was opened with. It stands behind the #, so it never reaches a server's log. */
const LINK = /^#invite=([a-f0-9]{64})$/;

export const invited = () => window.location.hash.match(LINK)?.[1] || '';
export const forgetInvitation = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
