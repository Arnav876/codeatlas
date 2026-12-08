import { useEffect, type DependencyList, type RefObject } from 'react';
import { gsap } from './gsap';

export function useGsap(
  setup: (context: gsap.Context) => void | (() => void),
  scope: RefObject<HTMLElement | null>,
  deps: DependencyList = []
): void {
  useEffect(() => {
    const el = scope.current;
    if (!el) return;

    let extraCleanup: void | (() => void);
    const ctx = gsap.context((self) => {
      extraCleanup = setup(self);
    }, el);

    return () => {
      if (typeof extraCleanup === 'function') {
        extraCleanup();
      }
      ctx.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
