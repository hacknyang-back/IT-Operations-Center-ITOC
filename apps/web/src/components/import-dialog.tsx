import { ASSET_TYPES, type ImportResult, importResult, LABELS } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { apiSend } from '@/lib/api';
import { Dialog } from './dialog';
import { FileField } from './file-field';
import { FormError } from './form';

/** 한국어 Excel이 만든 CSV는 UTF-8이 아니라 CP949인 경우가 많다. */
async function readText(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

export function ImportDialog({
  kind,
  open,
  onClose,
}: {
  kind: 'assets' | 'employees';
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('ledger');
  const [files, setFiles] = useState<File[]>([]);
  const [csv, setCsv] = useState('');
  const send = useMutation({
    mutationFn: (body: { csv: string; commit: boolean }) =>
      apiSend('POST', `/api/${kind}/import`, body, importResult),
  });
  const result = send.data;
  const section = kind === 'assets' ? 'assetColumn' : 'employeeColumn';
  const labels = LABELS[i18n.language === 'en' ? 'en' : 'ko'];
  const columns: Record<string, string> = labels[section];
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`﻿${Object.values(columns).join(',')}\r\n`)}`;
  return (
    <Dialog
      open={open}
      title={t('import.title')}
      onClose={() => {
        send.reset();
        setFiles([]);
        setCsv('');
        onClose();
      }}
    >
      <div className="grid gap-4">
        {result?.committed ? (
          <p role="status" className="hn-guard">
            {t('import.done', { total: result.total })}
          </p>
        ) : (
          <>
            <p className="text-sm">{t('import.lead')}</p>
            <a href={template} download={`${kind}.csv`} className="hn-btn justify-self-start">
              {t('import.template')}
            </a>
            {kind === 'assets' && (
              <p className="text-xs text-fg-2">
                {t('import.typesHint', {
                  types: ASSET_TYPES.map((x) => labels.assetType[x]).join(', '),
                })}
              </p>
            )}
            <FileField
              label={t('import.file')}
              accept=".csv,text/csv"
              multiple={false}
              files={files}
              onChange={async (next) => {
                setFiles(next);
                send.reset();
                if (!next[0]) return;
                const text = await readText(next[0]);
                setCsv(text);
                send.mutate({ csv: text, commit: false });
              }}
            />
            {send.isPending && <p role="status">{t('import.checking')}</p>}
            <FormError error={send.error} />
            {result && <Preview result={result} columns={columns} />}
            {result && result.total > 0 && result.problems.length === 0 && (
              <button
                type="button"
                className="hn-btn primary justify-self-start"
                disabled={send.isPending}
                onClick={() => send.mutate({ csv, commit: true })}
              >
                {t('import.commit', { total: result.total })}
              </button>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function Preview({ result, columns }: { result: ImportResult; columns: Record<string, string> }) {
  const { t } = useTranslation('ledger');
  if (result.total === 0) return <p role="status">{t('import.emptyFile')}</p>;
  return (
    <div className="grid gap-3" role="status">
      {result.problems.length === 0 ? (
        <p className="hn-guard">{t('import.ready', { total: result.total })}</p>
      ) : (
        <>
          <p className="hn-guard err">{t('import.problems')}</p>
          <div className="hn-table-wrap max-h-64 overflow-auto">
            <table className="hn-table">
              <thead>
                <tr>
                  <th scope="col">{t('import.line')}</th>
                  <th scope="col">{t('import.column')}</th>
                  <th scope="col">{t('import.problem')}</th>
                  <th scope="col">{t('import.value')}</th>
                </tr>
              </thead>
              <tbody>
                {result.problems.map((p, i) => (
                  <tr key={i}>
                    <td className="tabular-nums">{p.line}</td>
                    <td>{columns[p.column] ?? p.column}</td>
                    <td>{t(`import.code.${p.code}`)}</td>
                    <td translate="no">{p.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {(
        [
          ['newDepartments', result.newDepartments],
          ['newLocations', result.newLocations],
        ] as const
      ).map(
        ([key, names]) =>
          names.length > 0 && (
            <p key={key} className="hn-guard warn block text-sm">
              <b>{t(`import.${key}`)}</b>: <span translate="no">{names.join(', ')}</span>{' '}
              {t('import.newHint')}
            </p>
          ),
      )}
    </div>
  );
}
