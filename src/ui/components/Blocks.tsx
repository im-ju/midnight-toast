import './components.css';
import type { Block } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from './AssetImage';

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="blocks">
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} />
      ))}
    </div>
  );
}

function BlockView({ block }: { block: Block }) {
  const { caseFile } = useGame();
  // quote.speaker와 chat.from은 인물 id면 이름으로 바꾼다.
  const nameOf = (who: string) => [caseFile.victim, ...caseFile.suspects].find((p) => p.id === who)?.name ?? who;

  switch (block.type) {
    case 'p':
      return <p>{block.text}</p>;
    case 'note':
      return <p className="note">{block.text}</p>;
    case 'quote':
      return (
        <figure className="quote">
          <figcaption>{nameOf(block.speaker)}</figcaption>
          <blockquote>{block.text}</blockquote>
        </figure>
      );
    case 'chat':
      return (
        <figure className="chat">
          {block.title && <figcaption>{block.title}</figcaption>}
          <ol>
            {block.messages.map((m, i) => (
              <li key={i} className={m.from === block.messages[0].from ? undefined : 'other'}>
                <span className="chat-from">
                  {nameOf(m.from)} {m.time && <time>{m.time}</time>}
                </span>
                <span className="chat-text">{m.text}</span>
              </li>
            ))}
          </ol>
        </figure>
      );
    case 'kv':
      return (
        <dl className="kv">
          {block.rows.map(([k, v], i) => (
            <div key={i}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      );
    case 'list':
      return (
        <ul>
          {block.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      );
    case 'table':
      return (
        // 좁은 화면에서 칸이 많은 표는 한 줄이 카드 하나가 된다. display가 바뀌면 표의 역할이 사라지므로 role을 적어 둔다.
        <table role="table" className={block.head.length > 3 ? 'many-columns' : undefined}>
          <thead role="rowgroup">
            <tr role="row">
              {block.head.map((h, i) => (
                <th key={i} role="columnheader" scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {block.rows.map((row, i) => (
              <tr key={i} role="row">
                {row.map((cell, j) => (
                  <td key={j} role="cell" data-label={block.head[j]}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'image':
      return (
        <figure className="block-image">
          <AssetImage src={block.src} alt={block.alt} />
          {block.caption && <figcaption>{block.caption}</figcaption>}
        </figure>
      );
  }
}
