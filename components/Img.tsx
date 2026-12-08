'use client';

import { useState } from 'react';
import NextImage, { type ImageProps } from 'next/image';

/**
 * next/image with a sharp default quality (85, WebP). Sizes stay responsive.
 * If the resized copy fails to load (image resizer error or limit), the original file is shown instead of an empty box.
 */
export default function Img({ quality = 85, onError, unoptimized, ...props }: ImageProps) {
  const [failed, setFailed] = useState<ImageProps['src'] | null>(null);
  const direct = failed === props.src;
  return (
    <NextImage quality={quality} {...props} unoptimized={unoptimized || direct}
      onError={(e) => { if (!direct) setFailed(props.src); onError?.(e); }} />
  );
}
