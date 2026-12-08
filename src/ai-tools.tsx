import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { AiSettings } from '../shared/ai';
import { request, save } from './api';

export function AiSetupLink() {
  const { pathname, search } = useLocation();
  return <Link to="/settings?tab=ai" state={{ returnTo: pathname + search }}>前往配置在线 AI</Link>;
}

export function AiConfiguration() {
  const { state } = useLocation();
  const returnTo = typeof state?.returnTo === 'string' && (state.returnTo === '/' || /^\/(reading|writing|review)\//.test(state.returnTo)) ? state.returnTo : '';
  const [settings, setSettings] = useState<AiSettings>();
  const [endpoint, setEndpoint] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void request<AiSettings>('/ai/settings').then(data => {
      setSettings(data); setEndpoint(data.endpoint); setModel(data.model);
    }).catch(error => setError(error.message));
  }, []);
  async function configure(testConnection: boolean, removeKey = false) {
    setBusy(true); setMessage(''); setError('');
    try {
      setSettings(await save<AiSettings>('/ai/settings', { endpoint, model, key: removeKey ? '' : key || undefined }));
      setKey('');
      if (testConnection) await save('/ai/connection', {}, 'POST');
      setMessage(testConnection ? '在线 AI 连接成功' : '在线 AI 配置已保存');
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="surface stack" onSubmit={event => { event.preventDefault(); void configure(false); }}>
    <h2>在线 AI 服务</h2>
    <p>在服务商的 API 控制台获取访问密钥，填写该服务的 Chat Completions 地址及模型名称，再点「保存并测试连接」。</p>
    <label className="field">兼容接口地址<input required type="url" value={endpoint} placeholder="https://api.openai.com/v1/chat/completions" onChange={event => setEndpoint(event.target.value)} /></label>
    <label className="field">模型<input required value={model} onChange={event => setModel(event.target.value)} /></label>
    <label className="field">访问密钥<input type="password" autoComplete="new-password" placeholder={settings?.hasKey ? '已设置密钥' : '根据服务要求填写'} value={key} onChange={event => setKey(event.target.value)} /></label>
    <div className="actions">
      <button className="primary" disabled={busy}>保存配置</button>
      <button type="button" disabled={busy || !endpoint || !model} onClick={() => void configure(true)}>保存并测试连接</button>
      {settings?.hasKey && <button className="danger" type="button" disabled={busy} onClick={() => void configure(false, true)}>清除密钥</button>}
    </div>
    {busy && <p role="status">正在保存配置或测试连接…</p>}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    {returnTo && <div><Link className="button" to={returnTo}>返回原页面</Link></div>}
  </form>;
}

export function WritingTools({ selected }: { selected: string }) {
  const [mode, setMode] = useState<'translate' | 'ask'>('translate');
  const [direction, setDirection] = useState('中文 → 英文');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true); setError('');
    try {
      const result = await save<{ answer: string }>(`/ai/${mode}`, mode === 'translate'
        ? { text: selected, direction } : { text: selected || undefined, question }, 'POST');
      setAnswer(result.answer);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <aside className="surface stack" aria-label="写作工具">
    <h2>写作工具</h2>
    <div className="segmented" role="group" aria-label="写作工具模式">
      <button disabled={busy} aria-pressed={mode === 'translate'} onClick={() => { setMode('translate'); setAnswer(''); setError(''); }}>翻译</button>
      <button disabled={busy} aria-pressed={mode === 'ask'} onClick={() => { setMode('ask'); setAnswer(''); setError(''); }}>提问</button>
    </div>
    {selected ? <p className="manuscript">{selected}</p> : <p className="muted">可引用正文中的选段。</p>}
    <p className="muted">点击提交后，在线 AI 会收到上方选段及下面填写的信息。</p>
    {mode === 'translate' ? <label className="field">翻译方向<select value={direction} onChange={event => setDirection(event.target.value)}>
      <option>中文 → 英文</option><option>英文 → 中文</option>
    </select></label> : <label className="field">你的问题<textarea rows={3} maxLength={4000} value={question} onChange={event => setQuestion(event.target.value)} /></label>}
    <div><button className="primary" disabled={busy || (mode === 'translate' ? !selected : !question.trim())} onClick={() => void run()}>{mode === 'translate' ? '翻译选段' : '发送问题'}</button></div>
    {busy && <p role="status">正在等待在线 AI</p>}
    {answer && <div className="stack"><h3>在线 AI 回复</h3><p className="manuscript">{answer}</p></div>}
    {error && <div className="stack"><p role="alert">{error}</p><AiSetupLink /></div>}
  </aside>;
}
