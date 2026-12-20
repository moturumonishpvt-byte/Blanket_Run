import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-[#1762B5] text-white hover:bg-[#13529A] border border-transparent shadow-xs',
  secondary: 'bg-[#102A43] text-white hover:bg-[#1B3A57] border border-transparent shadow-xs',
  outline: 'bg-white text-[#102A43] border border-[#DCE5EE] hover:bg-[#F5F8FC] hover:border-[#C2D1E0]',
  ghost: 'bg-transparent text-[#64748B] border border-transparent hover:bg-[#F5F8FC] hover:text-[#102A43]',
  danger: 'bg-[#D64545] text-white hover:bg-[#BE3838] border border-transparent',
  success: 'bg-[#16845C] text-white hover:bg-[#126E4D] border border-transparent',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs font-medium rounded-md gap-1.5',
  md: 'h-9 px-3.5 text-sm font-medium rounded-md gap-2',
  lg: 'h-11 px-5 text-sm font-medium rounded-md gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          'inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55',
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';
