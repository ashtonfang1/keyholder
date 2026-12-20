import { formatTime, summarizeToolResult } from '../lib/format';
import type { Meta, Turn } from '../types';
import { Icon } from './Icons';

function toolLabel(turn: Turn, meta: Meta): string {
  const name = turn.tool ?? 'tool';
  return meta.toolLabels[name] ?? turn.text ?? name;
}

export function Transcript({ turns, meta, compact = false }: { turns: Turn[]; meta: Meta; compact?: boolean }) {
  if (turns.length === 0) {
    return <p className="transcript-empty">No turns yet. The greeting appears here when the call starts.</p>;
  }
  return (
    <ol className={`transcript${compact ? ' transcript--compact' : ''}`}>
      {turns.map((turn) => {
        if (turn.role === 'tool') {
          const ok = turn.tool_result?.ok !== false;
          return (
            <li key={turn.id} className="turn turn--tool">
              <span className={`turn-tool-icon${ok ? '' : ' turn-tool-icon--warn'}`}>
                <Icon name={ok ? 'terminal' : 'alert'} size={13} />
              </span>
              <span className="turn-tool-label">{toolLabel(turn, meta)}</span>
              <span className={`turn-tool-result${ok ? '' : ' turn-tool-result--warn'}`}>
                {summarizeToolResult(turn.tool_result)}
              </span>
              <time className="turn-time">{formatTime(turn.created_at)}</time>
            </li>
          );
        }
        if (turn.role === 'system') {
          return (
            <li key={turn.id} className="turn turn--system">
              <Icon name="shield" size={14} />
              <span>{turn.text}</span>
            </li>
          );
        }
        const isCaller = turn.role === 'caller';
        const isGreeting = turn.role === 'agent' && turn.tool === 'greeting';
        return (
          <li
            key={turn.id}
            className={`turn turn--${isCaller ? 'caller' : 'agent'}${isGreeting ? ' turn--greeting' : ''}`}
          >
            <div className="turn-meta">
              <span className="turn-speaker">{isCaller ? 'Caller' : 'Keyholder'}</span>
              {isGreeting ? <span className="turn-tag">Greeting</span> : null}
              <time className="turn-time">{formatTime(turn.created_at)}</time>
            </div>
            <p className="turn-bubble">{turn.text}</p>
          </li>
        );
      })}
    </ol>
  );
}
