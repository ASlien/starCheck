/* 首帧主题、语言与标题初始化：在 React 挂载前按设备级设置（sc.v1.settings）恢复主题、html[lang] 与 document.title，避免闪烁。
 * 仅读取明文设置里的 theme / locale 字段；失败时保持 index.html 的 data-theme="dark" lang="zh-CN" 与中文标题默认值。 */
(function () {
  try {
    var themes = ['dark', 'light', 'system', 'nebula', 'aurora', 'solar'];
    var locales = ['zh-CN', 'en-US'];
    var titles = { 'zh-CN': 'starCheck · 观星台', 'en-US': 'starCheck · Star Observatory' };
    var theme = 'dark';
    var locale = 'zh-CN';
    var raw = window.localStorage.getItem('sc.v1.settings');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed) {
        if (themes.indexOf(parsed.theme) !== -1) theme = parsed.theme;
        if (locales.indexOf(parsed.locale) !== -1) locale = parsed.locale;
      }
    }
    var resolved = theme;
    if (theme === 'system') {
      resolved =
        window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    var root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.style.colorScheme =
      resolved === 'dark' || resolved === 'nebula' || resolved === 'aurora' ? 'dark' : 'light';
    root.setAttribute('lang', locale);
    document.title = titles[locale] || titles['zh-CN'];
  } catch (e) {
    /* 保持默认深色与简体中文 */
  }
})();
