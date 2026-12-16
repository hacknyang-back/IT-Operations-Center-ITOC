import { type ComponentProps, type ReactNode, useId } from 'react';
import { errorText } from '@/lib/api';

/** 라벨·도움말과 연결된 입력칸. children을 주면 input 대신 그것을 그린다. */
export function Field({
  label,
  hint,
  children,
  className = '',
  ...props
}: Omit<ComponentProps<'input'>, 'children'> & {
  label: string;
  hint?: ReactNode;
  children?: (control: { id: string; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const control = { id, 'aria-describedby': hint ? `${id}-hint` : undefined };
  return (
    <div className={`grid min-w-0 content-start gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
        {props.required && (
          <span aria-hidden className="ml-0.5 text-err">
            *
          </span>
        )}
      </label>
      {children ? children(control) : <input className="hn-input" {...control} {...props} />}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-fg-2">
          {hint}
        </p>
      )}
    </div>
  );
}

export function FormError({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="hn-guard err text-err">
      {errorText(error)}
    </p>
  ) : null;
}
