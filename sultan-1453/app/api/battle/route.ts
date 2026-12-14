// POST {brief, text} → {commands, reply}: Claude turns the Sultan's words on the battlefield into commands.
// Read-only: the battlefield in the browser validates and carries them out.
import { MODEL, getClient } from '../../../src/llm/client';
import { battlePrompt } from '../../../src/client3d/battle/commands';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const { brief, text } = (await req.json()) as { brief: string; text: string };
  if (typeof text !== 'string' || !text.trim() || typeof brief !== 'string') return Response.json({ commands: [], reply: 'No orders given.' });
  try {
    const msg = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 800,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: battlePrompt(brief.slice(0, 8000), text) }],
    });
    const out = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const json = out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1);
    return Response.json(JSON.parse(json));
  } catch (e) {
    return Response.json({ commands: [], reply: '', error: (e as Error).message }, { status: 502 });
  }
}
