import './components.css';
import { type ReactNode, useState } from 'react';
import type { EvidenceKind } from '../../../data/schema';

export type AssetKind = EvidenceKind | 'portrait' | 'map';

/** 파일이 없을 때 그리는 종류별 그림. 96x108 도트 위의 네모로만 그린다. */
const placeholders: Record<AssetKind, ReactNode> = {
  portrait: <path d="M36 24h24v6h6v24h-6v6h-6v6h12v6h12v6h6v30H12V78h6v-6h12v-6h12v-6h-6v-6h-6V30h6z" />,
  map: <path d="M12 24h72v60H12zm6 6v18h24V30zm30 0v18h30V30zM18 54v24h36V54zm42 0v24h18V54z" fillRule="evenodd" />,
  document: <path d="M24 18h36v12h12v60H24zm8 24v4h32v-4zm0 12v4h32v-4zm0 12v4h20v-4z" fillRule="evenodd" />,
  photo: <path d="M15 24h66v60H15zm6 6v36h54V30zm6 30V54h6v-6h6v-6h6v6h6v6h6v-6h6v6h6v6zm30-24h6v6h-6z" fillRule="evenodd" />,
  object: <path d="M42 24h12v6h12v6h12v36H66v6H54v6H42v-6H30v-6H18V36h12v-6h12zm3 27v24h6V51h15v-6H51v3h-6v-3H30v6z" fillRule="evenodd" />,
  messages: <path d="M15 24h48v30H33v6h-6v-6H15zm8 8v4h32v-4zm0 10v4h20v-4zM39 60h30V36h12v36H69v6h-6v-6H39z" fillRule="evenodd" />,
  record: <path d="M15 24h66v60H15zm6 6v8h54v-8zm0 14v8h15v-8zm21 0v8h33v-8zM21 58v8h15v-8zm21 0v8h33v-8zM21 72v6h15v-6zm21 0v6h33v-6z" fillRule="evenodd" />,
  article: <path d="M15 21h66v66H15zm6 6v9h54v-9zm0 15v21h24V42zm30 0v4h24v-4zm0 9v4h24v-4zm0 9v4h24v-4zM21 69v4h54v-4zm0 9v4h36v-4z" fillRule="evenodd" />,
};

/**
 * 게임의 모든 그림은 이 컴포넌트로 그린다.
 * 파일이 없으면 종류별 대체물이 나오고, 같은 경로에 파일을 넣으면 그 그림이 나온다.
 */
export function AssetImage({
  src,
  alt,
  kind = 'photo',
  className = '',
}: {
  src: string;
  /** 바로 옆에 같은 내용의 글자가 있으면 빈 문자열 */
  alt: string;
  kind?: AssetKind;
  className?: string;
}) {
  const [missing, setMissing] = useState<string>();
  if (missing !== src) {
    return <img className={`asset ${className}`} src={src} alt={alt} onError={() => setMissing(src)} />;
  }
  return (
    <svg
      className={`asset asset-missing ${className}`}
      viewBox="0 0 96 108"
      preserveAspectRatio="xMidYMid meet"
      shapeRendering="crispEdges"
      data-missing={src}
      {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
    >
      <rect x="-200" y="-200" width="496" height="508" />
      {placeholders[kind]}
    </svg>
  );
}
