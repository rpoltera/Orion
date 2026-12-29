import React, { useState } from 'react';
import { Check, Download } from 'lucide-react';
import useDownloads from '../hooks/useDownloads';

const WORDS = { waiting: () => 'WAITING', preparing: ({ percent }) => `GETTING READY ${percent}%`, ready: () => 'DOWNLOADING', loading: ({ percent }) => `DOWNLOADING ${percent}%`, got: () => 'DOWNLOADED', failed: () => 'TRY AGAIN' };

/** Keeps a title on this phone or computer. Only in Orion's apps, and only for people an admin allows it to. */
export default function DownloadButton({ item }) {
  const { allowed, of, add } = useDownloads();
  const [problem, setProblem] = useState('');
  if (!allowed || !item?.filePath) return null;
  const title = of(item.id), again = !title || title.state === 'failed';
  const start = () => { setProblem(''); add(item.id).catch(error => setProblem(error.message)); };
  return (
    <>
      <button type="button" onClick={start} disabled={!again} title={title?.problem || 'Watch it without internet'}
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 22px', backdropFilter: 'blur(8px)', borderRadius: 6, cursor: again ? 'pointer' : 'default', fontSize: 14, fontWeight: 600, color: 'white', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)' }}>
        {title?.state === 'got' ? <Check size={16} /> : <Download size={16} />} {title ? WORDS[title.state](title) : 'DOWNLOAD'}
      </button>
      {problem && <span role="alert" style={{ flexBasis: '100%', color: '#fca5a5', fontSize: 13 }}>{problem}</span>}
    </>
  );
}
