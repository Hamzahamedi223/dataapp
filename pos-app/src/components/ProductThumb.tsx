import { useState } from 'react';
import { IconPackage } from './icons';

interface Props {
  src?: string | null;
  alt: string;
  className?: string;
}

export default function ProductThumb({ src, alt, className }: Props) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center w-full h-full text-ink-faint bg-surface-alt ${className ?? ''}`}>
        <IconPackage size={22} />
      </div>
    );
  }

  return <img src={src} alt={alt} onError={() => setFailed(true)} className={`w-full h-full object-cover ${className ?? ''}`} draggable={false} />;
}
