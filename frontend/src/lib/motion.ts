import type { Variants } from 'motion/react';

/**
 * Institutional Luxury easing curve — confident deceleration, zero bounce.
 */
export const LUXURY_EASE = [0.22, 1, 0.36, 1] as const;

export const PAGE_TRANSITION_DURATION = 0.28;

export function getPageVariants(prefersReducedMotion: boolean | null): Variants {
  if (prefersReducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: {
        opacity: 1,
        transition: { duration: 0.14, ease: 'linear' },
      },
      exit: {
        opacity: 0,
        transition: { duration: 0.1, ease: 'linear' },
      },
    };
  }

  return {
    initial: { opacity: 0, y: 10 },
    animate: {
      opacity: 1,
      y: 0,
      transition: {
        duration: PAGE_TRANSITION_DURATION,
        ease: LUXURY_EASE,
      },
    },
    exit: {
      opacity: 0,
      y: -4,
      transition: {
        duration: 0.18,
        ease: LUXURY_EASE,
      },
    },
  };
}

export const SIDEBAR_SPRING = {
  duration: 0.24,
  ease: LUXURY_EASE,
} as const;

export const CARD_STAGGER_VARIANTS: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.24,
      ease: LUXURY_EASE,
    },
  },
};
