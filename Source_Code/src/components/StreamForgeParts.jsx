import React, { useCallback, useState } from 'react';
import { X } from 'lucide-react';

/** What the pages about the owner's own channels share. */

export function Toast({ msg, type }) {
  if (!msg) return null;
  return <div style={{ position:'fixed',bottom:24,right:24,zIndex:9999,padding:'12px 20px',borderRadius:'var(--radius-lg)',background:type==='error'?'#ef4444':'#10b981',color:'white',fontWeight:600,fontSize:13,boxShadow:'0 4px 20px rgba(0,0,0,0.4)' }}>{msg}</div>;
}

export function Modal({ open, onClose, title, children, width=520 }) {
  if (!open) return null;
  return (
    <div style={{ position:'fixed',inset:0,zIndex:1000,background:'rgba(0,0,0,0.7)',display:'flex',alignItems:'center',justifyContent:'center',padding:24 }} onClick={onClose}>
      <div style={{ background:'var(--bg-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',width:'100%',maxWidth:width,maxHeight:'90vh',overflowY:'auto',boxShadow:'0 20px 60px rgba(0,0,0,0.6)' }} onClick={e=>e.stopPropagation()}>
        <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',padding:'18px 24px',borderBottom:'1px solid var(--border)' }}>
          <div style={{ fontWeight:700,fontSize:16 }}>{title}</div>
          <button onClick={onClose} style={{ background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:4 }}><X size={18}/></button>
        </div>
        <div style={{ padding:24 }}>{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <div style={{ marginBottom:16 }}>
      <label style={{ display:'block',fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,textTransform:'uppercase',marginBottom:6 }}>{label}</label>
      {children}
      {hint && <div style={{ fontSize:11,color:'var(--text-muted)',marginTop:4 }}>{hint}</div>}
    </div>
  );
}

export const inp = { width:'100%',padding:'9px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:13,outline:'none',boxSizing:'border-box' };

export function useToast() {
  const [toast, setToast] = useState(null);
  const notify = useCallback((msg, err=false) => { setToast({msg,type:err?'error':'success'}); setTimeout(()=>setToast(null),3500); }, []);
  return [toast, notify];
}
