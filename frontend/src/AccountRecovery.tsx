import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function AccountRecovery({api,mode,onClose}:{api:Api;mode:'recover'|'verify'|'reset';onClose:()=>void}){
  const [email,setEmail]=React.useState(''),[password,setPassword]=React.useState(''),[purpose,setPurpose]=React.useState<'RESET'|'VERIFY'>('RESET');
  const [message,setMessage]=React.useState(''),[busy,setBusy]=React.useState(false);
  const token=React.useRef(new URLSearchParams(window.location.hash.slice(1)).get('token')||'');
  async function submit(e:React.FormEvent){
    e.preventDefault();setBusy(true);setMessage('');
    try{
      if(mode==='recover'){
        const r=await api('/api/account/recover',{method:'POST',body:JSON.stringify({email,purpose})});setMessage(r.message);
      }else{
        await api('/api/account/complete',{method:'POST',body:JSON.stringify({token:token.current,purpose:mode==='verify'?'VERIFY':'RESET',...(mode==='reset'?{password}:{})})});
        setMessage(mode==='verify'?'Email verified. You can now sign in.':'Password updated. Sign in again.');
        window.history.replaceState(null,'',window.location.pathname+window.location.search);
      }
    }catch(e){setMessage(e instanceof Error?e.message:'Request failed');}finally{setBusy(false);}
  }
  return <div className="overlay"><div className="auth-card" role="dialog" aria-modal="true" aria-label="Account recovery">
    <button className="close" aria-label="Close" onClick={onClose}>×</button>
    <h2>{mode==='recover'?'Account recovery':mode==='verify'?'Verify email':'Reset password'}</h2>
    <form onSubmit={e=>void submit(e)}>
      {mode==='recover'&&<><label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label>Request<select value={purpose} onChange={e=>setPurpose(e.target.value as 'RESET'|'VERIFY')}>
          <option value="RESET">Reset password</option><option value="VERIFY">Resend verification</option></select></label></>}
      {mode==='reset'&&<label>New password<input type="password" minLength={10} maxLength={72} required autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
      <button className="primary full" disabled={busy}>{mode==='recover'?'Send email':mode==='verify'?'Verify email':'Update password'}</button>
    </form>{message&&<p role="status">{message}</p>}
    <button className="outline" onClick={onClose}>Back to sign in</button>
  </div></div>;
}
