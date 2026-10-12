import type { InputHTMLAttributes, ReactNode } from "react";

export function FileInput({ children, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { children: ReactNode }) {
  return <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-token border border-rule px-4 text-sm font-medium hover:bg-surface">{children}<input {...props} className="sr-only" type="file" /></label>;
}
