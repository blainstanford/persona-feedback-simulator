/**
 * Express server: static frontend from public/, API routes, CORS, env via dotenv.
 */
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import OpenAI from 'openai';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function validateSimulateBody(body) {
  const errors = [];
  const productIdea =
    typeof body?.productIdea === 'string' ? body.productIdea.trim() : '';

  if (!productIdea) {
    errors.push('productIdea is required and must be a non-empty string');
  }

  const { personas } = body ?? {};
  if (!Array.isArray(personas)) {
    errors.push('personas must be an array of exactly 5 objects');
  } else if (personas.length !== 5) {
    errors.push(
      `personas must contain exactly 5 entries (received ${personas.length})`,
    );
  } else {
    personas.forEach((p, i) => {
      const n = typeof p?.name === 'string' ? p.name.trim() : '';
      const r = typeof p?.role === 'string' ? p.role.trim() : '';
      const c = typeof p?.concern === 'string' ? p.concern.trim() : '';
      if (!n || !r || !c) {
        errors.push(
          `personas[${i}] must include non-empty strings for name, role, and concern`,
        );
      }
    });
  }

  return { ok: errors.length === 0, errors, productIdea, personas };
}

function buildSimulationPrompt(productIdea, personas) {
  const personaLines = personas
    .map(
      (p, i) =>
        `${i + 1}. **${p.name}** — Role: ${p.role}. Key concern: ${p.concern}.`,
    )
    .join('\n');

  const system = `You are facilitating a realistic, multi-turn debate between five distinct user personas about a new product idea. Each persona must stay in character based on their role and stated concern. The tone should be conversational and human—like a focused product critique session, not marketing copy.`;

  const user = `## Product idea
${productIdea}

## Personas (use these exact names when they speak)
${personaLines}

## Instructions
- Have each of the five personas speak **2–3 times** in total across the debate (distribute turns naturally).
- Show **genuine disagreement**, trade-offs, and different priorities—not everyone should agree.
- Keep lines **realistic and conversational** (no bullet essays; short paragraphs or natural dialogue).
- End with a **brief synthesis** that names the main tensions and actionable insights.

## Output format
Respond with **valid JSON only** (no markdown fences). The JSON must match this shape:
{
  "debate": [ { "speaker": "<persona name>", "message": "<what they said>" }, ... ],
  "synthesis": "<2–5 sentences summarizing key tensions and insights>"
}`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

try {
  dotenv.config();

  const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/simulate', async (req, res) => {
    try {
      const validation = validateSimulateBody(req.body);
      if (!validation.ok) {
        return res.status(400).json({
          error: 'Invalid request body',
          details: validation.errors.join('; '),
        });
      }

      const { productIdea, personas } = validation;

      if (!process.env.OPENAI_API_KEY) {
        console.error('simulate: missing OPENAI_API_KEY');
        return res.status(500).json({
          error: 'Server is not configured for OpenAI',
          details: 'OPENAI_API_KEY is not set',
        });
      }

      const messages = buildSimulationPrompt(productIdea, personas);

      const completion = await openai.chat.completions.create({
        model: 'gpt-4.1-mini',
        messages,
        response_format: { type: 'json_object' },
      });

      const raw = completion.choices[0]?.message?.content;
      if (!raw || typeof raw !== 'string') {
        console.error('simulate: empty or invalid completion content', {
          choices: completion.choices?.length,
        });
        return res.status(500).json({
          error: 'OpenAI returned an empty response',
          details: 'No message content in completion',
        });
      }

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (parseErr) {
        console.error('simulate: JSON parse failed', {
          message: parseErr?.message,
          snippet: raw.slice(0, 400),
        });
        return res.status(500).json({
          error: 'Failed to parse model output as JSON',
          details: parseErr?.message ?? 'parse error',
        });
      }

      const debate = parsed?.debate;
      const synthesis = parsed?.synthesis;

      if (!Array.isArray(debate) || typeof synthesis !== 'string') {
        console.error('simulate: unexpected JSON shape', {
          keys: parsed && typeof parsed === 'object' ? Object.keys(parsed) : [],
        });
        return res.status(500).json({
          error: 'Model output did not include debate and synthesis',
          details: 'Expected { debate: array, synthesis: string }',
        });
      }

      return res.json({ debate, synthesis });
    } catch (err) {
      const msg = err?.message ?? String(err);
      const code = err?.code ?? err?.status;
      console.error('simulate: request failed', {
        message: msg,
        code,
        name: err?.name,
      });

      const status = Number(err?.status ?? err?.statusCode);
      if ([400, 401, 429].includes(status)) {
        return res.status(status).json({
          error: 'OpenAI request failed',
          details: msg,
        });
      }

      return res.status(500).json({
        error: 'Simulation failed',
        details: msg,
      });
    }
  });

  app.use(express.static(path.join(__dirname, 'public')));

  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
} catch (err) {
  console.error('Startup error:', err);
  process.exit(1);
}
