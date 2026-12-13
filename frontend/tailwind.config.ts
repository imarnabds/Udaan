import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      colors: {
        border: 'var(--border-default)',
        'border-strong': 'var(--border-strong)',
        input: 'var(--border-default)',
        ring: 'var(--focus-ring)',
        background: 'var(--bg-canvas)',
        foreground: 'var(--text-primary)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-surface-elevated)',
        subtle: 'var(--bg-surface-subtle)',
        primary: {
          DEFAULT: 'var(--action-primary-bg)',
          hover: 'var(--action-primary-hover)',
          foreground: 'var(--action-primary-fg)',
        },
        secondary: {
          DEFAULT: 'var(--bg-surface-elevated)',
          foreground: 'var(--text-primary)',
        },
        muted: {
          DEFAULT: 'var(--bg-surface-subtle)',
          foreground: 'var(--text-secondary)',
        },
        accent: {
          DEFAULT: 'var(--accent-gold)',
          hover: 'var(--accent-gold-hover)',
          soft: 'var(--accent-gold-soft)',
          foreground: 'var(--text-primary)',
        },
        destructive: {
          DEFAULT: 'var(--status-danger)',
          foreground: '#FFFFFF',
        },
        card: {
          DEFAULT: 'var(--bg-surface)',
          foreground: 'var(--text-primary)',
        },
        popover: {
          DEFAULT: 'var(--bg-surface-elevated)',
          foreground: 'var(--text-primary)',
        },
        forest: {
          DEFAULT: 'var(--forest-primary)',
          secondary: 'var(--forest-secondary)',
          deep: 'var(--forest-deep)',
        },
        sidebar: {
          DEFAULT: 'var(--sidebar-bg)',
          hover: 'var(--sidebar-hover)',
          border: 'var(--sidebar-border)',
          foreground: 'var(--sidebar-text)',
          muted: 'var(--sidebar-muted)',
        },
        gold: {
          DEFAULT: 'var(--accent-gold)',
          hover: 'var(--accent-gold-hover)',
          soft: 'var(--accent-gold-soft)',
        },
        success: {
          DEFAULT: 'var(--status-success)',
          fg: 'var(--status-success-fg)',
          soft: 'var(--status-success-bg)',
        },
        warning: {
          DEFAULT: 'var(--status-warning)',
          fg: 'var(--status-warning-fg)',
          soft: 'var(--status-warning-bg)',
        },
        danger: {
          DEFAULT: 'var(--status-danger)',
          fg: 'var(--status-danger-fg)',
          soft: 'var(--status-danger-bg)',
        },
      },
      borderRadius: {
        xl: '0.75rem',
        lg: '0.5rem',
        md: '0.375rem',
        sm: '0.25rem',
      },
      transitionDuration: {
        180: '180ms',
        250: '250ms',
        280: '280ms',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
