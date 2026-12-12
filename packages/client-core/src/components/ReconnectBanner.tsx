import { motion } from 'motion/react';
import { slideUpMotion } from '../motionPresets.js';

export default function ReconnectBanner({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <motion.div
      {...slideUpMotion}
      className="fixed top-0 inset-x-0 z-40 bg-amber-600/90 text-white text-center py-2 text-sm font-medium"
    >
      Connection lost. Reconnecting...
    </motion.div>
  );
}
