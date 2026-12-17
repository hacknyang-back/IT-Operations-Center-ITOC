/** 공통 디자인 묶음에는 타입이 없다. ITOC가 쓰는 것만 적는다(원본: docs/ADAPTER.md v1.0.0). */
declare module '*/hn-foundation.esm.js' {
  export type Design = 'ember' | 'classic';
  export type Theme = 'light' | 'dark';

  export interface Adapter {
    brand: {
      name: string;
      family?: string;
      href?: string;
      mascot?: { src: string; alt: string };
    };
    nav: { id: string; label: string; icon: string; href: string }[];
    main?: HTMLElement;
    actions?: HTMLElement[];
    status?: HTMLElement[];
    active?: string | undefined;
    storagePrefix?: string;
  }

  export function initLook(options: { prefix: string; design?: Design }): void;
  export function getTheme(): Theme;
  export function setTheme(theme: Theme): void;
  export function getDesign(): Design;
  export function setDesign(design: Design): void;
  /** 공통 디자인이 쓰는 낱말. <html lang>을 따른다. */
  export function L(key: 'warn' | 'crit'): string;
  export function registerIcons(icons: Record<string, string[]>): void;
  export function validateAdapter(adapter: Adapter): string[];
  export function createShell(
    mount: HTMLElement,
    adapter: Adapter,
  ): { el: HTMLElement; setActive(id: string | undefined): void; destroy(): void };
}
