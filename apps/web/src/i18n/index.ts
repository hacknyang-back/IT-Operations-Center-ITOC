import { LABELS } from '@itoc/shared';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enAi from './en/ai.json';
import enAdmin from './en/admin.json';
import enChat from './en/chat.json';
import enCommon from './en/common.json';
import enAuth from './en/auth.json';
import enFeedback from './en/feedback.json';
import enLedger from './en/ledger.json';
import enPortal from './en/portal.json';
import enReports from './en/reports.json';
import enSeats from './en/seats.json';
import enTickets from './en/tickets.json';
import enTrust from './en/trust.json';
import koAi from './ko/ai.json';
import koAdmin from './ko/admin.json';
import koChat from './ko/chat.json';
import koCommon from './ko/common.json';
import koAuth from './ko/auth.json';
import koFeedback from './ko/feedback.json';
import koLedger from './ko/ledger.json';
import koPortal from './ko/portal.json';
import koReports from './ko/reports.json';
import koSeats from './ko/seats.json';
import koTickets from './ko/tickets.json';
import koTrust from './ko/trust.json';

const ko = {
  admin: koAdmin,
  ai: koAi,
  chat: koChat,
  common: koCommon,
  auth: koAuth,
  enums: LABELS.ko,
  feedback: koFeedback,
  ledger: koLedger,
  portal: koPortal,
  reports: koReports,
  seats: koSeats,
  tickets: koTickets,
  trust: koTrust,
};
// 한국어 파일의 키가 기준이다. 영어에 빠진 키가 있으면 타입 오류가 난다.
const en: typeof ko = {
  admin: enAdmin,
  ai: enAi,
  chat: enChat,
  common: enCommon,
  auth: enAuth,
  enums: LABELS.en,
  feedback: enFeedback,
  ledger: enLedger,
  portal: enPortal,
  reports: enReports,
  seats: enSeats,
  tickets: enTickets,
  trust: enTrust,
};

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
