import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, Languages, Palette, Radio, Sparkles } from 'lucide-react';
import { AiConfiguration } from './ai-tools';
import { Subscriptions } from './frontier';
import { BackupSettings } from './backup';
import { currentTheme, saveTheme, themes, type Theme } from './theme';
import { useLanguage } from './language';

function Appearance() {
  const { t, translate } = useLanguage();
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
    <h2>{t('外观')}</h2>
    <fieldset className="theme-picker">
      <legend>{t('主题色')}</legend>
      <div className="theme-options">
        {themes.map(({ id, label }) => <label className="theme-option" key={id}>
          <span className="theme-swatch" data-swatch={id} aria-hidden="true" />
          <span className="theme-choice">
            <input name="theme" type="radio" value={id} checked={id === selected} onChange={() => change(id)} />
            {t(label)}
          </span>
        </label>)}
      </div>
    </fieldset>
    {error && <p role="alert">{translate(error)}</p>}
  </section>;
}

export function Settings() {
  const { language, changeLanguage, storageError, t } = useLanguage();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { id: 'subscriptions', label: '订阅', Icon: Radio },
    { id: 'ai', label: '在线 AI', Icon: Sparkles },
    { id: 'backup', label: '备份与导出', Icon: Archive },
    { id: 'appearance', label: '外观', Icon: Palette },
  ] as const;
  const active = tabs.find(({ id }) => id === params.get('tab'))?.id ?? 'subscriptions';
  return <>
    <div className="between">
      <h1>{t('数据与设置')}</h1>
      <label className="language-picker">
        <Languages size={18} aria-hidden="true" />
        {t('界面语言')}
        <select value={language} onChange={event => changeLanguage(event.target.value === 'zh-CN' ? 'zh-CN' : 'en')}>
          <option value="en" lang="en">English</option>
          <option value="zh-CN" lang="zh-CN">简体中文</option>
        </select>
      </label>
    </div>
    {storageError && <p role="alert">{t('无法保存语言偏好，本次仍可使用所选语言。')}</p>}
    <div className="segmented" role="group" aria-label={t('设置分类')}>{tabs.map(({ id, label, Icon }) =>
      <button key={id} aria-pressed={id === active} onClick={() => setParams({ tab: id })}><Icon size={16} aria-hidden="true" />{t(label)}</button>)}</div>
    {active === 'appearance' && <Appearance />}
    {active === 'ai' && <AiConfiguration />}
    {active === 'subscriptions' && <Subscriptions />}
    {active === 'backup' && <BackupSettings />}
  </>;
}
