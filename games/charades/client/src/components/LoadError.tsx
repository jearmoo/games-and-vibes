import { useEffect, useRef } from 'react';

/** Word loading failure next to the control that loads words; scrolled into view since it can sit below the fold */
export default function LoadError({ message }: { message: string }) {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);

  return (
    <p ref={ref} role="alert" className="text-red-400 text-sm text-center leading-snug">
      {message}
    </p>
  );
}
