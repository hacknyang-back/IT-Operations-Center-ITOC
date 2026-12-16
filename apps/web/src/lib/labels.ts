import i18n from '@/i18n';

/** 기본 분류는 번역을, 나중에 추가한 분류는 DB의 이름을 쓴다. */
export function categoryLabel(code: string, name: string): string {
  const key = `category.${code}` as 'category.PC';
  return i18n.exists(`enums:${key}`) ? i18n.t(key, { ns: 'enums' }) : name;
}
