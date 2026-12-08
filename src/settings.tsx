import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, Palette, Radio, Sparkles } from 'lucide-react';
import { AiConfiguration } from './ai-tools';
import { Subscriptions } from './frontier';
import { BackupSettings } from './backup';
import { currentTheme, saveTheme, themes, type Theme } from './theme';

function Appearance() {
  const [selected, setSelected] = useState(currentTheme);
  const [error, setError] = useState('');

  function change(theme: Theme) {
    setSelected(theme);
    setError('');
    try {
      saveTheme(theme);
    } catch {
      setError('浏览器阻止了保存。本次仍可使用所选主题。');
    }
  }

  return <section className="surface stack">
    <h2>外观</h2>
    <fieldset className="theme-picker">
      <legend>主题色</legend>
      <div className="theme-options">
        {themes.map(({ id, label }) => <label className="theme-option" key={id}>
          <span className="theme-swatch" data-swatch={id} aria-hidden="true" />
          <span className="theme-choice">
            <input name="theme" type="radio" value={id} checked={id === selected} onChange={() => change(id)} />
            {label}
          </span>
        </label>)}
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function Settings() {
  const [params, setParams] = useSearchParams();
  const tabs = [
    { id: 'subscriptions', label: '订阅', Icon: Radio },
    { id: 'ai', label: '在线 AI', Icon: Sparkles },
    { id: 'backup', label: '备份与导出', Icon: Archive },
    { id: 'appearance', label: '外观', Icon: Palette },
  ];
  const active = tabs.find(({ id }) => id === params.get('tab'))?.id ?? 'subscriptions';
  return <>
    <h1>数据与设置</h1>
    <div className="segmented" role="group" aria-label="设置分类">{tabs.map(({ id, label, Icon }) =>
      <button key={id} aria-pressed={id === active} onClick={() => setParams({ tab: id })}><Icon size={16} aria-hidden="true" />{label}</button>)}</div>
    {active === 'appearance' && <Appearance />}
    {active === 'ai' && <AiConfiguration />}
    {active === 'subscriptions' && <Subscriptions />}
    {active === 'backup' && <BackupSettings />}
  </>;
}
