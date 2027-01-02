import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

/**
 * Mounts children only after the host intersects the viewport (with rootMargin).
 * Keeps a lightweight placeholder until then to avoid layout jump.
 */
export function DeferMount({
  children,
  placeholder,
  rootMargin = '100px',
  className,
}: {
  children: ReactNode;
  placeholder?: ReactNode;
  rootMargin?: string;
  className?: string;
}): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  // No IntersectionObserver (old/test envs) → mount immediately.
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver !== 'function',
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin, visible]);

  return (
    <div ref={ref} className={className}>
      {visible ? children : (placeholder ?? <div className="dash-skeleton dash-skeleton-chart" />)}
    </div>
  );
}
