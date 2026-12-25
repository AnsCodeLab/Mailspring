import { AIService } from './ai-service';
import { AIConfig } from './config';
import { buildNextLinePrompt, SenderIdentity } from './prompts';

export async function suggestNextLine(
  draftBodyHtml: string,
  sender?: SenderIdentity,
  signal?: AbortSignal
): Promise<string> {
  const draftSoFar = (draftBodyHtml || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const messages = buildNextLinePrompt({
    draftSoFar,
    instruction: AIConfig.getComposerInstruction('nextline'),
    sender,
  });
  return (await AIService.chat({ messages, signal })).trim();
}
