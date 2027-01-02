/** RFC 4180. 따옴표로 감싼 칸 안의 쉼표·줄바꿈·"" 를 처리한다. 빈 줄은 건너뛴다. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim())) rows.push({ line: start, cells });
    cells = [];
    cell = '';
    start = line;
  };
  const input = text.replace(/^﻿/, '').replaceAll(/\r\n?/g, '\n');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '\n') line += 1;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      cells.push(cell);
      cell = '';
    } else if (ch === '\n') endRow();
    else cell += ch;
  }
  endRow();
  return rows;
}

export type CsvValue = string | number | null | undefined;

const FORMULA = /^[=+\-@\t\r]/;

/**
 * Excel에서 열리는 CSV. 한글이 깨지지 않도록 BOM을 붙이고, 수식으로 실행될 수 있는 글자로
 * 시작하는 문자열 앞에는 작은따옴표를 붙인다(CSV 수식 주입 방지). 숫자는 그대로 둔다.
 */
export function toCsv(rows: readonly (readonly CsvValue[])[], bom = true): string {
  const cell = (value: CsvValue) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && FORMULA.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `${bom ? '\uFEFF' : ''}${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** 내보낼 때 붙인 작은따옴표를 뗀다. 내보낸 파일을 고쳐서 다시 올릴 수 있어야 한다. */
export const unescapeFormula = (text: string) =>
  text.startsWith("'") && FORMULA.test(text.slice(1)) ? text.slice(1) : text;
