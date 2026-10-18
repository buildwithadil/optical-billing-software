import { useRef, useState, type FormEvent } from "react";
import type { z } from "zod";
import { focusFirstError, issuesToFields, trimFormValues, type FormErrors } from "../lib/form-validation";

export { focusFirstError, issuesToFields, trimFormValues } from "../lib/form-validation";

type Errors = FormErrors;
type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Shared schemas own the rules; this hook only handles form presentation. */
export function useSchemaForm<S extends z.ZodTypeAny>(schema: S, values: unknown) {
  const ref = useRef<HTMLElement | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const result = schema.safeParse(trimFormValues(values));
  const allErrors: Errors = result.success ? {} : issuesToFields(result.error.issues);
  const errors = Object.fromEntries(Object.entries({ ...allErrors, ...serverErrors }).filter(([name]) => submitted || touched[name]));

  function field(name: string) {
    return {
      name,
      error: errors[name] ?? null,
      onBlur: () => setTouched((current) => ({ ...current, [name]: true }))
    };
  }

  function validate(): z.output<S> | null {
    setSubmitted(true);
    setServerErrors({});
    if (!result.success) {
      focusFirstError(ref.current, allErrors);
      return null;
    }
    return result.data;
  }

  function acceptServerError(error: unknown): void {
    const fields = (error as { fields?: Record<string, string | string[]> } | null)?.fields;
    if (!fields) return;
    const next = Object.fromEntries(Object.entries(fields).map(([name, message]) => [name, Array.isArray(message) ? message.join(" ") : message]));
    setSubmitted(true);
    setServerErrors(next);
    // The request's finally block can re-enable a disabled fieldset before focusing.
    requestAnimationFrame(() => focusFirstError(ref.current, next));
  }

  function reset(): void { setTouched({}); setSubmitted(false); setServerErrors({}); }

  return {
    field, errors, allErrors, valid: result.success, validate, acceptServerError, reset, ref,
    formProps: {
      ref: (element: HTMLFormElement | null) => { ref.current = element; },
      noValidate: true,
      onChangeCapture: (event: FormEvent<HTMLFormElement>) => {
        const name = (event.target as FormControl).name;
        if (name) setServerErrors((current) => { const next = { ...current }; delete next[name]; return next; });
      }
    }
  };
}
