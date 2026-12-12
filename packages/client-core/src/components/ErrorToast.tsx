import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { slideUpMotion } from '../motionPresets.js';

export default function ErrorToast({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  // The timer starts when the message does; an inline onDismiss must not restart it on every render
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => onDismissRef.current(), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;

  return (
    <motion.div {...slideUpMotion} className="fixed bottom-6 inset-x-0 z-50 flex justify-center">
      <div className="glass-card px-5 py-3 rounded-2xl text-red-400 text-sm font-medium max-w-sm text-center">
        {message}
      </div>
    </motion.div>
  );
}
