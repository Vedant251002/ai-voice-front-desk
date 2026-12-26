// Answers a caller's question from the clinic's own pages, in one or two
// sentences that sound natural when spoken. Without an AI key it quotes the
// best-matching sentences. With a key, an AI model may only reword that
// answer (never booking decisions); any failure falls back silently.
import { bestSentences, rank, words } from "./search";
import type { KnowledgeAnswer } from "./types";

export type KnowledgeChunk = { heading: string; text: string; sourceTitle: string };

/** Make page text safe to speak: no markdown, bullets or links. */
export function speakable(text: string) {
  return text
    .replace(/\*\*?|__|`|#+\s/g, "")
    .replace(/^\s*[-•]\s*/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "our website")
    .replace(/\s+/g, " ")
    .trim();
}

export function answerFromChunks(question: string, previous: string, chunks: KnowledgeChunk[]): KnowledgeAnswer | null {
  if (!words(question).length) return null;
  const ranked = rank(question, chunks, previous);
  const top = ranked[0];
  if (!top || top.score < 1 || top.coverage < 0.4) return null;
  const text = speakable(bestSentences(question, top.text, 2, top.heading));
  if (!text) return null;
  return { text, topic: top.heading || top.sourceTitle };
}

export async function rephrase(business: string, question: string, answer: string): Promise<string> {
  const key = process.env.AI_API_KEY;
  if (!key) return answer;
  try {
    const res = await fetch(`${process.env.AI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL || "gpt-4o-mini",
        temperature: 0.3,
        max_tokens: 120,
        messages: [
          {
            role: "system",
            content:
              `You are the phone receptionist for ${business}. Reword the ANSWER so it sounds natural spoken aloud, in at most two short sentences. ` +
              "Use only facts in the ANSWER. No lists, no markdown, no new prices, times or advice.",
          },
          { role: "user", content: `QUESTION: ${question}\nANSWER: ${answer}` },
        ],
      }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return answer;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const out = speakable(data.choices?.[0]?.message?.content ?? "");
    return out && out.length < 400 ? out : answer;
  } catch {
    return answer;
  }
}
