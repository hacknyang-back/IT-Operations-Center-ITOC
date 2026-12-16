// src/lib/preferences.ts가 저장한 값을 읽는다.
(function () {
  let theme;
  try {
    theme = JSON.parse(localStorage.getItem('itoc.preferences')).theme;
  } catch {
    // 저장된 값이 없거나 읽을 수 없으면 시스템 설정을 따른다.
  }
  const dark =
    theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
