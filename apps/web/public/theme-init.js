// 첫 화면을 저장된 모드로 그린다. src/lib/preferences.ts(밝기)와 공통 디자인(레이아웃)이 저장한 값을 읽는다.
(function () {
  let theme;
  let design;
  try {
    design = localStorage.getItem('itoc.design');
    theme = JSON.parse(localStorage.getItem('itoc.preferences')).theme;
  } catch {
    // 저장된 값이 없거나 읽을 수 없으면 시스템 설정과 기본 레이아웃을 따른다.
  }
  const dark =
    theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.design = design === 'classic' ? 'classic' : 'ember';
})();
