import React from 'react';
import useUpdates from '../hooks/useUpdates';
import './OutsideAccess.css';

/** Settings > Updates: whether a newer Orion is on GitHub, what is new in it, and how this one gets it. */
export default function Updates() {
  const { news, failure, checking, check } = useUpdates();
  const isNew = Boolean(news?.isNew);
  return (
    <section className="outside" style={{ '--outside': isNew ? '#60a5fa' : '#34d399' }}>
      <h2>Updates</h2>
      {news && (
        <div className="outside-answer" role="status">
          <span aria-hidden="true">{isNew ? '↑' : '✓'}</span>
          <div>
            <strong>{isNew ? `Orion ${news.latest} is available` : news.checkedAt ? 'Orion is up to date' : 'Not checked yet'}</strong>
            <p>This Orion is version {news.version}.{news.checkedAt && ` Last checked ${new Date(news.checkedAt).toLocaleString()}.`}</p>
          </div>
        </div>
      )}
      {failure && <p role="alert" className="outside-failure">{failure}</p>}
      <div className="outside-buttons">
        <button type="button" className="btn btn-secondary btn-sm" disabled={checking} onClick={check}>{checking ? 'Checking…' : 'Check now'}</button>
      </div>
      {isNew && (
        <div className="outside-trouble">
          {news.changes.length > 0 && <><h3>What is new</h3><ul>{news.changes.map(({ version, text }) => <li key={version + text}>{text}</li>)}</ul></>}
          <h3>How to update</h3>
          <p>{news.steps.text}</p>
          {news.steps.command && <code className="outside-command">{news.steps.command}</code>}
          {news.steps.link && <p><a href={news.steps.link} target="_blank" rel="noreferrer">{news.steps.link}</a></p>}
          <p>Your library, accounts and settings stay. Orion restarts, so pick a moment when nobody is watching.</p>
        </div>
      )}
      <p className="outside-note">Orion looks on GitHub once a day and tells administrators only. It sends nothing about you and never installs anything by itself.</p>
    </section>
  );
}

export function OwnVersion() {
  const { news } = useUpdates();
  return news ? `Version ${news.version}` : '';
}
