import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { extractStoragePath, resolveUserMediaUrl } from '../../lib/mediaStorage';

interface PrivateMediaImageProps {
  src?: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallback?: ReactNode;
}

/**
 * Private Supabase media URLs expire. If an image fails to load, re-sign its
 * stored object path once instead of requiring a full app re-hydration.
 */
export function PrivateMediaImage({ src, alt, className, style, fallback = null }: PrivateMediaImageProps) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [retried, setRetried] = useState(false);
  const [failed, setFailed] = useState(false);
  const sourceRef = useRef(src);

  useEffect(() => {
    sourceRef.current = src;
    setCurrentSrc(src);
    setRetried(false);
    setFailed(false);
  }, [src]);

  const handleError = () => {
    if (retried) {
      setFailed(true);
      return;
    }

    const path = src ? extractStoragePath(src) : null;
    if (!path) {
      setFailed(true);
      return;
    }

    setRetried(true);
    void resolveUserMediaUrl(path)
      .then((freshUrl) => {
        if (sourceRef.current !== src) return;
        if (freshUrl && freshUrl !== currentSrc) setCurrentSrc(freshUrl);
        else setFailed(true);
      })
      .catch(() => {
        if (sourceRef.current === src) setFailed(true);
      });
  };

  if (!src || failed || !currentSrc) return <>{fallback}</>;

  return (
    <img
      src={currentSrc}
      alt={alt}
      className={className}
      style={style}
      onError={handleError}
    />
  );
}
