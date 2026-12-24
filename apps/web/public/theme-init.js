// 첫 화면을 저장된 밝기로 그린다. src/lib/preferences.ts가 저장한 값을 읽는다. 디자인은 앞서 실행한 hn-boot.js가 정한다.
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
