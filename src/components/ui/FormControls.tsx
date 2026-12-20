import React from 'react';
import { cn } from '../../lib/utils';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('mb-1.5 block text-xs font-medium text-[#102A43]', className)}
      {...props}
    />
  );
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-9 w-full rounded-md border border-[#DCE5EE] bg-white px-3 text-sm text-[#102A43] placeholder:text-[#94A3B8] transition-colors focus:border-[#1762B5] focus:outline-none focus:ring-2 focus:ring-[#1762B5]/15 disabled:bg-[#F5F8FC] disabled:text-[#64748B]',
      className
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'h-9 w-full rounded-md border border-[#DCE5EE] bg-white px-3 text-sm text-[#102A43] transition-colors focus:border-[#1762B5] focus:outline-none focus:ring-2 focus:ring-[#1762B5]/15 disabled:bg-[#F5F8FC]',
      className
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'min-h-[84px] w-full rounded-md border border-[#DCE5EE] bg-white px-3 py-2 text-sm text-[#102A43] placeholder:text-[#94A3B8] transition-colors focus:border-[#1762B5] focus:outline-none focus:ring-2 focus:ring-[#1762B5]/15',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
