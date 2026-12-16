import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enCommon from './en/common.json';
import enAuth from './en/auth.json';
import koCommon from './ko/common.json';
import koAuth from './ko/auth.json';

const ko = { common: koCommon, auth: koAuth };
// 한국어 파일의 키가 기준이다. 영어에 빠진 키가 있으면 타입 오류가 난다.
const en: typeof ko = { common: enCommon, auth: enAuth };

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: typeof ko;
  }
}

void i18n.use(initReactI18next).init({
  resources: { ko, en },
  lng: 'ko',
  fallbackLng: 'ko',
  defaultNS: 'common',
  interpolation: { escapeValue: false }, // React가 출력할 때 이스케이프한다.
});

export default i18n;
