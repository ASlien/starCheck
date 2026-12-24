/* 首帧主题初始化：在 React 挂载前按设备级设置（sc.v1.settings）恢复主题，避免白/黑闪烁。
 * 仅读取明文设置里的 theme 字段；失败时保持 index.html 的 data-theme="dark" 默认值。 */
(function () {
  try {
    var theme = 'dark';
    var raw = window.localStorage.getItem('sc.v1.settings');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && (parsed.theme === 'dark' || parsed.theme === 'light' || parsed.theme === 'system')) {
        theme = parsed.theme;
      }
    }
    var resolved = theme;
    if (theme === 'system') {
      resolved =
        window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved;
  } catch (e) {
    /* 保持默认深色 */
  }
})();
