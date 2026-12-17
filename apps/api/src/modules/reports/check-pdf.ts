// itoc-pdf-check.service가 실행한다. 운영 서비스와 같은 보안 제한 안에서 PDF가 만들어지는지 확인한다.
import { renderPdf } from './files.ts';

const pdf = await renderPdf('<!doctype html><meta charset="utf-8"><p>PDF 점검</p>');
if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('PDF가 아닙니다.');
process.stdout.write(`PDF ${pdf.length}바이트\n`);
